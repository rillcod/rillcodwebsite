import { fillFor, READY_MESSAGES } from '@/lib/crm/family-message';
import { REMIND_GAP, reminderWords, sayTo, type Payer } from '@/lib/finance/who-paid';

/** What is still to come for one child's class fee, where families pay it themselves. */
export type ChildFee = Pick<Payer, 'name' | 'grade' | 'fee' | 'payments' | 'state'> & { schoolId: string; school: string; term: string; termKey: string; /** The last reminder, by email or WhatsApp. */ last: string | null };
export type FamilyMember = {
  id: string; name: string; school: string | null; className: string | null;
  /** In plain words. Null when nothing is written for the school this term. */
  paid: string | null; fee: ChildFee | null;
  /** This term's result. */
  result: 'out' | 'written' | 'none';
  /** The newest result a family can open. */
  out: { on: string; term: string | null } | null;
  help: string[];
};
export type Said = { on: string; words: string; by: string | null };
export type Family = {
  phone: string; /** The parent's own name, or empty. */ parent: string; children: FamilyMember[];
  wrote: Said | null; answered: Said | null; chatId: string | null;
  inGroup: boolean; onWhatsApp: boolean; quiet: boolean; numberFine: boolean;
};
export type ToWrite = { key: 'answer' | 'help' | 'result' | 'fee'; why: string; message: string | null };

const DAY = 86_400_000;
/** News of a result is news for three weeks. */
export const RESULT_DAYS = 21;
const ANSWER_DAYS = 30;
/** Every message about a result carries this address, so we can tell it was sent. */
const RESULT_PAGE = 'result-check';
const and = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
const since = (on: string, now: Date) => (now.getTime() - Date.parse(on)) / DAY;
export const daysAgo = (on: string, now: Date) => {
  const day = (d: Date) => Math.floor((d.getTime() + 3_600_000) / DAY); // Lagos is one hour ahead
  const n = Math.max(0, day(now) - day(new Date(on)));
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};
export const waitsForAnswer = (f: Pick<Family, 'answered' | 'wrote'>, now: Date) => !!f.answered && since(f.answered.on, now) <= ANSWER_DAYS && (!f.wrote || f.wrote.on < f.answered.on);

/** The one thing to write to this family about now, or nothing. A family that wrote to us always comes first. */
export function toWriteFor(f: Family, now: Date): ToWrite | null {
  if (waitsForAnswer(f, now)) return { key: 'answer', why: `Wrote to us ${daysAgo(f.answered!.on, now)} and has no answer: “${f.answered!.words.slice(0, 90)}”`, message: null };
  // Never two messages in one week, and never to somebody who asked us to stop.
  if (f.quiet || !f.onWhatsApp || !f.numberFine || (f.wrote && since(f.wrote.on, now) < REMIND_GAP)) return null;
  const fill = (text: string, kids: FamilyMember[]) => fillFor(text, { full_name: f.parent, family: kids.map((k) => ({ name: k.name, school: k.school, className: k.className, left: false })) });

  const help = f.children.filter((c) => c.help.length);
  if (help.length) {
    return { key: 'help', why: help.map((c) => `${c.name}: ${c.help.join('. ')}.`).join(' '), message: fill('Hello {parent},\n\nThis is about {child} at {school}. We want the coding lessons to go well, and we think a little extra help would be good now.\n\nWhen is a good time for a short call? You can also reply here if there is something we should know.\n\nRillcod Technologies', help) };
  }
  const out = f.children.filter((c) => c.out && since(c.out.on, now) <= RESULT_DAYS && !(f.wrote && f.wrote.on > c.out.on && f.wrote.words.includes(RESULT_PAGE)));
  if (out.length) {
    const terms = [...new Set(out.map((c) => c.out!.term).filter(Boolean))];
    return { key: 'result', why: `${and(out.map((c) => c.name))}: ${terms.length === 1 ? `${terms[0]} result` : 'result'} came out ${daysAgo(out.map((c) => c.out!.on).sort().at(-1)!, now)}.`, message: fill(READY_MESSAGES.find((m) => m.id === 'parent')!.body, out) };
  }
  const fees = f.children.flatMap((c) => (c.fee && !(c.fee.last && since(c.fee.last, now) < REMIND_GAP) ? [c.fee] : []));
  if (fees.length) {
    const [first] = fees, same = fees.filter((x) => x.schoolId === first.schoolId);
    // Brothers and sisters are one message, never one each.
    const one = same.length === 1 ? first : { ...first, name: and(same.map((x) => x.name)), grade: null, fee: same.reduce((n, x) => n + x.fee, 0), payments: same.flatMap((x) => x.payments), state: same.some((x) => x.payments.length) ? 'part' as const : 'none' as const };
    return { key: 'fee', why: `${one.name}: ${one.state === 'part' ? 'part of the class fee is still to come' : 'no payment written for the class fee'}, ${first.term}.`, message: `${fill('Hello {parent}.', [])} ${sayTo(reminderWords({ how: 'receipt', term: first.term, school: first.school }), one)}\n\nRillcod Technologies` };
  }
  return null;
}

const FIRST = ['answer', 'help', 'result', 'fee'];
export const orderToWrite = <T extends { next: ToWrite; family: Pick<Family, 'answered' | 'children'> }>(list: readonly T[]) => [...list].sort((a, b) => FIRST.indexOf(a.next.key) - FIRST.indexOf(b.next.key)
  || (a.next.key === 'answer' ? String(a.family.answered?.on).localeCompare(String(b.family.answered?.on)) : (a.family.children[0]?.name ?? '').localeCompare(b.family.children[0]?.name ?? '')));
