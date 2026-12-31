import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { deleteRequests, finishLinkedMessages } from '@/lib/communication/clear-requests';

const STATUSES = ['open', 'reopened', 'pending_customer', 'in_progress', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

async function actor() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient() as any;
  const { data: profile } = await admin.from('portal_users').select('id, role, is_active,is_deleted').eq('id', user.id).maybeSingle();
  if (!profile?.is_active || profile.is_deleted) return null;
  return { user, profile, admin };
}

export async function GET(req: NextRequest) {
  const current = await actor();
  if (!current) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (id) {
    const { data: caseRow, error } = await current.admin.from('communication_cases').select('*').eq('id', id).maybeSingle();
    if (error) return NextResponse.json({ error: 'Unable to load case.' }, { status: 500 });
    if (!caseRow) return NextResponse.json({ error: 'Case not found.' }, { status: 404 });
    const allowed = current.profile.role === 'admin' || caseRow.assigned_to === current.user.id || caseRow.requester_id === current.user.id;
    if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { data: events, error: eventsError } = await current.admin.from('communication_case_events').select('*').eq('case_id', id).order('created_at', { ascending: true });
    const [deliveryResult, incidentResult]: any[] = await Promise.all([
      current.admin.from('communication_delivery_log').select('*').eq('case_id', id).order('created_at', { ascending: true }),
      current.profile.role === 'admin'
        ? current.admin.from('safeguarding_incidents').select('*').eq('case_id', id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    const { data: delivery, error: deliveryError } = deliveryResult;
    if (eventsError || deliveryError || incidentResult.error) {
      return NextResponse.json({ error: 'The request opened, but its complete history could not be loaded.' }, { status: 500 });
    }
    const { data: incident } = incidentResult;
    const staffResult: any = current.profile.role === 'admin'
      ? await current.admin.from('portal_users').select('id,full_name,role').eq('is_active', true).in('role', ['admin', 'teacher']).order('full_name')
      : { data: [], error: null };
    const { data: staff, error: staffError } = staffResult;
    if (staffError) return NextResponse.json({ error: 'The request opened, but staff choices could not be loaded.' }, { status: 500 });
    const assignedName = (staff ?? []).find((person: any) => person.id === caseRow.assigned_to)?.full_name || null;
    return NextResponse.json({
      data: { ...caseRow, assigned_name: assignedName, events: events ?? [], delivery: delivery ?? [], incident: incident ?? null },
      staff: staff ?? [],
      canManage: current.profile.role === 'admin' || caseRow.assigned_to === current.user.id,
    });
  }

  const mine = () => {
    const query = current.admin.from('communication_cases').select('*').order('updated_at', { ascending: false });
    if (current.profile.role === 'teacher') return query.eq('assigned_to', current.user.id);
    return current.profile.role === 'admin' ? query : query.eq('requester_id', current.user.id);
  };
  // All unfinished work, however old, then the latest finished work.
  const [unfinished, finished] = await Promise.all([
    allRows(mine().not('status', 'in', '(resolved,closed)')),
    mine().in('status', ['resolved', 'closed']).limit(200),
  ]);
  const error = unfinished.error || finished.error;
  const data = [...(unfinished.data ?? []), ...(finished.data ?? [])];
  if (error) return NextResponse.json({ error: 'Unable to load cases.' }, { status: 500 });
  const staffResult: any = current.profile.role === 'admin'
    ? await current.admin.from('portal_users').select('id,full_name,role').eq('is_active', true).in('role', ['admin', 'teacher']).order('full_name')
    : { data: [], error: null };
  const { data: staff, error: staffError } = staffResult;
  if (staffError) return NextResponse.json({ error: 'Requests loaded, but staff choices could not be loaded.' }, { status: 500 });
  const names = new Map((staff ?? []).map((person: any) => [person.id, person.full_name || 'Staff member']));
  const rows = (data ?? []).map((row: any) => ({ ...row, assigned_name: row.assigned_to ? names.get(row.assigned_to) || 'Assigned staff' : null }));
  return NextResponse.json({ data: rows, staff: staff ?? [], role: current.profile.role });
}

export async function PATCH(req: NextRequest) {
  const current = await actor();
  if (!current) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));

  if (current.profile.role === 'admin' && Array.isArray(body.ids) && body.ids.length) {
    const ids = body.ids.filter((value: unknown): value is string => typeof value === 'string' && value.length > 0);
    if (!ids.length) return NextResponse.json({ error: 'Choose at least one request.' }, { status: 400 });
    if (body.status === 'resolved') {
      const at = new Date().toISOString();
      const { data: done, error: doneError } = await current.admin.from('communication_cases')
        .update({ status: 'resolved', resolved_at: at, next_action: null, next_action_due_at: null, updated_at: at })
        .in('id', ids).not('status', 'in', '(resolved,closed)').select('id');
      if (doneError) return NextResponse.json({ error: 'They were not saved. Please try again.' }, { status: 500 });
      const finishedIds = (done ?? []).map((row: { id: string }) => row.id);
      if (finishedIds.length) {
        await current.admin.from('communication_case_events').insert(finishedIds.map((caseId: string) => ({
          case_id: caseId, channel: 'system', direction: 'internal', source_type: 'case_update', source_id: crypto.randomUUID(),
          subject: 'Marked finished', body: 'Marked finished by the office.', actor_id: current.user.id, metadata: { bulk: true }, automated: false,
        })));
        try { await finishLinkedMessages(current.admin, finishedIds, 'resolved'); } catch (cause) { console.error('[communication-cases] linked messages not finished:', cause); }
      }
      return NextResponse.json({ success: true, updated: finishedIds.length });
    }
    if (typeof body.assignedTo !== 'string') {
      return NextResponse.json({ error: 'Choose a staff owner for bulk assignment.' }, { status: 400 });
    }
    const assignedTo = body.assignedTo.trim();
    let owner: { id: string; role: string; is_active: boolean } | null = null;
    if (assignedTo) {
      const { data } = await current.admin
        .from('portal_users')
        .select('id,role,is_active')
        .eq('id', assignedTo)
        .maybeSingle();
      owner = data;
      if (!owner?.is_active || !['admin', 'teacher'].includes(owner.role)) {
        return NextResponse.json({ error: 'Choose an active teacher or administrator.' }, { status: 400 });
      }
    }
    const { data: cases, error: loadError } = await current.admin
      .from('communication_cases')
      .select('id,restricted,assigned_to')
      .in('id', ids);
    if (loadError) return NextResponse.json({ error: 'Unable to load selected requests.' }, { status: 500 });
    const eligible = (cases ?? []).filter((row: { restricted?: boolean }) => {
      if (!assignedTo) return true;
      if (!row.restricted) return true;
      return owner?.role === 'admin';
    });
    if (!eligible.length) {
      return NextResponse.json({ error: 'No eligible requests in this selection.' }, { status: 400 });
    }
    const now = new Date().toISOString();
    const { error: updateError } = await current.admin
      .from('communication_cases')
      .update({ assigned_to: assignedTo || null, updated_at: now })
      .in(
        'id',
        eligible.map((row: { id: string }) => row.id),
      );
    if (updateError) return NextResponse.json({ error: 'Unable to bulk-assign requests.' }, { status: 500 });
    const { error: eventError } = await current.admin.from('communication_case_events').insert(
      eligible.map((row: { id: string }) => ({
        case_id: row.id,
        channel: 'system',
        direction: 'internal',
        source_type: 'bulk_assign',
        source_id: crypto.randomUUID(),
        subject: 'Bulk assignment',
        body: assignedTo ? `Assigned to staff member ${assignedTo}` : 'Cleared staff assignment',
        actor_id: current.user.id,
        metadata: { bulk: true, assigned_to: assignedTo || null },
        automated: false,
      })),
    );
    return NextResponse.json({
      success: true,
      updated: eligible.length,
      partial: Boolean(eventError),
      warning: eventError ? 'Assignments were saved, but the activity note could not be recorded.' : null,
    }, { status: eventError ? 207 : 200 });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Case id is required.' }, { status: 400 });
  const { data: existing } = await current.admin.from('communication_cases').select('*').eq('id', id).maybeSingle();
  if (!existing) return NextResponse.json({ error: 'Case not found.' }, { status: 404 });
  const canManage = current.profile.role === 'admin' || existing.assigned_to === current.user.id;
  const satisfactionScore = Number(body.satisfactionScore || 0);
  const requesterCanRate = existing.requester_id === current.user.id && satisfactionScore >= 1 && satisfactionScore <= 5 && ['resolved', 'closed'].includes(existing.status);
  if (!canManage && !requesterCanRate) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (requesterCanRate) {
    const outcome = typeof body.outcome === 'string' ? body.outcome.trim().slice(0, 1000) : null;
    const { data, error } = await current.admin.from('communication_cases').update({
      satisfaction_score: satisfactionScore, outcome, updated_at: new Date().toISOString(),
    }).eq('id', id).select('*').single();
    if (error) return NextResponse.json({ error: 'Unable to save outcome.' }, { status: 500 });
    const { error: outcomeError } = await current.admin.from('customer_value_outcomes').insert({
      case_id: id, portal_user_id: current.user.id,
      outcome_type: satisfactionScore >= 4 ? 'helpful' : 'not_helpful', score: satisfactionScore, comment: outcome,
    });
    return NextResponse.json({
      success: true,
      data,
      partial: Boolean(outcomeError),
      warning: outcomeError ? 'Your rating was saved, but its service-outcome record needs review.' : null,
    }, { status: outcomeError ? 207 : 200 });
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.status === 'string') {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
    updates.status = body.status;
    if (['resolved', 'closed'].includes(body.status)) {
      updates.resolved_at = new Date().toISOString();
      updates.next_action = null;
      updates.next_action_due_at = null;
      updates.satisfaction_requested_at = new Date().toISOString();
    }
    if (body.status === 'reopened') {
      updates.resolved_at = null; updates.reopened_count = Number(existing.reopened_count || 0) + 1;
      updates.next_action = 'Review reopened request and respond'; updates.next_action_due_at = new Date(Date.now() + 2 * 3600000).toISOString();
    }
  }
  if (typeof body.priority === 'string') {
    if (!PRIORITIES.includes(body.priority)) return NextResponse.json({ error: 'Invalid priority.' }, { status: 400 });
    updates.priority = body.priority;
  }
  if (current.profile.role === 'admin' && typeof body.assignedTo === 'string') {
    const assignedTo = body.assignedTo.trim();
    if (!assignedTo) updates.assigned_to = null;
    else {
      const { data: owner } = await current.admin.from('portal_users').select('id,role,is_active').eq('id', assignedTo).maybeSingle();
      const roleAllowed = existing.restricted ? owner?.role === 'admin' : ['admin', 'teacher'].includes(owner?.role || '');
      if (!owner?.is_active || !roleAllowed) {
        return NextResponse.json({ error: existing.restricted ? 'Private work can only be assigned to an active administrator.' : 'Choose an active teacher or administrator.' }, { status: 400 });
      }
      updates.assigned_to = owner.id;
    }
  }
  if (typeof body.nextAction === 'string') {
    const nextAction = body.nextAction.trim().slice(0, 500);
    if (!nextAction) return NextResponse.json({ error: 'Next action cannot be empty.' }, { status: 400 });
    updates.next_action = nextAction;
  }
  if (body.nextActionDueAt === null) updates.next_action_due_at = null;
  else if (typeof body.nextActionDueAt === 'string') {
    const due = new Date(body.nextActionDueAt);
    if (Number.isNaN(due.getTime())) return NextResponse.json({ error: 'Invalid next-action due date.' }, { status: 400 });
    updates.next_action_due_at = due.toISOString();
  }
  const { data, error } = await current.admin.from('communication_cases').update(updates).eq('id', id).select('*').single();
  if (error) return NextResponse.json({ error: 'Unable to update case.' }, { status: 500 });
  if (updates.status === 'resolved' || updates.status === 'closed') {
    try { await finishLinkedMessages(current.admin, [id], updates.status); } catch (cause) { console.error('[communication-cases] linked message not finished:', cause); }
  }
  const { error: eventError } = await current.admin.from('communication_case_events').insert({
    case_id: id, channel: 'system', direction: 'internal', source_type: 'case_update', source_id: crypto.randomUUID(),
    subject: 'Case workflow updated', body: `Status: ${data.status}. Next action: ${data.next_action || 'none'}`,
    actor_id: current.user.id, metadata: { changed_fields: Object.keys(updates) }, automated: false,
  });
  return NextResponse.json({
    success: true,
    data,
    partial: Boolean(eventError),
    warning: eventError ? 'The request was updated, but its activity note could not be recorded.' : null,
  }, { status: eventError ? 207 : 200 });
}

/** Only the office deletes. What was said is kept in the activity record first. */
export async function DELETE(req: NextRequest) {
  const current = await actor();
  if (!current) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (current.profile.role !== 'admin') return NextResponse.json({ error: 'Only the office can delete a request.' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? body.ids.filter((value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)).slice(0, 100) : [];
  if (!ids.length) return NextResponse.json({ error: 'Choose at least one request.' }, { status: 400 });
  try {
    const { done, kept } = await deleteRequests(current.admin, ids, current.user.id);
    if (!done.length) return NextResponse.json({ error: kept.map((row) => row.why).join(' ') || 'They are already deleted.' }, { status: 409 });
    return NextResponse.json({ success: true, deleted: done, warning: kept.length ? kept.map((row) => row.why).join(' ') : null });
  } catch (cause) {
    console.error('[communication-cases] delete failed:', cause);
    return NextResponse.json({ error: 'It was not deleted. Please try again.' }, { status: 500 });
  }
}
