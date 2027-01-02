import { brandContact } from '@/config/brand';
import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import { sayMonth, type MonthFacts } from '@/lib/communication/month-facts';
import { programSpotlightHtml, programSpotlightLinks } from '@/lib/communication/program-spotlight';

const names = (list: string[]) => (list.length < 2 ? list[0] ?? 'your child' : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The one monthly note to a parent: what each child learnt, what comes next, and how to answer us. */
export function buildMonthlyParentUpdateEmail(input: {
  parentFirstName: string;
  monthLabel: string;
  students: MonthFacts[];
  /** The child's own weekly help hour, when they have one. */
  help?: Array<{ title: string; when: string; where: 'whatsapp' | 'app' }>;
  /** Our Google page. Every parent gets it, whatever they think of us. */
  googleLink?: string;
}): { subject: string; html: string } {
  const { home } = programSpotlightLinks();
  const row = ([label, value]: [string, string]) => `
      <tr><td style="padding:7px 12px 7px 0;font-size:13px;color:#a1a1aa;vertical-align:top;width:38%;">${escapeHtml(label)}</td>
      <td style="padding:7px 0;font-size:14px;color:#ffffff;line-height:1.5;">${escapeHtml(value)}</td></tr>`;
  const children = input.students.map((s) => `
    <h2 style="margin:20px 0 4px;font-size:17px;color:#ffffff;">${escapeHtml(s.name)}</h2>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${sayMonth(s).map(row).join('')}</table>`).join('');
  const help = (input.help ?? []).map((h) => `
    <p style="margin:18px 0 0;"><strong style="color:#ffffff;">Help between classes.</strong> ${escapeHtml(h.title)}: ${escapeHtml(h.when)}, ${h.where === 'app' ? 'in the app' : 'on WhatsApp'}.</p>`).join('') || `
    <p style="margin:18px 0 0;"><strong style="color:#ffffff;">A question?</strong> Call or write on WhatsApp, ${escapeHtml(brandContact.hours)}: ${escapeHtml(brandContact.phoneShort)}.</p>`;
  const ask = `
    <p style="margin:18px 0 0;"><strong style="color:#ffffff;">How are we doing?</strong> <a href="${home}/dashboard/feedback?about=praise" style="color:#f59e0b;">Tell us here</a>, good or bad. ${input.googleLink ? `You can also <a href="${escapeHtml(input.googleLink)}" style="color:#f59e0b;">review us on Google</a>.` : ''}</p>`;
  return {
    subject: `How ${names(input.students.map((s) => s.name))} ${input.students.length > 1 ? 'are' : 'is'} doing at Rillcod — ${input.monthLabel}`,
    html: buildRillcodTransactionalEmailHtml({
      title: `Your Rillcod update — ${input.monthLabel}`,
      bodyHtml: `<p style="margin:0 0 6px;font-size:15px;">Hello ${escapeHtml(input.parentFirstName)}, this is what your ${input.students.length > 1 ? 'children' : 'child'} did with us in the last 30 days.</p>${children}${help}${ask}${programSpotlightHtml()}`,
      cta: { href: `${home}/dashboard/my-children`, label: 'See my children', color: '#f59e0b' },
      footerNote: 'You get this because your child learns with us. You can turn it off in your notification settings.',
    }),
  };
}
