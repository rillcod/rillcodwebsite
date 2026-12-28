import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { authorSchoolScope, chunk, deliverNewsletter, isRealEmail, NEWSLETTER_TARGETS, resolveRecipients, type NewsletterTarget } from '@/lib/newsletters/push';
import { unfilledGaps } from '@/lib/newsletters/document';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

type Context = { params: Promise<{ id: string }> };

/** The signed-in sender and the newsletter, or the reason they may not send it. */
async function senderAndNewsletter(context: Context) {
  const refuse = (error: string, status: number) => ({ refused: NextResponse.json({ error }, { status }) });
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse('Unauthorized', 401);
  const admin = adminClient();
  const { data: caller } = await admin.from('portal_users').select('id, role, school_id,is_active,is_deleted').eq('id', user.id).single();
  if (!caller?.is_active || caller.is_deleted || !['admin', 'teacher', 'school'].includes(caller.role)) return refuse('Access denied', 403);
  const { id } = await context.params;
  const { data: nl } = await admin.from('newsletters').select('id, title, content, author_id, purpose').eq('id', id).maybeSingle();
  if (!nl) return refuse('Not found', 404);
  const purpose = (nl.purpose || 'service') as 'marketing' | 'service' | 'retention';
  if (purpose === 'marketing' && caller.role !== 'admin') return refuse('Marketing campaigns require administrator approval and sending.', 403);
  if (caller.role !== 'admin' && nl.author_id !== caller.id) return refuse('You can only send your own newsletters', 403);
  return { admin, caller, nl, purpose, id };
}

/** GET → how many people each choice reaches, so nobody sends to everyone by accident. */
export async function GET(request: NextRequest, context: Context) {
  try {
    const found = await senderAndNewsletter(context);
    if ('refused' in found) return found.refused;
    const { admin, caller, purpose } = found;
    const wanted = request.nextUrl.searchParams.get('school_id');
    const schoolScope = caller.role === 'admin' && wanted ? [wanted] : await authorSchoolScope(admin, caller);
    const groups = await Promise.all((['parents', 'students', 'teachers', 'schools'] as const).map(async (target) => {
      const ids = await resolveRecipients(admin, { target, schoolScope, purpose });
      const batches = await Promise.all(chunk(ids, 150).map((batch) => admin.from('portal_users').select('email').in('id', batch)));
      return [target, { people: ids.length, email: batches.flatMap((b) => b.data ?? []).filter((u: any) => isRealEmail(u.email)).length }] as const;
    }));
    const counts: Record<string, { people: number; email: number }> = Object.fromEntries(groups);
    counts.all = groups.reduce((sum, [, g]) => ({ people: sum.people + g.people, email: sum.email + g.email }), { people: 0, email: 0 });
    const controls = await loadOfficeAutomationControls(admin as any);
    const schools = caller.role === 'admin' ? (await admin.from('schools').select('id, name').eq('status', 'approved').neq('is_deleted', true).order('name')).data ?? [] : [];
    return NextResponse.json(
      { counts, schools, schedulingOn: controls.marketing_enabled && controls.newsletter_auto_publish_enabled },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'The number of people could not be counted.' }, { status: 500 });
  }
}

// POST /api/newsletters/[id]/push
// body: { target, sendEmail?, scheduleFor? }
//   scheduleFor (future ISO) → queue it (cron publishes later); else deliver now.
// Recipients are scoped to the author's school(s); admin broadcasts globally.
export async function POST(request: NextRequest, context: Context) {
  try {
    const found = await senderAndNewsletter(context);
    if ('refused' in found) return found.refused;
    const { admin, caller, nl, purpose, id } = found;

    const body = await request.json().catch(() => ({}));
    const target: NewsletterTarget = NEWSLETTER_TARGETS.includes(body.target) ? body.target : 'all';
    if (body.target && target !== body.target) return NextResponse.json({ error: 'Choose who should receive it.' }, { status: 400 });
    if (!nl.content?.trim()) return NextResponse.json({ error: 'Write the newsletter before sending it.' }, { status: 400 });
    const gaps = unfilledGaps(nl.title, nl.content);
    if (gaps.length) return NextResponse.json({ error: `Fill in these gaps first: ${gaps.join(', ')}.` }, { status: 400 });
    const sendEmail = body.sendEmail === true;
    // The office may send to one school. Anybody else already writes only to their own.
    const onlySchool = caller.role === 'admin' && typeof body.schoolId === 'string' && /^[0-9a-f-]{36}$/i.test(body.schoolId) ? body.schoolId : null;
    const forSchool = caller.role === 'admin' ? { school_id: onlySchool } : {};
    const scheduleFor = typeof body.scheduleFor === 'string' ? body.scheduleFor : null;

    // ── Schedule for later ──
    if (scheduleFor) {
      const when = new Date(scheduleFor);
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
        return NextResponse.json({ error: 'Schedule time must be in the future' }, { status: 400 });
      }
      const { error: scheduleError } = await admin.from('newsletters').update({
        status: 'scheduled',
        scheduled_for: when.toISOString(),
        scheduled_target: target,
        scheduled_send_email: sendEmail,
        ...forSchool,
      }).eq('id', id);
      if (scheduleError) throw scheduleError;
      return NextResponse.json({ scheduled: true, scheduledFor: when.toISOString(), target });
    }

    // ── Deliver now ──
    const { error: targetError } = await admin.from('newsletters').update({ scheduled_target: target, ...forSchool }).eq('id', id);
    if (targetError) throw targetError;
    const schoolScope = onlySchool ? [onlySchool] : await authorSchoolScope(admin, caller);
    const audienceIds = purpose === 'marketing' ? await resolveRecipients(admin, { target, schoolScope, purpose: 'service' }) : [];
    const userIds = await resolveRecipients(admin, { target, schoolScope, purpose });
    if (userIds.length === 0 && purpose !== 'marketing') return NextResponse.json({ error: 'No recipients match this audience/scope' }, { status: 400 });
    const allowed = new Set(userIds);
    const suppressedUserIds = audienceIds.filter((userId) => !allowed.has(userId));
    const result = await deliverNewsletter(admin, { newsletterId: id, userIds, suppressedUserIds, sendEmail, purpose });
    return NextResponse.json({ pushed: true, target, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
