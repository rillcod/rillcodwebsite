import { BROUGHT_BACK, joinStoppedClaim, loadStoppedClaims, SET_ASIDE } from '@/lib/parent-claim/stopped';
import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { crmAuthErrorResponse, requireCrmStaff } from '@/lib/crm/auth';
import { getCallerSchoolIds, getIsolatedTeacherContactIds } from '@/lib/crm/scope';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { joinFormFamily, loadFormFamilies } from '@/lib/parents/form-families';
import { loadParentSetup, sendParentInvite } from '@/lib/parents/parent-setup';
import { waitingChanges } from '@/lib/students/change-requests';
import { answerChange } from '@/lib/students/learner-details';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';

export const dynamic = 'force-dynamic';
/** One press never writes to more people than this. */
const MOST_AT_ONCE = 25;

/** What this member of staff may see: everyone, their schools, or only their own classes. */
async function scope() {
  const { caller, db } = await requireCrmStaff();
  const schools = await getCallerSchoolIds(db as any, caller);
  const schoolIds = schools === 'all' ? undefined : schools;
  const own = caller.role === 'teacher' && await isTeacherIsolationOn(db as any)
    ? await getIsolatedTeacherContactIds(db as any, caller.id) : null;
  return { caller, db: db as any, schoolIds, own };
}

export async function GET() {
  try {
    const { caller, db, schoolIds, own } = await scope();
    const [setup, families, stopped, changes, controls] = await Promise.all([
      loadParentSetup(db, Date.now(), schoolIds),
      loadFormFamilies(db, { schoolIds }),
      loadStoppedClaims(db, schoolIds),
      caller.role === 'admin' ? waitingChanges(db) : [],
      caller.role === 'admin' ? loadOfficeAutomationControls(db).catch(() => null) : null,
    ]);
    return NextResponse.json({
      rows: own ? setup.rows.filter((r) => own.has(r.id)) : setup.rows,
      schools: setup.schools,
      questions: families.filter((f) => !own || own.has(f.learner.id)).map((f) => ({
        leadId: f.leadId, childIndex: f.childIndex, learnerId: f.learner.id, parentId: f.parent.id,
        formName: f.formName, learnerName: f.learner.full_name, parentName: f.parent.full_name, sure: f.sure, why: f.why,
      })),
      stopped: stopped.filter((c) => !own || own.has(c.learnerId)),
      changes,
      automatic: controls ? controls.parent_invites_enabled && controls.automatic_messages_enabled : null,
    });
  } catch (e) {
    return crmAuthErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { caller, db, schoolIds, own } = await scope();
    const body = await req.json().catch(() => ({}));

    if (body.action === 'join') {
      const family = (await loadFormFamilies(db, { schoolIds, leadId: String(body.leadId ?? '') }))
        .find((f) => f.learner.id === body.learnerId && f.parent.id === body.parentId && (!own || own.has(f.learner.id)));
      if (!family) return NextResponse.json({ error: 'This child is already joined, or is not in your classes.' }, { status: 409 });
      if (!(await joinFormFamily(db, family, caller.id))) return NextResponse.json({ error: 'Another parent is already joined to this child.' }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'answer_change') {
      if (caller.role !== 'admin') return NextResponse.json({ error: 'Only the office can answer this.' }, { status: 403 });
      if (!(await answerChange(db, String(body.id ?? ''), body.yes === true, caller.id))) return NextResponse.json({ error: 'Somebody has already answered this one.' }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'finish_claim') {
      const claim = (await loadStoppedClaims(db, schoolIds)).find((c) => c.key === body.key && (!own || own.has(c.learnerId)));
      if (!claim) return NextResponse.json({ error: 'This child is already joined, or is not in your classes.' }, { status: 409 });
      const done = await joinStoppedClaim(db, claim, caller.id, typeof body.email === 'string' ? body.email : undefined);
      return done.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: done.error }, { status: done.status ?? 500 });
    }

    // "Not the parent" only takes them off the list. Nothing they sent us is deleted, and it can be undone.
    if (body.action === 'set_aside_claim') {
      const claim = (await loadStoppedClaims(db, schoolIds)).find((c) => c.key === body.key && (!own || own.has(c.learnerId)));
      if (!claim) return NextResponse.json({ error: 'This one is no longer on the list.' }, { status: 409 });
      const kept = await logAudit(db, { action: SET_ASIDE, actorId: caller.id, resourceType: 'parent_claim', newValue: claim.key });
      return kept ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'It did not work. Try again.' }, { status: 500 });
    }
    if (body.action === 'bring_back_claim') {
      const key = String(body.key ?? '');
      const { data: learner } = await db.from('portal_users').select('id, school_id').eq('id', key.split(':')[0]).maybeSingle();
      if (!learner || (schoolIds && !schoolIds.includes(learner.school_id)) || (own && !own.has(learner.id))) return NextResponse.json({ error: 'This child is not in your classes.' }, { status: 403 });
      const kept = await logAudit(db, { action: BROUGHT_BACK, actorId: caller.id, resourceType: 'parent_claim', newValue: key });
      return kept ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'It did not work. Try again.' }, { status: 500 });
    }

    if (body.action === 'invite') {
      const ids = [...new Set((Array.isArray(body.parentIds) ? body.parentIds : []).map(String))];
      if (!ids.length || ids.length > MOST_AT_ONCE) return NextResponse.json({ error: `Pick between 1 and ${MOST_AT_ONCE} parents.` }, { status: 400 });
      const { rows } = await loadParentSetup(db, Date.now(), schoolIds);
      const picked = rows.filter((r) => ids.includes(r.id) && (!own || own.has(r.id)) && r.email && r.children.length && !r.opened);
      let sent = 0;
      for (const row of picked) if (await sendParentInvite(db, row, false)) sent += 1;
      await logAudit(db, { action: 'parents_invited', actorId: caller.id, resourceType: 'parent', newValues: { asked: ids.length, sent } });
      return NextResponse.json({ sent, notSent: ids.length - sent });
    }
    return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 });
  } catch (e) {
    return crmAuthErrorResponse(e);
  }
}
