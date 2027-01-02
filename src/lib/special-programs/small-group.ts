/**
 * A programme taught to a small group: how many places it has, when it meets, and who pays which price.
 * Every answer comes from the programme's own page record, so the office changes it there.
 */
import type { HelpHour } from '@/lib/special-programs/help-hour';
import type { SpecialProgramPage } from '@/lib/special-programs/types';

/** Where a family lives. "abroad" is every country but Nigeria and the UK, and reads dollars. */
export type Place = 'nigeria' | 'uk' | 'abroad';
/** `times` the price in Nigeria. It is charged in naira; `rate` is how many naira make one pound or dollar, so they can read it in their own money. */
export type AbroadPrice = { times: number; rate: number };

export type SmallGroup = {
  /** How many learners one group takes. Empty means there is no limit. */
  places?: number;
  /** Nobody attends at the centre. */
  online_only?: boolean;
  /** "Saturdays", or "Monday to Friday". */
  days?: string;
  /** Nigerian time, 24 hours, such as "16:00". */
  start_time?: string;
  hours?: number;
  /** What a learner must have at home, such as "A laptop, internet and earphones". */
  needs?: string;
  /** For a brother or sister, and for a child we already teach at a partner school. */
  family_fee?: number;
  early_fee?: number;
  early_until?: string;
  /** What families elsewhere pay, as so many times the price in Nigeria. The office types one price and the rest follow. */
  abroad?: { uk?: AbroadPrice; abroad?: AbroadPrice };
  /** The weekly hour when learners can ask for help between classes. */
  help?: HelpHour;
  /** Families may pay by the month: the deposit now and the rest next month, always at the usual price. */
  pay_monthly?: boolean;
};

export type PriceReason = 'usual' | 'early' | 'family' | 'uk' | 'abroad';
export type GroupPrice = { fee: number; usual: number; reason: PriceReason };

type Priced = Pick<SpecialProgramPage, 'online_fee' | 'onsite_fee'> & { content?: SpecialProgramPage['content'] | null };

const LAGOS = 'Africa/Lagos';
const more = (n: unknown) => (Number(n) > 0 ? Number(n) : 0);

const NO_GROUP: SmallGroup = {};
export const groupOf = (page: { content?: SpecialProgramPage['content'] | null }): SmallGroup => page.content?.group ?? NO_GROUP;

/** Today in Nigeria, whatever clock the server or the phone runs on. */
export const lagosToday = (now: Date = new Date()) => now.toLocaleDateString('en-CA', { timeZone: LAGOS });

/** The rule for one place. Without a price of its own, the UK follows the rule for everywhere else. */
export function abroadRule(group: SmallGroup, place: Place): (AbroadPrice & { place: 'uk' | 'abroad'; sign: string }) | null {
  if (place === 'nigeria') return null;
  const good = (r?: AbroadPrice) => (r && more(r.times) && more(r.rate) ? r : null);
  const uk = place === 'uk' ? good(group.abroad?.uk) : null;
  if (uk) return { ...uk, place: 'uk', sign: '£' };
  const rest = good(group.abroad?.abroad);
  return rest ? { ...rest, place: 'abroad', sign: '$' } : null;
}
/** What is charged, in naira, to the nearest ₦500. */
export function feeFor(group: SmallGroup, fee: number, place: Place): number {
  const rule = abroadRule(group, place);
  return rule ? Math.round((fee * rule.times) / 500) * 500 : fee;
}
/** An amount already worked out for a place, in the money that family reads. */
export function sayMoney(group: SmallGroup, charged: number, place: Place): string {
  const rule = abroadRule(group, place);
  return rule ? `${rule.sign}${Math.round(charged / rule.rate).toLocaleString('en-GB')}` : `₦${charged.toLocaleString('en-NG')}`;
}
export const sayFee = (group: SmallGroup, fee: number, place: Place) => sayMoney(group, feeFor(group, fee, place), place);
export const hasAbroadPrice = (group: SmallGroup) => Boolean(abroadRule(group, 'uk') || abroadRule(group, 'abroad'));

/** One price for one child. Discounts never add up: the family pays the lowest one they qualify for. */
export function groupPrice(page: Priced, who: { mode: string; place?: Place; family?: boolean; monthly?: boolean; today?: string }): GroupPrice {
  const group = groupOf(page);
  if (who.mode === 'Onsite') {
    const fee = more(page.onsite_fee);
    return { fee, usual: fee, reason: 'usual' };
  }
  const usual = more(page.online_fee);
  const rule = abroadRule(group, who.place ?? 'nigeria');
  if (rule) { const fee = feeFor(group, usual, rule.place); return { fee, usual: fee, reason: rule.place }; }
  // The lower prices are for paying the whole term at once.
  if (group.pay_monthly && who.monthly) return { fee: usual, usual, reason: 'usual' };
  const early = more(group.early_fee) && group.early_until && (who.today ?? lagosToday()) <= group.early_until ? more(group.early_fee) : 0;
  const family = who.family ? more(group.family_fee) : 0;
  const offers: GroupPrice[] = [{ fee: usual, usual, reason: 'usual' }];
  if (family) offers.push({ fee: family, usual, reason: 'family' });
  if (early) offers.push({ fee: early, usual, reason: 'early' });
  return offers.reduce((best, o) => (o.fee < best.fee ? o : best));
}

