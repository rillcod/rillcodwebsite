import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { listUnlinkedStudents, sendUnlinkedParentInvite } from '@/lib/parent-claim/portal-access';
import { loadReplies } from '@/lib/consent/reply-actions';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { recordParentClaimAudit } from '@/lib/parent-claim/audit';

export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['admin', 'teacher']);

async function requireStaff() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Unauthorized', status: 401 as const };

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from('portal_users')
    .select('id, role, school_id, school_name')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile?.role || !STAFF_ROLES.has(profile.role)) {
    return { error: 'Forbidden', status: 403 as const };
  }
  return { admin, profile };
}

/** The schools whose learners this person may see. Null means every school. */
async function schoolsFor(guard: { admin: any; profile: { id: string; role: string; school_id: string | null } }) {
  if (guard.profile.role === 'admin') return null;
  if (guard.profile.role === 'school') return guard.profile.school_id ? [guard.profile.school_id] : [];
  return getTeacherSchoolIds(guard.profile.id, guard.profile.school_id, guard.admin);
}

// GET /api/parent-claim/unlinked: every learner with no parent joined, never a cut list.
export async function GET(req: NextRequest) {
  const guard = await requireStaff();
  if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const { searchParams } = new URL(req.url);
  try {
    const schoolIds = await schoolsFor(guard as any);
    const [rows, forms] = await Promise.all([
      listUnlinkedStudents(guard.admin as any, { schoolIds, schoolName: searchParams.get('school') }),
      loadReplies(guard.admin, { schoolIds: schoolIds ?? undefined }),
    ]);
    // A parent who named this child, or one like them, on a form that is still open.
    const onForm = new Map(forms.list.flatMap((c) => c.looksLike.filter((l) => !l.heldBy && c.parentName).map((l) => [l.id, c.parentName] as const)));
    return NextResponse.json({ rows: rows.map((r) => ({ ...r, onForm: onForm.get(r.studentUserId) ?? null })), total: rows.length });
  } catch (error) {
    console.error('[parent-claim/unlinked]', error);
    return NextResponse.json({ error: 'The list could not be loaded. Please try again.' }, { status: 500 });
  }
}

// POST /api/parent-claim/unlinked  Body: { studentUserIds: string[] }
export async function POST(req: NextRequest) {
  const guard = await requireStaff();
  if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.studentUserIds) ? body.studentUserIds.filter(Boolean) : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: 'studentUserIds array is required' }, { status: 400 });
  }
  if (ids.length > 50) {
    return NextResponse.json({ error: 'Maximum 50 invites per batch' }, { status: 400 });
  }

  const pool = await listUnlinkedStudents(guard.admin as any, { schoolIds: await schoolsFor(guard as any) });
  const byUserId = new Map(pool.map(r => [r.studentUserId, r]));

  const results: Array<{ studentUserId: string; ok: boolean; email?: boolean; whatsapp?: boolean; error?: string }> = [];

  for (const uid of ids) {
    const row = byUserId.get(uid);
    if (!row) {
      results.push({ studentUserId: uid, ok: false, error: 'Not found or already linked' });
      continue;
    }
    if (!row.parentEmail) {
      results.push({ studentUserId: uid, ok: false, error: 'No parent email on file' });
      continue;
    }
    const sent = await sendUnlinkedParentInvite(guard.admin as any, row);
    await recordParentClaimAudit(guard.admin as any, {
      studentId: row.studentUserId,
      actorId: guard.profile.id,
      email: row.parentEmail,
      phone: row.parentPhone,
      action: 'code_sent',
      note: `Staff invite: ${sent.email ? 'email' : ''}${sent.email && sent.whatsapp ? '+' : ''}${sent.whatsapp ? 'WhatsApp' : ''}`,
    });
    results.push({ studentUserId: uid, ok: sent.email || sent.whatsapp, ...sent });
  }

  const okCount = results.filter(r => r.ok).length;
  return NextResponse.json({ results, sent: okCount, failed: results.length - okCount });
}
