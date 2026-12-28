import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { rankLearners } from '@/lib/students/learner-match';
import { createClient as createSupabase } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { queueService } from '@/services/queue.service';
import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import { defaultRosterBillingPayload } from '@/lib/rosters/billing-sync';
import { requiresTeacherTransferRequest } from '@/lib/students/transfer-policy';
import { isSpecializedProgramRecord, reinstateStudentToClass, resyncClassCount } from '@/lib/students/reinstate-to-class';
import { areSisterSchools, isSisterSchoolTransitionGrade } from '@/lib/schools/sister-school';
import { isPasteClaimEnabled } from '@/lib/server/app-settings';
import {
  bandCoversGrade,
  canonicalGrade,
  cleanGrade,
  parseBandLabel,
  joiningRange,
  SINGLE_GRADES,
  type CanonicalBand,
} from '@/lib/classes/naming';
import { cleanStudentName } from '@/lib/students/clean-name';
import { parseBulkGrade, stripBulkGrade, takeSex } from '@/lib/students/bulk-grade';
import { logAudit } from '@/lib/audit/log';
import {
  loadSchoolStudentsForClaim,
  matchPastedNamesToStudents,
  parsePastedStudentNames,
} from '@/lib/students/claim-by-names';
import { findOrCreateStudentPortal } from '@/lib/students/provision';
import { ensureStudentCardIssued } from '@/lib/cards/auto-issue';
import { generateTempPassword } from '@/lib/utils/password';
import { archivePortalCredential } from '@/lib/credentials/archive-registration-result';
import { inferCanonicalEnrollmentTypeForClass } from '@/lib/academic/enrollment-type';
import { gradeThatFits } from '@/lib/classes/add-learners';

function previousFeederGrade(gradeKey?: string | null): string | null {
  const canon = canonicalGrade(gradeKey);
  if (!canon) return null;
  const idx = (SINGLE_GRADES as readonly string[]).indexOf(canon);
  return idx > 0 ? SINGLE_GRADES[idx - 1] : null;
}

function nextHigherGrade(gradeKey?: string | null): string | null {
  const canon = canonicalGrade(gradeKey);
  if (!canon) return null;
  const idx = (SINGLE_GRADES as readonly string[]).indexOf(canon);
  return idx >= 0 && idx < SINGLE_GRADES.length - 1 ? SINGLE_GRADES[idx + 1] : null;
}

function resolveClassBand(cls?: {
  name?: string | null;
  qa_grade_key?: string | null;
  qa_grade_band?: string | null;
} | null): CanonicalBand | null {
  if (!cls) return null;
  return (
    parseBandLabel(cls.qa_grade_band)
    ?? parseBandLabel(cls.qa_grade_key)
    ?? parseBandLabel(cls.name?.includes('·') ? cls.name.split('·').pop()?.trim() : cls.name)
  );
}

/**
 * Feeder grades that naturally promote into this class at a session boundary.
 * Notably, for JSS 1 (or JSS 1-3), BOTH Basic 5 and Basic 6 are feeder grades.
 */
function feederGradesForClass(cls?: {
  name?: string | null;
  qa_grade_key?: string | null;
  qa_grade_band?: string | null;
} | null): string[] {
  const band = resolveClassBand(cls);
  const entryGrade = band
    ? `${band.lvl} ${band.low}`
    : canonicalGrade(cls?.qa_grade_key) ?? canonicalGrade(cls?.name);
  if (!entryGrade) return [];
  if (entryGrade === 'JSS 1') return ['Basic 6', 'Basic 5'];
  const prev = previousFeederGrade(entryGrade);
  return prev ? [prev] : [];
}

function resolveGradeForAction(
  action: 'promote' | 'demote' | 'retain' | string | undefined,
  currentGrade: string | null | undefined,
  clsOrGrade:
    | { name?: string | null; qa_grade_key?: string | null; qa_grade_band?: string | null }
    | string
    | null
    | undefined,
  explicitTargetGrade?: string | null,
): string | null {
  if (explicitTargetGrade?.trim()) {
    return cleanGrade(explicitTargetGrade) ?? explicitTargetGrade.trim();
  }
  // Allow passing a direct canonical grade as the action itself (e.g. "JSS 3")
  if (action && (SINGLE_GRADES as readonly string[]).includes(action.trim())) {
    return action.trim();
  }

  const clsObj = typeof clsOrGrade === 'string' ? { qa_grade_key: clsOrGrade } : clsOrGrade;
  // A class whose name gives no single range may hold several levels; its stored range is only a guess.
  const band = clsObj?.name && !joiningRange(clsObj) ? null : resolveClassBand(clsObj);
  const entryGrade = band
    ? `${band.lvl} ${band.low}`
    : canonicalGrade(clsObj?.qa_grade_key) ?? canonicalGrade(clsObj?.name);
  const canonCurrent = canonicalGrade(currentGrade);

  // Joining a class is not a promotion: a Basic 2 learner added to Basic 1-3 stays in Basic 2.
  if (action === 'fit') {
    return gradeThatFits(currentGrade, joiningRange(clsObj));
  }
  if (action === 'retain') {
    return canonCurrent ?? entryGrade ?? null;
  }
  if (action === 'demote') {
    return previousFeederGrade(canonCurrent) ?? entryGrade ?? null;
  }

  // Default / 'promote':
  if (band) {
    // 1. Single-grade class (e.g. JSS 1, JSS 3): everyone promoted/adopted into this class gets its grade
    if (band.low === band.high) {
      return band.label;
    }
    // 2. Multi-grade band class (e.g. JSS 1-3, Basic 4-6, SS 1-3):
    // Basic 5 and Basic 6 promoting into a JSS band always enter at JSS 1
    if (band.lvl === 'JSS' && (canonCurrent === 'Basic 5' || canonCurrent === 'Basic 6')) {
      return 'JSS 1';
    }
    if (band.lvl === 'SS' && canonCurrent === 'JSS 3') {
      return 'SS 1';
    }
    const stepped = nextHigherGrade(canonCurrent);
    if (stepped && bandCoversGrade(band, stepped)) {
      return stepped;
    }
    if (canonCurrent && bandCoversGrade(band, canonCurrent)) {
      return canonCurrent;
    }
    return entryGrade;
  }

  if (canonCurrent === 'Basic 5' || canonCurrent === 'Basic 6') {
    const rawName = (clsObj?.name ?? clsObj?.qa_grade_key ?? '').toLowerCase();
    if (rawName.includes('jss') || rawName.includes('teen')) return 'JSS 1';
  }

  return nextHigherGrade(canonCurrent) ?? entryGrade ?? canonCurrent ?? null;
}

export const dynamic = 'force-dynamic';

function adminClient() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Caller = { role: string; id: string; school_id: string | null };

async function requireStaff(): Promise<Caller | { _err: string } | null> {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { _err: `auth:${error?.message ?? 'no user'}` };
  const { data: caller, error: dbErr } = await adminClient()
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  if (!caller) return { _err: `profile:${dbErr?.message ?? 'not found'} uid=${user.id}` };
  if (!['admin', 'teacher', 'school'].includes(caller.role)) return { _err: `role:${caller.role}` };
  return caller as Caller;
}

/**
 * Returns true if the calling staff member is allowed to manage students in the given class.
 * - admin:  always allowed
 * - school: class must belong to their school
 * - teacher: class must belong to one of their assigned schools
 */
async function callerHasClassAccess(caller: Caller, classSchoolId: string | null): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (!classSchoolId) return true; // class has no school restriction

  if (caller.role === 'school') {
    return caller.school_id === classSchoolId;
  }

  if (caller.role === 'teacher') {
    if (caller.school_id === classSchoolId) return true;
    const { data: ts } = await adminClient()
      .from('teacher_schools')
      .select('school_id')
      .eq('teacher_id', caller.id)
      .eq('school_id', classSchoolId)
      .maybeSingle();
    return !!ts;
  }

  return false;
}

