/**
 * Where our office is and when it is open.
 *
 * The office writes these in Settings ("Our office"). The server remembers the saved
 * answer (src/lib/server/office.ts) and hands the same one to the browser with each page,
 * so a page, an email and a printed paper can never give two addresses.
 */
export type Office = { office_street: string; office_city: string; office_days: string; office_opens: string; office_closes: string };

export const USUAL_OFFICE: Office = {
  office_street: 'No 26 Ogiesoba Avenue, Off Airport Road, GRA',
  office_city: 'Benin City, Edo State, Nigeria',
  office_days: 'mon-fri',
  office_opens: '08:00',
  office_closes: '16:00',
};

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const OFFICE_DAYS = [['mon-fri', 'Monday – Friday'], ['mon-sat', 'Monday – Saturday'], ['all', 'Every day']] as const;
const LAST_DAY: Record<string, number> = { 'mon-fri': 5, 'mon-sat': 6, all: 7 };

const KEEP = '__rcOffice';
type Home = { [KEEP]?: Office };

/** Blank or unusable answers fall back to the usual one. The address is also printed inside pages, so no tag signs. */
export function rememberOffice(saved: Partial<Office> | null | undefined): void {
  const clean = { ...USUAL_OFFICE };
  for (const key of Object.keys(clean) as Array<keyof Office>) {
    const said = String(saved?.[key] ?? '').replace(/[<>"`]/g, '').replace(/\s+/g, ' ').trim().replace(/,+$/, '');
    if (said) clean[key] = said;
  }
  (globalThis as Home)[KEEP] = clean;
}

export const officeNow = (): Office => (globalThis as Home)[KEEP] ?? USUAL_OFFICE;

/** Runs in the page before anything else, so the browser starts from the server's answer. */
export const officeScript = () => `window.${KEEP}=${JSON.stringify(officeNow()).replace(/</g, '\\u003c')};`;

/** "08:00" is "8am" and "17:30" is "5:30pm". */
export function clockWords(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}${hour < 12 ? 'am' : 'pm'}`;
}

export const officeHours = (office = officeNow()) =>
  `${(OFFICE_DAYS.find(([key]) => key === office.office_days) ?? OFFICE_DAYS[0])[1]}, ${clockWords(office.office_opens)} – ${clockWords(office.office_closes)}`;
export const officeOpenDays = (office = officeNow()) => WEEK.slice(0, LAST_DAY[office.office_days] ?? 5);
