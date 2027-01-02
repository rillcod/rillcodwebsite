import { classTimes } from '@/lib/special-programs/small-group';

/** One fixed hour a week when learners of an online class can ask for help. The office sets it on the class page. */
export type HelpHour = { /** "Wednesday" */ day?: string; /** Nigerian time, "18:00". */ start?: string; hours?: number; where?: 'whatsapp' | 'app' };

export const HELP_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const dayNumber = (day: string) => (HELP_DAYS as readonly string[]).indexOf(day);

/** Null until both the day and the time are set, so a half-filled box is never shown to a family. */
export function readHelp(help: HelpHour | null | undefined): Required<HelpHour> | null {
  if (!help || dayNumber(help.day ?? '') < 0 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(help.start ?? '')) return null;
  return { day: help.day!, start: help.start!, hours: Number(help.hours) > 0 ? Number(help.hours) : 1, where: help.where === 'app' ? 'app' : 'whatsapp' };
}

/** "Every Wednesday, 6pm to 7pm, Nigerian time" */
export const sayHelp = (help: Required<HelpHour>) => `Every ${classTimes({ days: help.day, start_time: help.start, hours: help.hours })}`;
export const HELP_WHERE = { whatsapp: 'on WhatsApp', app: 'in the app' } as const;

const SOON_MS = 10 * 60_000, LATE_MS = 30 * 60_000;
/** From ten minutes before it starts until half an hour in, so a reminder that runs every 15 minutes never misses it. */
export function helpIsNow(help: Required<HelpHour>, now: Date): boolean {
  const lagos = new Date(now.getTime() + 3_600_000);
  if ((lagos.getUTCDay() + 6) % 7 !== dayNumber(help.day)) return false;
  const start = Date.parse(`${lagos.toISOString().slice(0, 10)}T${help.start}:00+01:00`);
  return now.getTime() >= start - SOON_MS && now.getTime() < start + Math.min(LATE_MS, help.hours * 3_600_000);
}