async function upsertClassTermRoster(
  admin: ReturnType<typeof adminClient>,
  cls: { id: string; term_id?: string | null; school_id?: string | null; program_id?: string | null },
  studentIds: string[],
  status: 'active' | 'paused' | 'withdrawn' | 'completed',
  actorId: string,
) {
  if (studentIds.length === 0) return;
  // Always resolve the live canonical term_id for active enrollments so older classes
  // whose term_id was still pointing at Third Term never stamp stale term IDs onto new rosters.
  let effectiveTermId = cls.term_id ?? null;
  if (status === 'active') {
    // A class that was put away is in use again as soon as somebody joins it.
    await admin.from('classes').update({ status: 'active' }).eq('id', cls.id).eq('status', 'completed');
    const { getSessionBoundary } = await import('@/lib/academic/session-scope');
    const boundary = getSessionBoundary();
    const { data: liveTerm } = await admin
      .from('academic_terms')
      .select('id')
      .eq('term_label', boundary.termLabel)
      .eq('academic_year', boundary.periodLabel)
      .maybeSingle();
    if (liveTerm?.id) {
      effectiveTermId = liveTerm.id;
      if (cls.term_id !== liveTerm.id) {
        await admin.from('classes').update({ term_id: liveTerm.id }).eq('id', cls.id);
      }
    }
  }
  const effectiveCls = { ...cls, term_id: effectiveTermId };
  for (const studentId of studentIds) {
    let lookup = (admin as any)
      .from('class_term_rosters')
      .select('id')
      .eq('class_id', effectiveCls.id)
      .eq('student_id', studentId)
      .limit(1);
    lookup = effectiveCls.term_id ? lookup.eq('term_id', effectiveCls.term_id) : lookup.is('term_id', null);
    const { data: existing, error: lookupErr } = await lookup.maybeSingle();
    if (lookupErr?.code === '42P01') return;
    if (lookupErr) {
      console.warn('[class_term_rosters] lookup failed', lookupErr);
      continue;
    }

    const active = status === 'active';
    const billingPayload = active ? await defaultRosterBillingPayload(admin as any, effectiveCls) : {};
    const payload = {
      class_id: effectiveCls.id,
      student_id: studentId,
      term_id: effectiveCls.term_id ?? null,
      school_id: effectiveCls.school_id ?? null,
      program_id: effectiveCls.program_id ?? null,
      status,
      ended_at: active ? null : new Date().toISOString(),
      reinstated_at: active ? new Date().toISOString() : null,
      ...billingPayload,
      updated_by: actorId,
    };

    const { error } = existing?.id
      ? await (admin as any).from('class_term_rosters').update(payload).eq('id', existing.id)
      : await (admin as any).from('class_term_rosters').insert({
          ...payload,
          started_at: new Date().toISOString(),
          created_by: actorId,
        });
    if (error?.code === '42P01') return;
    if (error) console.warn('[class_term_rosters] upsert failed', error);

    // Prevent duplicate active rows across terms for the same (class_id, student_id):
    // retire any other active rows in this class that belong to an older term_id.
    let cleanupQuery = (admin as any)
      .from('class_term_rosters')
      .update({
        status: active ? 'completed' : status,
        ended_at: new Date().toISOString(),
        updated_by: actorId,
      })
      .eq('class_id', effectiveCls.id)
      .eq('student_id', studentId)
      .eq('status', 'active');
    if (existing?.id) {
      cleanupQuery = cleanupQuery.neq('id', existing.id);
    } else if (effectiveCls.term_id) {
      cleanupQuery = cleanupQuery.neq('term_id', effectiveCls.term_id);
    }
    await cleanupQuery;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/classes/[id]/enroll
// Returns students eligible for this class (scoped to its school), sorted so
// unassigned students come first.
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staffResult = await requireStaff();
  if (!staffResult || '_err' in staffResult) {
    return NextResponse.json(
      { error: staffResult ? `Access denied [${(staffResult as any)._err}]` : 'Access denied' },
      { status: 403 },
    );
  }
  const caller = staffResult as Caller;
  const { id: classId } = await context.params;
  const admin = adminClient();

  // Fetch the class to determine its school, grade, capacity, and term (single query)
  const { data: cls } = await admin
    .from('classes')
    .select('id, name, school_id, teacher_id, term_id, max_students, qa_grade_key, qa_grade_band, schools(name), academic_offerings(enrollment_type)')
    .eq('id', classId)
    .single();

  // Non-admin: verify they have access to this class's school
  if (caller.role !== 'admin') {
    const hasAccess = await callerHasClassAccess(caller, cls?.school_id ?? null);
    if (!hasAccess) {
      return NextResponse.json({ error: 'Access denied to this class' }, { status: 403 });
    }
  }

  let query = admin
    .from('portal_users')
    .select('id, full_name, email, school_id, school_name, section_class, grade, class_id, primary_teacher_id, enrollment_type, is_active, classes:class_id(id, name, teacher_id, term_id, qa_grade_key)')
    .eq('role', 'student')
    .or('is_deleted.eq.false,is_deleted.is.null');

  // Emergency claim mode: include inactive / withdrawn accounts so staff can fix data.
  // Normal enroll list stays limited to active (or null) accounts.
  const claimMode = await isPasteClaimEnabled(admin);
  if (!claimMode) {
    query = query.or('is_active.eq.true,is_active.is.null') as any;
  }

  let sisterSchoolMap = new Map<string, string>();
  let clsSchoolNameForGet: string | null = null;

  // Everyone, admins included, adds from the class's own school. Offering every school
  // was slow and could match a child with the same name somewhere else.
  if (cls?.school_id) {
    // Scope to this class's school + sister schools (e.g. "Quincy Academy" <-> "Quincy Secondary")
    // where ONLY Basic 5 and Basic 6 transition students are surfaced below.
    const { data: allSchools } = await admin.from('schools').select('id, name');
    const schoolRow = (allSchools ?? []).find((sc: any) => sc.id === cls.school_id);
    const schoolName = schoolRow?.name ?? null;
    clsSchoolNameForGet = schoolName;

    const sisterSchools = (allSchools ?? []).filter(
      (sc: any) => sc.id !== cls.school_id && areSisterSchools(schoolName, sc.name),
    );
    sisterSchoolMap = new Map(sisterSchools.map((sc: any) => [sc.id, sc.name as string]));

    const orParts: string[] = [
      `school_id.eq.${cls.school_id}`,
      // Unified Student Identity: always surface specialized-program / Summer School /
      // Bootcamp / unassigned-school students so teachers can enroll them into their
      // regular school class on the exact same account without creating duplicates.
      'school_id.is.null',
      'enrollment_type.neq.school',
    ];
    if (schoolName) {
      orParts.push(`and(school_id.is.null,school_name.eq.${JSON.stringify(schoolName)})`);
    }
    for (const ss of sisterSchools) {
      orParts.push(`school_id.eq.${ss.id}`);
      if (ss.name) {
        orParts.push(`and(school_id.is.null,school_name.eq.${JSON.stringify(ss.name)})`);
      }
    }
    // Also include any school record representing Summer School / Bootcamp / Rillcod Academy
    const specializedSchools = (allSchools ?? []).filter(
      (sc: any) => sc.id !== cls.school_id && isSpecializedProgramRecord(null, sc.name),
    );
    for (const sp of specializedSchools) {
      orParts.push(`school_id.eq.${sp.id}`);
    }
    query = query.or(orParts.join(',')) as any;
  } else {
    // Class has no school — non-admins see nothing (no unconstrained exposure)
    if (caller.role !== 'admin') {
      return NextResponse.json({ students: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }
  }

  const { data: allData, error } = await allRows(query.order('full_name'));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ownerIds = [...new Set((allData ?? []).map((row: any) => row.classes?.teacher_id ?? row.primary_teacher_id).filter(Boolean))];
  const [{ data: owners }, { data: pendingRows }] = await Promise.all([
    ownerIds.length
      ? admin.from('portal_users').select('id, full_name, email').in('id', ownerIds)
      : Promise.resolve({ data: [] as any[] }),
    caller.role === 'teacher'
      ? admin.from('student_transfer_requests').select('id, student_id, status').eq('requested_by', caller.id).eq('to_class_id', classId).eq('status', 'pending')
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const ownerMap = new Map((owners ?? []).map((owner: any) => [owner.id, owner]));
  const pendingByStudent = new Map((pendingRows ?? []).map((row: any) => [row.student_id, row.id]));

  // Exclude students already IN this class; unassigned students sort first.
  const expectedEnrollmentType = Array.isArray((cls as any)?.academic_offerings)
    ? (cls as any).academic_offerings[0]?.enrollment_type
    : (cls as any)?.academic_offerings?.enrollment_type;

  const classBand = resolveClassBand(cls as any);
  const classGrade =
    (cls as any)?.qa_grade_key
    ?? (classBand ? classBand.label : null);
  const feederGrades = feederGradesForClass(cls as any);
  const feederGrade = feederGrades[0] ?? null;
  const feederSet = new Set(feederGrades.map((g) => g.toLowerCase()));

  const isSpecializedDest = isSpecializedProgramRecord(expectedEnrollmentType, (cls as any)?.name);

  const students = (allData ?? [])
    .filter((u: any) => u.class_id !== classId)
    .filter((u: any) => {
      // Unified Student Identity: always allow Summer School / Bootcamp / Specialized Program
      // students to be discovered and linked into Regular School classes (and vice versa).
      const isSpecializedStudent =
        isSpecializedProgramRecord(u.enrollment_type, u.school_name)
        || isSpecializedProgramRecord(null, u.classes?.name);
      if (isSpecializedStudent || isSpecializedDest) return true;

      // For sister-school records (e.g. Quincy Academy -> Quincy Secondary),
      // ONLY surface Basic 5 and Basic 6 transition students.
      if (cls?.school_id && u.school_id && u.school_id !== cls.school_id) {
        const isSister = sisterSchoolMap.has(u.school_id) || areSisterSchools(clsSchoolNameForGet, u.school_name);
        if (isSister) {
          return isSisterSchoolTransitionGrade(u.grade, u.classes?.qa_grade_key, u.section_class);
        }
      }
      return true;
    })
    .map((u: any) => {
      const currentTeacherId = u.classes?.teacher_id ?? u.primary_teacher_id ?? null;
      const studentGrade = canonicalGrade(u.grade || u.classes?.qa_grade_key || u.section_class) || (u.grade || u.classes?.qa_grade_key || '').trim();
      const fromPriorTerm = Boolean(cls?.term_id && u.classes?.term_id && u.classes.term_id !== cls.term_id);
      const isSpecializedStudent =
        isSpecializedProgramRecord(u.enrollment_type, u.school_name)
        || isSpecializedProgramRecord(null, u.classes?.name);
      const isSisterSchoolFeeder = Boolean(
        cls?.school_id
        && u.school_id
        && u.school_id !== cls.school_id
        && (sisterSchoolMap.has(u.school_id) || areSisterSchools(clsSchoolNameForGet, u.school_name))
        && isSisterSchoolTransitionGrade(u.grade, u.classes?.qa_grade_key, u.section_class),
      );
      const sisterSchoolName = isSisterSchoolFeeder
        ? (sisterSchoolMap.get(u.school_id) || u.school_name || 'Sister School')
        : isSpecializedStudent
          ? (u.school_name || 'Summer School / Specialized Program')
          : null;
      const isFeederPromotion = isSisterSchoolFeeder || Boolean(studentGrade && feederSet.has(studentGrade.toLowerCase()));
      const isInClassBand = Boolean(classBand && studentGrade && bandCoversGrade(classBand, studentGrade));
      const isCrossGradePromotion = Boolean(classGrade && studentGrade && studentGrade.toLowerCase() !== classGrade.toLowerCase());
      const suggestedGrade = resolveGradeForAction('fit', studentGrade, cls as any);
      // Session handover + specialized program unity: students moving up from feeder grades,
      // prior terms, grade bands, or Summer School / specialized programs can be unified directly.
      const requiresTransfer = (fromPriorTerm || isFeederPromotion || isInClassBand || isCrossGradePromotion || isSpecializedStudent || isSpecializedDest)
        ? false
        : requiresTeacherTransferRequest({ actorRole: caller.role, currentTeacherId, destinationTeacherId: cls?.teacher_id ?? null });
      return {
        ...u,
        grade: studentGrade || u.grade,
        suggested_grade: suggestedGrade,
        current_class_name: u.classes?.name ?? u.section_class ?? null,
        sister_school_name: sisterSchoolName,
        is_specialized_program: isSpecializedStudent,
        current_teacher_id: currentTeacherId,
        current_teacher_name: ownerMap.get(currentTeacherId)?.full_name ?? null,
        current_teacher_email: ownerMap.get(currentTeacherId)?.email ?? null,
        is_feeder_promotion: isFeederPromotion,
        from_prior_term: fromPriorTerm,
        requires_transfer_request: requiresTransfer,
        pending_transfer_request_id: pendingByStudent.get(u.id) ?? null,
      };
    })
    .sort((a: any, b: any) => {
      if (a.is_feeder_promotion && !b.is_feeder_promotion) return -1;
      if (!a.is_feeder_promotion && b.is_feeder_promotion) return 1;
      if (!a.class_id && b.class_id) return -1;
      if (a.class_id && !b.class_id) return 1;
      return 0;
    });

  // Every open class in this school, empty ones too, since those are the ones waiting to be filled.
  const { data: schoolClasses } = cls?.school_id
    ? await allRows((admin as any)
      .from('classes')
      .select('id, name, teacher_id, qa_grade_key, qa_grade_band, status')
      .eq('school_id', cls.school_id)
      .or('status.is.null,status.not.in.(completed,archived,cancelled,inactive)')
      .order('name'))
    : { data: [] as any[] };

  // Include current class roster from the same single DB pull, excluding soft-withdrawn class_term_rosters
  const { data: classRosterRows } = await allRows((admin as any)
    .from('class_term_rosters')
    .select('student_id, status, updated_at, reinstated_at, started_at')
    .eq('class_id', classId));
  const withdrawnRosterIds = new Set<string>();
  const latestRosterByStudent = new Map<string, any>();
  for (const rr of (classRosterRows ?? []) as any[]) {
    if (!rr?.student_id) continue;
    const prev = latestRosterByStudent.get(rr.student_id);
    const rMs = Date.parse(rr.reinstated_at || rr.updated_at || rr.started_at || '') || 0;
    const pMs = Date.parse(prev?.reinstated_at || prev?.updated_at || prev?.started_at || '') || 0;
    if (!prev || rMs >= pMs) latestRosterByStudent.set(rr.student_id, rr);
  }
  for (const [sid, rr] of latestRosterByStudent.entries()) {
    if (['withdrawn', 'ended', 'removed', 'completed'].includes(String(rr.status ?? '').toLowerCase())) {
      withdrawnRosterIds.add(sid);
    }
  }

  const roster = (allData ?? [])
    .filter((u: any) => u.class_id === classId && u.is_active !== false && !withdrawnRosterIds.has(u.id))
    .map((u: any) => ({
      id: u.id,
      full_name: u.full_name,
      email: u.email ?? null,
      grade: canonicalGrade(u.grade || u.section_class) || u.grade || u.section_class || null,
      is_current_term_active: true,
    }))
    .sort((a: any, b: any) => String(a.full_name || '').localeCompare(String(b.full_name || '')));

  return NextResponse.json(
    {
      class_info: cls
        ? {
            id: (cls as any).id ?? classId,
            name: cls.name,
            school_id: cls.school_id,
            max_students: (cls as any).max_students ?? null,
            qa_grade_key: cls.qa_grade_key ?? null,
            qa_grade_band: cls.qa_grade_band ?? null,
            school_name: Array.isArray((cls as any).schools)
              ? (cls as any).schools[0]?.name ?? clsSchoolNameForGet
              : (cls as any).schools?.name ?? clsSchoolNameForGet,
          }
        : null,
      roster,
      students,
      class_grade: classGrade,
      feeder_grade: feederGrade,
      feeder_grades: feederGrades,
      // The same rule POST and PUT follow: a teacher adds only to their own class, unless the school lets them.
      school_classes: (schoolClasses ?? []).map(({ teacher_id, ...c }: any) => ({ ...c, can_add: caller.role !== 'teacher' || !teacher_id || teacher_id === caller.id || claimMode })),
      may_take: claimMode,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/classes/[id]/enroll
// Body: { studentId: string } — enrol a single student
// ─────────────────────────────────────────────────────────────────────────────
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staffResult = await requireStaff();
  if (!staffResult || '_err' in staffResult) {
    return NextResponse.json(
      { error: staffResult ? `Access denied [${(staffResult as any)._err}]` : 'Access denied' },
      { status: 403 },
    );
  }
  const caller = staffResult as Caller;

  const { id: classId } = await context.params;
  const body = await request.json();
  const studentId: string | undefined = body.studentId;
  if (!studentId) return NextResponse.json({ error: 'studentId required' }, { status: 400 });

  const admin = adminClient();

  // Fetch class — include max_students for the capacity guard and qa_grade_key/qa_grade_band for promotion sync
  const { data: cls, error: clsErr } = await admin
    .from('classes')
    .select('id, name, program_id, max_students, school_id, term_id, teacher_id, qa_grade_key, qa_grade_band')
    .eq('id', classId)
    .single();

  if (clsErr || !cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  // ── Caller school/class access guard ─────────────────────────────────────
  const hasAccess = await callerHasClassAccess(caller, cls.school_id ?? null);
  if (!hasAccess) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to.' },
      { status: 403 },
    );
  }

  // ── School boundary + ownership handled inside reinstateStudentToClass ──
  const gradeAction = body?.gradeAction ?? body?.grade_action;
  const requestedTargetGrade = body?.targetGrade ?? body?.target_grade;
  const directClaim =
    caller.role === 'admin'
    || body?.promoteToClassGrade === true
    || Boolean(gradeAction)
    || (body?.forceClaim === true && await isPasteClaimEnabled(admin));
  if (caller.role === 'teacher' && cls.teacher_id && cls.teacher_id !== caller.id && !directClaim) {
    return NextResponse.json({ error: 'Only the primary owner of this class can manage its roster' }, { status: 403 });
  }

  const { data: currentStu } = await admin.from('portal_users').select('grade').eq('id', studentId).maybeSingle();
  const targetGrade = resolveGradeForAction(
    gradeAction,
    (currentStu as any)?.grade,
    cls as any,
    requestedTargetGrade,
  );

  const reinstate = await reinstateStudentToClass(admin as any, {
    studentId,
    classId,
    actor: { id: caller.id, role: caller.role },
    grade: targetGrade,
    forceCrossTeacher: directClaim || cls.teacher_id === caller.id,
  });

  if (!reinstate.ok) {
    const status =
      reinstate.code === 'CAPACITY' || reinstate.code === 'OTHER_TEACHER' ? 409
        : reinstate.code === 'FORBIDDEN' || reinstate.code === 'SCHOOL' ? 403
          : reinstate.code === 'NOT_FOUND' ? 404
            : 500;
    return NextResponse.json({ error: reinstate.error, code: reinstate.code }, { status });
  }

  // Enrollment email notification
  (async () => {
    const { data: student } = await admin.from('portal_users').select('email, full_name').eq('id', studentId).single();
    if (!student?.email) return;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://rillcod.com';
    const html = buildRillcodTransactionalEmailHtml({
      title: `Enrolled in ${cls.name}`,
      bodyHtml: `<p>Hi ${escapeHtml(student.full_name?.split(' ')[0] || 'there')},</p>
        <p>You have been successfully enrolled in <strong>${escapeHtml(cls.name)}</strong>. Your learning materials are ready.</p>`,
      summaryRows: [{ label: 'Class', value: cls.name }],
      cta: { href: `${appUrl}/dashboard`, label: 'Go to Dashboard' },
    });
    await queueService.queueNotification(studentId, 'email', {
      to: student.email,
      subject: `Enrolled in ${cls.name}`,
      html,
    });
  })().catch(console.error);

  return NextResponse.json({
    success: true,
    reinstated: reinstate.wasWithdrawn,
    reportsTransferred: reinstate.reportsTransferred,
    ownerTeacherId: reinstate.ownerTeacherId,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/classes/[id]/enroll
// Body: { studentIds: string[] } — batch-enrol multiple students at once
// ─────────────────────────────────────────────────────────────────────────────
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staffResult = await requireStaff();
  if (!staffResult || '_err' in staffResult) {
    return NextResponse.json(
      { error: staffResult ? `Access denied [${(staffResult as any)._err}]` : 'Access denied' },
      { status: 403 },
    );
  }
  const caller = staffResult as Caller;

  const { id: classId } = await context.params;
  const body = await request.json();
  const studentIds: string[] | undefined = body.studentIds;
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    return NextResponse.json({ error: 'studentIds array required' }, { status: 400 });
  }

  const admin = adminClient();

  // Fetch class — include max_students for the capacity guard, teacher_id for authorized transfer, qa_grade_key/qa_grade_band for promotion
  const { data: cls } = await admin
    .from('classes')
    .select('id, name, program_id, max_students, school_id, term_id, teacher_id, qa_grade_key, qa_grade_band')
    .eq('id', classId)
    .single();
  if (!cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  // ── Caller school/class access guard ─────────────────────────────────────
  const hasAccess = await callerHasClassAccess(caller, cls.school_id ?? null);
  if (!hasAccess) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to.' },
      { status: 403 },
    );
  }

  // When promoting/demoting into a new grade/session or paste-claim is enabled, staff may claim directly.
  const putGradeAction = body?.gradeAction ?? body?.grade_action;
  const putTargetGrade = body?.targetGrade ?? body?.target_grade;
  const directClaim =
    caller.role === 'admin'
    || body?.promoteToClassGrade === true
    || Boolean(putGradeAction)
    || Boolean(body?.studentActions)
    || (body?.forceClaim === true && await isPasteClaimEnabled(admin));

  if (caller.role === 'teacher' && cls.teacher_id && cls.teacher_id !== caller.id && !directClaim) {
    return NextResponse.json({ error: 'Only the primary owner of this class can manage its roster' }, { status: 403 });
  }

  let allowedIds: string[] = studentIds;
  let rejectedNames: string[] = [];

  if (caller.role !== 'admin' && cls.school_id) {
    const { data: allSchools } = await admin.from('schools').select('id, name');
    const schoolNameById = new Map((allSchools ?? []).map((sc: any) => [sc.id, sc.name as string]));
    const clsSchoolName = schoolNameById.get(cls.school_id) ?? null;

    const { data: studentRows } = await admin
      .from('portal_users')
      .select('id, full_name, school_id, school_name, grade, section_class, classes:class_id(qa_grade_key)')
      .in('id', studentIds)
      .eq('role', 'student');

    const eligible = (studentRows ?? []).filter((s: any) => {
      const sameById   = s.school_id === cls.school_id;
      const sameByName = clsSchoolName && s.school_name === clsSchoolName;
      if (sameById || sameByName) return true;
      // Sister-school transition (e.g. Quincy Academy -> Quincy Secondary):
      // ONLY allowed for Basic 5 and Basic 6 students.
      const srcSchoolName = (s.school_id ? schoolNameById.get(s.school_id) : null) || s.school_name || null;
      const stuClassGradeKey = Array.isArray(s.classes) ? s.classes[0]?.qa_grade_key : s.classes?.qa_grade_key;
      return areSisterSchools(clsSchoolName, srcSchoolName)
        && isSisterSchoolTransitionGrade(s.grade, stuClassGradeKey, s.section_class);
    });
    const rejected = (studentRows ?? []).filter((s: any) => !eligible.some((e: any) => e.id === s.id));

    rejectedNames = rejected.map((s: any) => s.full_name ?? s.id);
    allowedIds = eligible.map((s: any) => s.id);

    if (allowedIds.length === 0) {
      return NextResponse.json(
        {
          error: `School boundary violation: students from another school can only transition across sister schools if they are in Basic 5 or Basic 6.`,
          rejected: rejectedNames,
        },
        { status: 403 },
      );
    }
  }

  // ── Teacher ownership: only block ACTIVE students under another teacher
  // unless direct claim (paste-claim feature / admin) is active.
  let rejectedOtherTeacher: string[] = [];
  if (!directClaim && caller.role === 'teacher' && allowedIds.length > 0) {
    const { data: studentsWithClass } = await admin
      .from('portal_users')
      .select('id, full_name, class_id')
      .in('id', allowedIds)
      .not('class_id', 'is', null)
      .neq('class_id', classId)
      .eq('role', 'student');

    if ((studentsWithClass ?? []).length > 0) {
      const occupiedClassIds = [...new Set((studentsWithClass ?? []).map((s: any) => s.class_id))];
      const [{ data: occupiedClasses }, { data: rosterRows }] = await Promise.all([
        admin.from('classes').select('id, teacher_id').in('id', occupiedClassIds),
        (admin as any)
          .from('class_term_rosters')
          .select('student_id, class_id, status')
          .in('student_id', (studentsWithClass ?? []).map((s: any) => s.id))
          .in('class_id', occupiedClassIds),
      ]);

      const otherTeacherClassIds = new Set(
        (occupiedClasses ?? [])
          .filter((c: any) => c.teacher_id && c.teacher_id !== caller.id)
          .map((c: any) => c.id),
      );

      const activeOnOther = new Set<string>();
      for (const s of studentsWithClass ?? []) {
        if (!otherTeacherClassIds.has(s.class_id)) continue;
        const roster = (rosterRows ?? []).find(
          (r: any) => r.student_id === s.id && r.class_id === s.class_id,
        );
        const status = roster?.status ?? 'active';
        if (status === 'active') activeOnOther.add(s.id);
      }

      if (activeOnOther.size > 0) {
        const protected_ = (studentsWithClass ?? []).filter((s: any) => activeOnOther.has(s.id));
        rejectedOtherTeacher = protected_.map((s: any) => s.full_name ?? s.id);
        allowedIds = allowedIds.filter((id) => !activeOnOther.has(id));

        if (allowedIds.length === 0) {
          return NextResponse.json(
            {
              error: `Cannot move students: ${rejectedOtherTeacher.length} student(s) are still active in another teacher's class. Enable Allow Paste-Name Claim in LMS Settings to take them directly, or send transfer requests.`,
              protectedStudents: rejectedOtherTeacher,
            },
            { status: 409 },
          );
        }
      }
    }
  }

  const { data: currentStuRows } = allowedIds.length > 0
    ? await admin.from('portal_users').select('id, grade, class_arm, class_id').in('id', allowedIds)
    : { data: [] as any[] };
  const currentGradeById = new Map((currentStuRows ?? []).map((r: any) => [r.id, r.grade]));
  const currentClassById = new Map<string, string | null>((currentStuRows ?? []).map((r: any) => [r.id, r.class_id ?? null]));
  const perStudentActions: Record<string, string> =
    body?.studentActions && typeof body.studentActions === 'object' ? body.studentActions : {};

  const studentArms: Record<string, string> =
    body?.studentArms && typeof body.studentArms === 'object' ? body.studentArms : {};
  const armFor = (sid: string) => (/^[A-D]$/i.test(String(studentArms[sid] ?? '')) ? String(studentArms[sid]) : null);

  const enrolledIds: string[] = [];
  const notAdded: Array<{ id: string; error: string }> = [];
  let reportsTransferred = 0;

  // Places are shared out once, before several learners are moved at the same time.
  let moving = allowedIds;
  if (cls.max_students != null && cls.max_students > 0) {
    const { data: taken } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
    let left = Math.max(0, cls.max_students - Number(taken ?? 0));
    moving = allowedIds.filter((sid) => {
      if (currentClassById.get(sid) === classId) return true;
      if (left > 0) { left -= 1; return true; }
      notAdded.push({ id: sid, error: `Class "${cls.name}" is full (${cls.max_students} places).` });
      return false;
    });
  }

  const moveOne = async (sid: string) => {
    const rowAction = perStudentActions[sid] || putGradeAction || (body?.promoteToClassGrade === false ? 'retain' : 'promote');
    const result = await reinstateStudentToClass(admin as any, {
      studentId: sid,
      classId,
      actor: { id: caller.id, role: caller.role },
      grade: resolveGradeForAction(rowAction, currentGradeById.get(sid), cls as any, putTargetGrade),
      classArm: armFor(sid),
      forceCrossTeacher: directClaim || cls.teacher_id === caller.id,
    });
    if (result.ok) {
      enrolledIds.push(sid);
      reportsTransferred += result.reportsTransferred;
    } else {
      notAdded.push({ id: sid, error: result.error });
    }
  };
  for (let i = 0; i < moving.length; i += 5) await Promise.all(moving.slice(i, i + 5).map(moveOne));
  // Learners moved side by side each count the class; count once more when all are in.
  if (moving.length > 1) {
    const left = [...new Set(moving.map((sid) => currentClassById.get(sid)).filter((c): c is string => Boolean(c)))];
    await Promise.all([...new Set([classId, ...left])].map((c) => resyncClassCount(admin as any, c)));
  }

  const { data: activeTotal } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
  const count = Number(activeTotal ?? 0);

  // Enrollment email notifications for batch (fire-and-forget)
  (async () => {
    if (enrolledIds.length === 0) return;
    const { data: students } = await admin.from('portal_users').select('id, email, full_name').in('id', enrolledIds).eq('role', 'student');
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://rillcod.com';
    for (const student of students ?? []) {
      if (!student.email) continue;
      const html = buildRillcodTransactionalEmailHtml({
        title: `Enrolled in ${cls.name}`,
        bodyHtml: `<p>Hi ${escapeHtml(student.full_name?.split(' ')[0] || 'there')},</p>
          <p>You have been successfully enrolled in <strong>${escapeHtml(cls.name)}</strong>. Your learning materials are ready.</p>`,
        summaryRows: [{ label: 'Class', value: cls.name }],
        cta: { href: `${appUrl}/dashboard`, label: 'Go to Dashboard' },
      });
      await queueService.queueNotification(student.id, 'email', {
        to: student.email,
        subject: `Enrolled in ${cls.name}`,
        html,
      });
    }
  })().catch(console.error);

  if (enrolledIds.length > 0) {
    await logAudit(admin as any, {
      action: 'class_students_enrolled',
      actorId: caller.id,
      resourceType: 'class',
      resourceId: classId,
      tableName: 'classes',
      newValue: `${cls.name} · +${enrolledIds.length} student${enrolledIds.length === 1 ? '' : 's'}`,
      newValues: {
        summary: `Enrolled ${enrolledIds.length} student${enrolledIds.length === 1 ? '' : 's'} into ${cls.name}`,
        class_name: cls.name,
        enrolled: enrolledIds.length,
        skipped: studentIds.length - enrolledIds.length,
      },
      request,
    });
  }

  const sexes = body?.studentSexes && typeof body.studentSexes === 'object' ? body.studentSexes : {};
  await Promise.all(enrolledIds.filter((sid: string) => sexes[sid]).map((sid: string) => fillSex(admin, sid, sexes[sid])));

  return NextResponse.json({
    enrolled: enrolledIds.length,
    enrolledIds,
    skipped: studentIds.length - enrolledIds.length,
    notAdded,
    // So an Undo can put the old arm back.
    previousArms: Object.fromEntries((currentStuRows ?? []).filter((r: any) => armFor(r.id)).map((r: any) => [r.id, r.class_arm ?? null])),
    rejectedSchoolBoundary: rejectedNames,
    rejectedOtherTeacher,
    reportsTransferred,
    total: count ?? 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/classes/[id]/enroll
// Body: { studentId: string }    — single remove
//    OR { studentIds: string[] } — bulk remove
// ─────────────────────────────────────────────────────────────────────────────
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staffResult = await requireStaff();
  if (!staffResult || '_err' in staffResult) {
    return NextResponse.json(
      { error: staffResult ? `Access denied [${(staffResult as any)._err}]` : 'Access denied' },
      { status: 403 },
    );
  }
  const caller = staffResult as Caller;
  const { id: classId } = await context.params;
  const admin = adminClient();

  // Fetch class school for the access guard
  const { data: cls } = await admin.from('classes').select('id, name, school_id, program_id, term_id').eq('id', classId).single();

  // ── Caller school/class access guard ─────────────────────────────────────
  const hasAccess = await callerHasClassAccess(caller, cls?.school_id ?? null);
  if (!hasAccess) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to.' },
      { status: 403 },
    );
  }

  // Normalise single or bulk into an array
  const body = await request.json();
  let ids: string[] = [];
  if (Array.isArray(body.studentIds) && body.studentIds.length > 0) {
    ids = body.studentIds;
  } else if (typeof body.studentId === 'string' && body.studentId) {
    ids = [body.studentId];
  }
  if (ids.length === 0) return NextResponse.json({ error: 'studentId or studentIds required' }, { status: 400 });

  // Two modes:
  //  • Soft unenrol (default): KEEP the class tie so the student is never classless and the
  //    class keeps its history — they're just marked 'withdrawn' in this term's roster.
  //    portal_users.is_active is intentionally NOT changed: parents and learners keep login
  //    access to published reports, invoices, certificates, and other historical records.
  //  • Hard remove (body.hard === true): fully WIPE the student account (all FK children +
  //    students + portal_users + auth) — a complete admin-style delete, not just a detach.
  if (body.hard === true) {
    if (caller.role !== 'admin') {
      return NextResponse.json({ error: 'Only an administrator can permanently delete student accounts.' }, { status: 403 });
    }
    // Only students actually in THIS class can be wiped from here (safety).
    const { data: inClass } = await admin
      .from('portal_users').select('id').in('id', ids).eq('class_id', classId).eq('role', 'student');
    const wipeIds = (inClass ?? []).map((r: any) => r.id);
    let wiped = 0;
    for (const uid of wipeIds) {
      const { error } = await (admin as any).rpc('hard_delete_portal_user', { p_id: uid });
      if (!error) { await admin.auth.admin.deleteUser(uid).catch(() => {}); wiped += 1; }
    }
    // Resync count and return — the accounts no longer exist, so no roster/enrolment steps.
    const { data: afterCount } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
    await admin.from('classes').update({ current_students: afterCount ?? 0 }).eq('id', classId);
    await logAudit(admin as any, {
      action: 'students.bulk_delete',
      actorId: caller.id,
      resourceType: 'class',
      resourceId: classId,
      tableName: 'portal_users',
      newValue: `Permanently deleted ${wiped} student account${wiped === 1 ? '' : 's'} from class`,
      newValues: {
        summary: `Permanently deleted ${wiped} student account${wiped === 1 ? '' : 's'} from ${cls?.name || 'class'}`,
        class_name: cls?.name ?? null,
        deleted: wiped,
      },
      request,
    });
    return NextResponse.json({ success: true, hardDeleted: wiped });
  }

  if (cls) await upsertClassTermRoster(admin, cls, ids, 'withdrawn', caller.id);

  // A withdrawal is two writes: the roster row, and the programme enrolment.
  //
  // The second one's result was discarded. When it failed, nothing said so and
  // this route still answered success — leaving a learner withdrawn on the
  // roster and still actively enrolled in the programme. Two learners were
  // found in exactly that state, their enrolments last touched four months
  // before the withdrawal that was supposed to suspend them.
  //
  // Reported rather than thrown: the roster write has already happened, so
  // failing the whole request here would claim nothing was withdrawn when in
  // fact half of it was. The caller is told precisely which half is missing.
  let enrolmentSuspended = true;
  if (cls?.program_id) {
    const { error: suspendError } = await admin
      .from('enrollments')
      .update({
        status: 'suspended',
        updated_at: new Date().toISOString(),
        notes: 'Paused from current term class roster; history and reports preserved.',
      })
      .in('user_id', ids)
      .eq('program_id', cls.program_id);
    if (suspendError) {
      enrolmentSuspended = false;
      console.error('[unenrol] roster updated but programme enrolment not suspended:', suspendError);
    }
  }

  // Resync class count (exact — never drift)
  const { data: afterCount } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
  await admin.from('classes').update({ current_students: afterCount ?? 0 }).eq('id', classId);

  await logAudit(admin as any, {
    action: 'class_student_removed',
    actorId: caller.id,
    resourceType: 'class',
    resourceId: classId,
    tableName: 'class_term_rosters',
    newValue: `Withdrew ${ids.length} student${ids.length === 1 ? '' : 's'} from ${cls?.name || 'class'}`,
    newValues: {
      summary: `Withdrew ${ids.length} student${ids.length === 1 ? '' : 's'} from ${cls?.name || 'class'} (history & reports preserved)`,
      class_name: cls?.name ?? null,
      removed: ids.length,
    },
    request,
  });

  return NextResponse.json({
    success: true,
    removed: ids.length,
    enrolment_suspended: enrolmentSuspended,
    ...(enrolmentSuspended
      ? {}
      : {
        warning:
            'Removed from the class register, but the programme enrolment could not be paused. '
            + 'Run scripts/audit-class-headcount.ts to see who is affected.',
      }),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/classes/[id]/enroll
// Session Roster Confirmation, Grade Sync, Withdrawals & Inline Quick-Add:
// Body:
//  • updates?: Array<{ studentId: string; grade: string }>
//  • withdrawStudentIds?: string[]
//  • quickAddNames?: string[] | string
//  • defaultGrade?: string
// ─────────────────────────────────────────────────────────────────────────────
/** Boy or girl from a class list. It only fills a blank: what is already on record stays. */
async function fillSex(admin: any, studentId: string, sex: unknown) {
  if (sex !== 'male' && sex !== 'female') return;
  const results = await Promise.all([
    admin.from('portal_users').update({ gender: sex }).eq('id', studentId).eq('role', 'student').is('gender', null),
    admin.from('students').update({ gender: sex }).eq('user_id', studentId).is('gender', null),
  ]);
  for (const { error } of results) if (error) console.error('[enroll] gender not saved', error.message);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staffResult = await requireStaff();
  if (!staffResult || '_err' in staffResult) {
    return NextResponse.json(
      { error: staffResult ? `Access denied [${(staffResult as any)._err}]` : 'Access denied' },
      { status: 403 },
    );
  }
  const caller = staffResult as Caller;
  const { id: classId } = await context.params;
  const admin = adminClient();

  const { data: cls } = await admin
    .from('classes')
    .select('id, name, program_id, max_students, school_id, term_id, teacher_id, qa_grade_key, qa_grade_band, schools(name), academic_offerings(enrollment_type)')
    .eq('id', classId)
    .single();
  if (!cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  const hasAccess = await callerHasClassAccess(caller, cls.school_id ?? null);
  if (!hasAccess) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to.' },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const updates: Array<{ studentId: string; grade: string }> = Array.isArray(body?.updates)
    ? body.updates
    : Array.isArray(body?.confirmUpdates)
      ? body.confirmUpdates
      : [];
  const withdrawIds: string[] = Array.isArray(body?.withdrawStudentIds)
    ? body.withdrawStudentIds.filter(Boolean)
    : [];
  const reinstateIds: string[] = Array.isArray(body?.reinstateStudentIds)
    ? body.reinstateStudentIds.filter(Boolean)
    : [];
  const resetPasswordIds: string[] = Array.isArray(body?.resetPasswordIds)
    ? body.resetPasswordIds.filter(Boolean)
    : [];
  const updateStudent = body?.updateStudent && typeof body.updateStudent === 'object'
    ? body.updateStudent as {
        studentId?: string;
        full_name?: string;
        grade?: string | null;
        gender?: string | null;
        class_arm?: string | null;
        resetPassword?: boolean;
      }
    : null;
  const rawQuickNames = body?.quickAddNames;
  const quickLines: string[] = Array.isArray(rawQuickNames)
    ? rawQuickNames.map((s) => String(s ?? '').trim()).filter(Boolean)
    : typeof rawQuickNames === 'string' && rawQuickNames.trim()
      ? rawQuickNames
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const schoolName = (cls as any).schools?.name ?? null;
  const classEnrollmentType = inferCanonicalEnrollmentTypeForClass({
    academicOfferings: (cls as any).academic_offerings,
    className: cls.name,
    schoolId: cls.school_id,
    schoolName,
  });
  const nowIso = new Date().toISOString();

  // 1. Apply in-place grade confirmations / promotions on current roster members
  let updatedCount = 0;
  const confirmedIds: string[] = [];
  for (const item of updates) {
    const sid = item?.studentId?.trim();
    const cleanedG = cleanGrade(item?.grade) ?? item?.grade?.trim();
    if (!sid || !cleanedG) continue;

    const { error: pErr } = await admin
      .from('portal_users')
      .update({
        grade: cleanedG,
        class_id: classId,
        section_class: cls.name,
        enrollment_type: classEnrollmentType,
        is_active: true,
        updated_at: nowIso,
      })
      .eq('id', sid)
      .eq('role', 'student');

    if (!pErr) {
      updatedCount += 1;
      confirmedIds.push(sid);
      await admin
        .from('students')
        .update({
          grade: cleanedG,
          grade_level: cleanedG,
          section: cls.name,
          current_class: cls.name,
          is_active: true,
          status: 'approved',
          updated_at: nowIso,
        })
        .eq('user_id', sid);
    }
  }
    if (confirmedIds.length > 0) {
    await upsertClassTermRoster(admin, cls as any, confirmedIds, 'active', caller.id);
    const { syncStudentAccessAndAllocation } = await import('@/lib/students/student-access-sync');
    await syncStudentAccessAndAllocation(admin as any, {
      studentIds: confirmedIds,
      classId,
      actorId: caller.id,
      syncAuth: true,
    });
  }

  // 2. Withdraw unconfirmed / departed students while keeping their historical records intact
  let withdrawnCount = 0;
  if (withdrawIds.length > 0) {
    await upsertClassTermRoster(admin, cls as any, withdrawIds, 'withdrawn', caller.id);
    if (cls.program_id) {
      await admin
        .from('enrollments')
        .update({
          status: 'suspended',
          updated_at: nowIso,
          notes: 'Paused during session roster confirmation; history and reports preserved.',
        })
        .in('user_id', withdrawIds)
        .eq('program_id', cls.program_id);
    }
    withdrawnCount = withdrawIds.length;
  }

  // 3. Inline Quick-Add / Smart Auto-Adopt (zero duplicate accounts)
  const quickAdded: Array<{
    fullName: string;
    grade: string | null;
    mode: 'adopted' | 'created' | 'confirmed';
    studentId: string;
    email?: string;
    password?: string | null;
  }> = [];
  const quickAmbiguous: Array<{
    input: string;
    candidates: Array<{ id: string; full_name: string; grade: string | null; current_class_name: string | null }>;
  }> = [];
  const quickErrors: Array<{ input: string; error: string }> = [];

  if (quickLines.length > 0) {
    const existingPool = [...await loadSchoolStudentsForClaim(
      admin as any,
      cls.school_id ?? null,
      schoolName,
      classId,
    ).catch(() => [] as Awaited<ReturnType<typeof loadSchoolStudentsForClaim>>)];

    const existingGradesMap = new Map<string, string | null>();
    if (existingPool.length > 0) {
      for (let i = 0; i < existingPool.length; i += 400) {
        const slice = existingPool.slice(i, i + 400).map((s) => s.id);
        const { data: gradeRows } = await admin
          .from('portal_users')
          .select('id, grade')
          .in('id', slice);
        for (const r of gradeRows ?? []) existingGradesMap.set((r as any).id, (r as any).grade ?? null);
      }
    }

    const feederSetForQuick = new Set(feederGradesForClass(cls as any).map((g) => g.toLowerCase()));
    const defaultFallbackGrade =
      cleanGrade(body?.defaultGrade)
      ?? resolveGradeForAction('promote', null, cls as any);
    const forceCreateSet = new Set(
      (Array.isArray(body?.forceCreateNames) ? body.forceCreateNames : [])
        .map((n: unknown) => String(n ?? '').trim().toLowerCase())
        .filter(Boolean),
    );

    // Shared rule with pass-around and paste. Two matching words are not enough:
    // "Samuel Osahon Bello" is not "Samuel Osahon Agha".
    const findNearSchoolDuplicates = (inputName: string) =>
      rankLearners(inputName, existingPool, { limit: 6, lookalikes: true }).filter((m) => m.level !== 'maybe');

    for (const rawLine of quickLines) {
      // Optional inline email support: "Ada Okafor, ada@school.com" or "Ada Okafor <ada@school.com>"
      let explicitEmail: string | null = null;
      let lineWithoutEmail = rawLine;
      const emailMatch = rawLine.match(/[^\s,<]+@[^\s,>]+\.[^\s,>]+/);
      if (emailMatch) {
        explicitEmail = emailMatch[0].toLowerCase();
        lineWithoutEmail = rawLine.replace(emailMatch[0], ' ').replace(/[<>]/g, ' ').replace(/,\s*$/, '').trim();
      }
      const { line: lineWithoutSex, sex } = takeSex(lineWithoutEmail);
      lineWithoutEmail = lineWithoutSex;
      const parsedInline = parseBulkGrade(lineWithoutEmail);
      const stripped = stripBulkGrade(lineWithoutEmail);
      const cleanedName = cleanStudentName(stripped || lineWithoutEmail) || parsePastedStudentNames([lineWithoutEmail])[0];
      if (!cleanedName || cleanedName.length < 2) continue;

      // Check explicit email match first (never duplicate an existing school email)
      let matchedCandidate = explicitEmail
        ? (existingPool.find((s) => (s.email || '').toLowerCase() === explicitEmail) ?? null)
        : null;

      const match = matchedCandidate ? null : matchPastedNamesToStudents([cleanedName], existingPool, classId)[0];
      if (!matchedCandidate) {
        matchedCandidate =
          match?.status === 'claimable' || match?.status === 'already_here'
            ? match.student
            : null;
      }

      if (!matchedCandidate && match?.status === 'ambiguous' && match.candidates.length > 0) {
        const feederMatches = match.candidates.filter((c) => {
          const g = canonicalGrade(existingGradesMap.get(c.id) ?? null);
          return g && feederSetForQuick.has(g.toLowerCase());
        });
        if (feederMatches.length === 1) {
          matchedCandidate = feederMatches[0];
        } else {
          quickAmbiguous.push({
            input: cleanedName,
            candidates: match.candidates.map((c) => ({
              id: c.id,
              full_name: c.full_name,
              grade: existingGradesMap.get(c.id) ?? null,
              current_class_name: c.current_class_name,
            })),
          });
          continue;
        }
      }

      // School-wide anti-duplicate guard: catch middle-name / subset / 1-typo matches across the entire school.
      // If exactly 1 student in the school matches, auto-adopt & full-transfer them instead of creating a duplicate!
      // If 2+ match, pause and let staff pick the exact student (or explicitly confirm creating a new one).
      if (!matchedCandidate && !forceCreateSet.has(cleanedName.toLowerCase())) {
        const nearMatches = findNearSchoolDuplicates(cleanedName);
        if (nearMatches.length === 1 && nearMatches[0].sameWords) {
          matchedCandidate = nearMatches[0].learner;
        } else if (nearMatches.length > 0) {
          // A different spelling is a guess, so a person chooses.
          quickAmbiguous.push({
            input: cleanedName,
            candidates: nearMatches.map(({ learner: c }) => ({
              id: c.id,
              full_name: c.full_name,
              grade: existingGradesMap.get(c.id) ?? null,
              current_class_name: c.current_class_name,
            })),
          });
          continue;
        }
      }

      if (matchedCandidate) {
        const currentG = existingGradesMap.get(matchedCandidate.id) ?? null;
        const targetG =
          parsedInline?.grade
          ?? cleanGrade(body?.defaultGrade)
          ?? resolveGradeForAction('fit', currentG, cls as any)
          ?? defaultFallbackGrade;

        const reinstate = await reinstateStudentToClass(admin as any, {
          studentId: matchedCandidate.id,
          classId,
          actor: { id: caller.id, role: caller.role },
          grade: targetG,
          classArm: parsedInline?.arm ?? null,
          forceCrossTeacher: true,
        });

        if (reinstate.ok) {
          await fillSex(admin, matchedCandidate.id, sex);
          await ensureStudentCardIssued(admin as any, {
            holderId: matchedCandidate.id,
            schoolId: cls.school_id ?? null,
            classId,
            actorId: caller.id,
            metadata: { source: 'session_roster_adopt' },
          }).catch(() => {});

          quickAdded.push({
            fullName: reinstate.fullName,
            grade: targetG ?? null,
            mode: match?.status === 'already_here' ? 'confirmed' : 'adopted',
            studentId: reinstate.studentId,
            email: reinstate.email,
          });
        } else {
          quickErrors.push({ input: cleanedName, error: reinstate.error });
        }
        continue;
      }

      // Not in school yet -> provision brand-new student account & sync to class, registry, and cards
      const targetG = parsedInline?.grade ?? defaultFallbackGrade;
      const firstNamePart = (cleanedName.split(/\s+/)[0] || 'student')
        .toLowerCase()
        .replace(/[^a-z]/g, '')
        .slice(0, 18) || 'student';
      let generatedEmail = explicitEmail || '';
      if (!generatedEmail) {
        for (let attempt = 0; attempt < 6; attempt++) {
          const digits = 100 + Math.floor(Math.random() * 900);
          const candidate = `${firstNamePart}${digits}@rillcod.com`;
          const { data: taken } = await admin
            .from('portal_users')
            .select('id')
            .eq('email', candidate)
            .maybeSingle();
          if (!taken) {
            generatedEmail = candidate;
            break;
          }
        }
        if (!generatedEmail) {
          generatedEmail = `${firstNamePart}${1000 + Math.floor(Math.random() * 9000)}@rillcod.com`;
        }
      }
      const inlineBatchLabel = `Class Roster · ${cls.name}`;

      const provisioned = await findOrCreateStudentPortal(admin as any, {
        email: generatedEmail,
        fullName: cleanedName,
        schoolId: cls.school_id ?? null,
        schoolName,
        classId,
        sectionClass: cls.name,
        grade: targetG,
        enrollmentType: classEnrollmentType,
        batchLabel: inlineBatchLabel,
        classNameForArchive: cls.name,
      });

      if (!provisioned.ok || !provisioned.studentId) {
        quickErrors.push({ input: cleanedName, error: provisioned.error || 'Could not create student account' });
        continue;
      }

      // Ensure registration_batches row carries class_id, program_id, and live student_count
      if (cls.school_id) {
        const { data: batchRow } = await admin
          .from('registration_batches')
          .select('id')
          .eq('school_id', cls.school_id)
          .eq('class_name', inlineBatchLabel)
          .maybeSingle();
        if (batchRow?.id) {
          const { count: regCount } = await admin
            .from('registration_results')
            .select('id', { count: 'exact', head: true })
            .eq('batch_id', batchRow.id);
          await admin
            .from('registration_batches')
            .update({
              class_id: classId,
              program_id: cls.program_id ?? null,
              created_by: caller.id,
              student_count: regCount ?? 1,
            })
            .eq('id', batchRow.id);
        }
      }

      // Ensure students registry shadow row exists & is synced with status 'approved' for Credentials Vault
      const { data: existingReg } = await admin
        .from('students')
        .select('id')
        .eq('user_id', provisioned.studentId)
        .maybeSingle();
      if (!existingReg?.id) {
        await admin.from('students').insert({
          user_id: provisioned.studentId,
          full_name: cleanedName,
          name: cleanedName,
          student_email: provisioned.email ?? generatedEmail,
          school_id: cls.school_id ?? null,
          school_name: schoolName,
          section: cls.name,
          current_class: cls.name,
          grade: targetG ?? null,
          grade_level: targetG ?? null,
          status: 'approved',
          is_active: true,
        });
      }

      await reinstateStudentToClass(admin as any, {
        studentId: provisioned.studentId,
        classId,
        actor: { id: caller.id, role: caller.role },
        grade: targetG,
        classArm: parsedInline?.arm ?? null,
        forceCrossTeacher: true,
      });

      await fillSex(admin, provisioned.studentId, sex);

      await ensureStudentCardIssued(admin as any, {
        holderId: provisioned.studentId,
        schoolId: cls.school_id ?? null,
        classId,
        actorId: caller.id,
        metadata: { source: 'inline_quick_add' },
      }).catch(() => {});

      // Add to in-memory pool immediately so duplicate lines in the same batch never create 2 accounts
      existingPool.push({
        id: provisioned.studentId,
        full_name: cleanedName,
        email: provisioned.email ?? generatedEmail,
        class_id: classId,
        dest_roster_status: 'active',
        is_active: true,
        current_class_name: cls.name,
        current_teacher_name: null,
      });
      existingGradesMap.set(provisioned.studentId, targetG ?? null);

      quickAdded.push({
        fullName: cleanedName,
        grade: targetG ?? null,
        mode: 'created',
        studentId: provisioned.studentId,
        email: provisioned.email,
        password: provisioned.password ?? null,
      });
    }
  }

  // 4. Reinstate withdrawn students
  let reinstatedCount = 0;
  for (const sid of reinstateIds) {
    const res = await reinstateStudentToClass(admin as any, {
      studentId: sid,
      classId,
      actor: { id: caller.id, role: caller.role },
      forceCrossTeacher: true,
    });
    if (res.ok) reinstatedCount += 1;
  }

  // 5. Full inline student CRUD update (+ optional auto-password reset) & bulk password resets
  const resetCredentials: Array<{
    studentId: string;
    fullName: string;
    email: string;
    password: string;
    grade: string | null;
    sectionClass: string;
  }> = [];

  if (updateStudent?.studentId) {
    const sid = updateStudent.studentId;
    const { data: stu } = await admin
      .from('portal_users')
      .select('id, full_name, email, grade, school_id, school_name, class_id')
      .eq('id', sid)
      .eq('role', 'student')
      .maybeSingle();
    // Being in charge of one class gives no right over a learner of another school.
    if (stu && caller.role !== 'admin' && stu.class_id !== classId && stu.school_id !== cls.school_id) {
      return NextResponse.json({ error: 'This learner is not in this school.' }, { status: 403 });
    }

    if (stu) {
      const nextName = updateStudent.full_name?.trim()
        ? (cleanStudentName(updateStudent.full_name) || updateStudent.full_name.trim())
        : stu.full_name;
      const nextGrade = updateStudent.grade !== undefined
        ? (updateStudent.grade ? (cleanGrade(updateStudent.grade) ?? updateStudent.grade) : null)
        : stu.grade;

      const portalPatch: Record<string, unknown> = {
        full_name: nextName,
        grade: nextGrade,
        updated_at: nowIso,
      };
      if (updateStudent.gender !== undefined) portalPatch.gender = updateStudent.gender || null;
      if (updateStudent.class_arm !== undefined) {
        portalPatch.class_arm = updateStudent.class_arm ? updateStudent.class_arm.trim().toUpperCase() : null;
      }

      const { error: saveError } = await admin.from('portal_users').update(portalPatch).eq('id', sid);
      if (saveError) {
        console.error('[classes/enroll] learner update', saveError);
        return NextResponse.json({ error: 'That change was not saved. Please try again.' }, { status: 500 });
      }
      await admin
        .from('students')
        .update({
          full_name: nextName,
          name: nextName,
          grade: nextGrade,
          grade_level: nextGrade,
          ...(updateStudent.gender !== undefined ? { gender: updateStudent.gender || null } : {}),
          updated_at: nowIso,
        })
        .eq('user_id', sid);

      if (stu.email) {
        await admin
          .from('registration_results')
          .update({ full_name: nextName, class_name: cls.name })
          .eq('email', stu.email.trim().toLowerCase());
      }

      if (updateStudent.resetPassword && stu.email) {
        const newPassword = generateTempPassword();
        const { error: authUpdErr } = await admin.auth.admin.updateUserById(sid, {
          password: newPassword,
          email_confirm: true,
          user_metadata: { full_name: nextName, role: 'student' },
        });
        if (!authUpdErr) {
          await archivePortalCredential(admin as any, {
            schoolId: stu.school_id ?? cls.school_id ?? null,
            schoolName: stu.school_name ?? schoolName,
            fullName: nextName,
            email: stu.email,
            password: newPassword,
            className: cls.name,
            batchLabel: `Class Roster · ${cls.name}`,
            status: 'updated',
          });
          resetCredentials.push({
            studentId: sid,
            fullName: nextName,
            email: stu.email,
            password: newPassword,
            grade: nextGrade ?? null,
            sectionClass: cls.name,
          });
        }
      }
    }
  }

  if (resetPasswordIds.length > 0) {
    const { data: targets } = await admin
      .from('portal_users')
      .select('id, full_name, email, grade, school_id, school_name')
      .in('id', resetPasswordIds)
      .eq('role', 'student');

    for (const stu of targets ?? []) {
      if (!stu.email) continue;
      const newPassword = generateTempPassword();
      const { error: authUpdErr } = await admin.auth.admin.updateUserById(stu.id, {
        password: newPassword,
        email_confirm: true,
        user_metadata: { full_name: stu.full_name, role: 'student' },
      });
      if (!authUpdErr) {
        await archivePortalCredential(admin as any, {
          schoolId: stu.school_id ?? cls.school_id ?? null,
          schoolName: stu.school_name ?? schoolName,
          fullName: stu.full_name,
          email: stu.email,
          password: newPassword,
          className: cls.name,
          batchLabel: `Class Roster · ${cls.name}`,
          status: 'updated',
        });
        resetCredentials.push({
          studentId: stu.id,
          fullName: stu.full_name,
          email: stu.email,
          password: newPassword,
          grade: stu.grade ?? null,
          sectionClass: cls.name,
        });
      }
    }
  }

  const { data: activeTotal } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
  await admin.from('classes').update({ current_students: Number(activeTotal ?? 0) }).eq('id', classId);

  return NextResponse.json({
    success: true,
    updatedCount,
    withdrawnCount,
    reinstatedCount,
    quickAdded,
    quickAmbiguous,
    quickErrors,
    resetCredentials,
    total: Number(activeTotal ?? 0),
  });
}
