import type { PhoneContact } from './phone-contacts';

type Person = Pick<PhoneContact, 'phone' | 'name' | 'number'> & { onWhatsApp: boolean; quiet: boolean };
export type GroupStep = 'nobody' | 'make' | 'add' | 'link' | 'remove' | 'done';

/** Where the WhatsApp group of a class stands, and the one thing to do next. */
export function groupState<T extends Person>(contacts: T[], inGroup: string[], hasLink: boolean) {
  const inside = new Set(inGroup), here = new Set(contacts.map((c) => c.phone));
  const can = contacts.filter((c) => c.number === 'fine' && c.onWhatsApp && !c.quiet);
  const toAdd = can.filter((c) => !inside.has(c.phone));
  const toRemove = inGroup.filter((phone) => !here.has(phone));
  const inNow = contacts.filter((c) => inside.has(c.phone)).length;
  const step: GroupStep = !inNow && !hasLink ? (can.length ? 'make' : 'nobody')
    : toAdd.length ? 'add' : !hasLink ? 'link' : toRemove.length ? 'remove' : 'done';
  return { step, toAdd, toRemove, inNow, of: can.length };
}

/** "Regila Basic 4-6 Rillcod Parents": what parents will read at the top of the group. */
export function groupName(className: string): string {
  const parts = className.split('·').map((p) => p.trim()).filter(Boolean);
  return `${(parts.length > 1 ? [parts[0], parts.at(-1)] : parts).join(' ')} Rillcod Parents`.slice(0, 100);
}
