import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  loadOfficeAutomationControls,
  OFFICE_AUTOMATION_SETTING_KEY,
  parseOfficeAutomationControls,
  type OfficeAutomationControls,
} from '@/lib/communication/automation-controls';
import { loadTermDates } from '@/lib/communication/message-timing';
import { getWhatsAppCloudApiMode, isWhatsAppCloudApiApproved } from '@/lib/whatsapp/approval';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { brandContact } from '@/config/brand';

async function requireAdmin() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const db = createAdminClient();
  const { data: profile } = await db.from('portal_users').select('role,is_active,is_deleted').eq('id', user.id).maybeSingle();
  return profile?.role === 'admin' && profile.is_active && !profile.is_deleted ? { user, db } : null;
}

/** What really went out, so a flood is seen here before a client complains about it. */
async function messagesThisWeek(db: ReturnType<typeof createAdminClient>) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await allRows(db
    .from('communication_delivery_log')
    .select('id, recipient, status, error')
    .eq('automated', true)
    .gte('created_at', weekAgo));
  if (error) return null;
  const perPerson = new Map<string, number>();
  let sent = 0;
  let held = 0;
  for (const row of data ?? []) {
    if (['sent', 'delivered', 'read'].includes(String(row.status))) {
      sent += 1;
      const who = String(row.recipient ?? '');
      perPerson.set(who, (perPerson.get(who) ?? 0) + 1);
    } else if (String(row.error ?? '').startsWith('Held:')) held += 1;
  }
  return { sent, people: perPerson.size, most: Math.max(0, ...perPerson.values()), held };
}

export async function GET() {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ error: 'Admin only' }, { status: 403 });
  try {
    return NextResponse.json({
      controls: await loadOfficeAutomationControls(actor.db as any),
      week: await messagesThisWeek(actor.db),
      terms: await loadTermDates(actor.db as any),
      channels: {
        whatsappApiApproved: isWhatsAppCloudApiApproved(),
        whatsappApiMode: getWhatsAppCloudApiMode(),
        manualWhatsAppUrl: brandContact.whatsapp,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Controls unavailable' }, { status: 503 });
  }
}

export async function PATCH(req: NextRequest) {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ error: 'Admin only' }, { status: 403 });

  try {
    const current = await loadOfficeAutomationControls(actor.db as any);
    const body = await req.json().catch(() => ({}));
    const allowed = Object.keys(current) as Array<keyof OfficeAutomationControls>;
    const patch: Partial<OfficeAutomationControls> = {};
    for (const key of allowed) {
      if (body[key] === undefined) continue;
      // One kind of message is changed at a time; the others keep their weeks.
      Object.assign(patch, { [key]: key === 'timings' ? { ...current.timings, ...body.timings } : body[key] });
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Supply at least one automation control to change.' }, { status: 400 });
    }
    let controls: OfficeAutomationControls;
    try {
      controls = parseOfficeAutomationControls({ ...current, ...patch });
    } catch (invalid) {
      return NextResponse.json({ error: invalid instanceof Error ? invalid.message : 'Invalid setting.' }, { status: 400 });
    }
    const now = new Date().toISOString();
    const { data: saved, error } = await actor.db.from('system_settings').update({
      setting_value: JSON.stringify(controls),
      updated_at: now,
    }).eq('setting_key', OFFICE_AUTOMATION_SETTING_KEY).select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!saved) throw new Error('Office automation controls are missing; no setting was changed.');

    await logAudit(actor.db, {
      action: 'office_automation_controls_updated',
      actorId: actor.user.id,
      tableName: 'system_settings',
      resourceType: 'system_settings',
      oldValues: { controls: current },
      newValues: { changed: patch, resulting_controls: controls },
    });

    return NextResponse.json({
      success: true,
      controls,
      channels: {
        whatsappApiApproved: isWhatsAppCloudApiApproved(),
        whatsappApiMode: getWhatsAppCloudApiMode(),
        manualWhatsAppUrl: brandContact.whatsapp,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to save controls' }, { status: 500 });
  }
}
