import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { canAccessSchool, getStaffContext } from '@/lib/cards/rbac';
import { notificationsService } from '@/services/notifications.service';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const ctx = await getStaffContext();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const body = await request.json();
  const channel = String(body?.channel || '').toLowerCase();
  if (!['email', 'whatsapp'].includes(channel)) {
    return NextResponse.json({ error: 'Invalid channel' }, { status: 400 });
  }

  const db = createAdminClient();
  const { data: card, error } = await (db as any)
    .from('identity_cards')
    .select('*, portal_users!identity_cards_holder_id_fkey(id, full_name, email, phone, school_id)')
    .eq('id', id)
    .single();
  if (error || !card) return NextResponse.json({ error: 'Card not found' }, { status: 404 });
  if (!canAccessSchool(ctx, card.school_id)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  // Public verify link — the same URL the card's QR encodes, usable by the holder
  // (the old link pointed at the staff-only Card Studio and 403'd for holders).
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '');
  const verifyUrl = `${appUrl}/result-check/${encodeURIComponent(card.verification_code)}`;
  const message = `Hi ${card.portal_users?.full_name || ''}, your ${card.holder_type} access card is ready. Card No: ${card.card_number}. Scan the QR on the card or verify online: ${verifyUrl}`;

  let delivery = { channel, sent: false, whatsapp_url: null as string | null };

  if (channel === 'email') {
    const email = card.portal_users?.email as string | undefined;
    if (!email) return NextResponse.json({ error: 'Holder has no email address' }, { status: 400 });
    await notificationsService.sendExternalEmail({
      to: email,
      subject: `Your ${card.holder_type} access card`,
      automated: false, // A member of staff pressed send.
      html: buildRillcodTransactionalEmailHtml({
        title: 'Your access card is ready',
        bodyHtml: `<p style="margin:0 0 14px;">Hello ${escapeHtml(card.portal_users?.full_name || 'there')}, your card is ready. Scan the code on it, or open it online.</p>`,
        summaryRows: [{ label: 'Card number', value: String(card.card_number ?? '') }],
        cta: { href: verifyUrl, label: 'Open my card' },
      }),
    });
    delivery.sent = true;
  } else {
    const phone = String(card.portal_users?.phone || '').replace(/\s+/g, '');
    const wa = `https://wa.me/${phone.replace(/^\+/, '')}?text=${encodeURIComponent(message)}`;
    delivery = { channel, sent: true, whatsapp_url: wa };
  }

  await (db as any).from('card_audit_logs').insert({
    card_id: card.id,
    actor_id: ctx.id,
    school_id: card.school_id,
    action: `delivery:${channel}`,
    entity: 'identity_card',
    details: delivery,
  });

  return NextResponse.json({ data: delivery });
}