/**
 * When a family paying by the month owes the rest: four weeks after the class starts, or after they joined
 * if that was later, and never after the last class. The form, the emails and the reminders all ask here.
 */
export function restDueOn(page: { starts_on?: string | null; ends_on?: string | null; content?: SpecialProgramPage['content'] | null }, joined: string = lagosToday()): string | null {
  if (!groupOf(page).pay_monthly || !page.starts_on) return null;
  const from = joined > page.starts_on ? joined : page.starts_on;
  const due = new Date(Date.parse(`${from}T12:00:00Z`) + 28 * 86_400_000).toISOString().slice(0, 10);
  return page.ends_on && due > page.ends_on ? page.ends_on : due;
}
export const sayDue = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });

/** The same page at the price this family pays, so parts, balances and receipts all follow from it. */
export function atPrice<T extends { online_fee: number; onsite_fee: number }>(page: T, price: GroupPrice, mode: string): T {
  return mode === 'Onsite' ? { ...page, onsite_fee: price.fee } : { ...page, online_fee: price.fee };
}

export const PRICE_REASON: Record<PriceReason, string> = {
  usual: '',
  early: 'Early price',
  family: 'Family price',
  uk: 'Price for families in the UK',
  abroad: 'Price for families outside Nigeria',
};

export function placesLeft(group: SmallGroup, taken: number | null | undefined): number | null {
  if (!more(group.places) || taken == null) return null;
  return Math.max(0, more(group.places) - taken);
}

export function placesWords(left: number | null): string {
  if (left == null) return '';
  if (left === 0) return 'This group is full';
  return left === 1 ? '1 place left' : `${left} places left`;
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** The days in the office's own words: "Saturdays", "Tuesday and Thursday", "Monday to Friday". */
export function groupDays(words: string | undefined): string[] {
  const named = [...(words ?? '').matchAll(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*/gi)].map((m) => WEEKDAYS.findIndex((d) => d.toLowerCase().startsWith(m[1].toLowerCase())));
  if (named.length === 2 && /\b(to|till|until)\b|[-–]/i.test(words!) && named[0] < named[1]) return WEEKDAYS.slice(named[0], named[1] + 1);
  return [...new Set(named)].sort((a, b) => a - b).map((i) => WEEKDAYS[i]);
}

const clock = (at: Date, timeZone: string) =>
  at.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').replace(':00', '').toLowerCase();

/** The moment a class starts on one day. Nigeria is one hour ahead of UTC all year. */
const startOn = (day: string, time: string) => new Date(`${day}T${time}:00+01:00`);
const isTime = (t?: string): t is string => /^([01]\d|2[0-3]):[0-5]\d$/.test(t ?? '');

/** "Saturdays, 4pm to 6pm, Nigerian time" */
export function classTimes(group: SmallGroup): string {
  const days = group.days?.trim() ?? '';
  if (!isTime(group.start_time)) return days;
  const from = startOn('2027-01-02', group.start_time);
  const to = new Date(from.getTime() + more(group.hours) * 3_600_000);
  const hours = more(group.hours) ? `${clock(from, LAGOS)} to ${clock(to, LAGOS)}` : clock(from, LAGOS);
  return [days, hours, 'Nigerian time'].filter(Boolean).join(', ');
}

/**
 * When a class starts somewhere else. Clocks change in some countries during a course,
 * so the day the time moves is given too.
 */
export function startElsewhere(group: SmallGroup, startsOn: string | null | undefined, endsOn: string | null | undefined, timeZone: string): { time: string; then?: { time: string; from: string } } | null {
  if (!isTime(group.start_time) || !startsOn) return null;
  const first = startOn(startsOn, group.start_time);
  if (Number.isNaN(first.getTime())) return null;
  const time = clock(first, timeZone);
  const last = endsOn ? startOn(endsOn, group.start_time) : first;
  for (let day = first.getTime(); day <= last.getTime(); day += 86_400_000) {
    const at = new Date(day);
    const then = clock(at, timeZone);
    if (then === time) continue;
    // A Saturday class moves on its first Saturday after the change, not on the Sunday between.
    const weekly = more(group.hours) && /^(mon|tues|wednes|thurs|fri|satur|sun)days?$/i.test(group.days?.trim() ?? '');
    const gap = weekly ? (7 - (Math.round((day - first.getTime()) / 86_400_000) % 7)) % 7 : 0;
    const moved = new Date(day + gap * 86_400_000);
    if (moved.getTime() > last.getTime()) return { time };
    return { time, then: { time: clock(moved, timeZone), from: moved.toLocaleDateString('en-GB', { timeZone: LAGOS, day: 'numeric', month: 'long' }) } };
  }
  return { time };
}

/** Does this device's clock say the family lives outside Africa? The first guess for which price to show; they can always correct it. */
export const placeOfClock = (zone?: string): Place => { const z = zone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || ''); return !clockIsAbroad(z) ? 'nigeria' : z === 'Europe/London' ? 'uk' : 'abroad'; };
/** A number from another country says where they live better than a clock does. */
export const placeOf = (phone: string, clock: Place): Place => (!phone || phone.startsWith('+234') ? clock : phone.startsWith('+44') ? 'uk' : 'abroad');
export const clockIsAbroad = (zone: string = Intl.DateTimeFormat().resolvedOptions().timeZone || '') => !/^(Africa\/|UTC|Etc\/|$)/.test(zone);
