import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOfficeAutomationControls } from './automation-controls';
import { goesOn, nextDay, parseTimings, schoolFeeTurn, termWeekOn, TIMED_KEYS } from './message-timing';

const terms = [
  { term_label: 'First Term', academic_year: '2026/2027', start_date: '2026-09-14', end_date: '2026-12-18' },
  { term_label: 'Second Term', academic_year: '2026/2027', start_date: '2027-01-11', end_date: '2027-04-09' },
];

describe('weeks chosen for automatic messages', () => {
  it('counts weeks from the first day of term, and none in the holidays', () => {
    expect(termWeekOn(terms, '2027-01-11')?.week).toBe(1);
    expect(termWeekOn(terms, '2027-01-17')?.week).toBe(1);
    expect(termWeekOn(terms, '2027-02-01')?.week).toBe(4);
    expect(termWeekOn(terms, '2026-12-27')).toBeNull();
  });
  it('changes nothing until somebody chooses', () => {
    const { timings } = parseOfficeAutomationControls({ marketing_enabled: true });
    for (const key of TIMED_KEYS) expect(goesOn(key, timings[key], terms, '2026-12-27')).toBe(true);
  });
  it('goes only in the chosen weeks and never in the holidays', () => {
    const chosen = { weeks: [4, 8], day: null };
    expect(goesOn('family_fees', chosen, terms, '2027-02-03')).toBe(true);
    expect(goesOn('family_fees', chosen, terms, '2027-02-10')).toBe(false);
    expect(goesOn('family_fees', chosen, terms, '2026-12-27')).toBe(false);
    expect(nextDay('family_fees', chosen, terms, '2026-12-27')).toBe('2027-02-01');
  });
  it('keeps to the chosen day, but lets the parent update finish later that week', () => {
    const friday = { weeks: [4], day: 5 };
    expect(goesOn('family_fees', friday, terms, '2027-02-05')).toBe(true);
    expect(goesOn('family_fees', friday, terms, '2027-02-06')).toBe(false);
    expect(goesOn('parent_update', friday, terms, '2027-02-04')).toBe(false);
    expect(goesOn('parent_update', friday, terms, '2027-02-06')).toBe(true);
    expect(goesOn('parent_update', friday, terms, '2027-02-08')).toBe(false);
  });
  it('reminds schools in weeks 6, 7 and 8 until other weeks are chosen, three at most', () => {
    const usual = parseTimings(undefined).school_fees;
    expect([5, 6, 7, 8, 9].map((w) => schoolFeeTurn(usual, w))).toEqual([null, 1, 2, 3, null]);
    expect([4, 6, 10].map((w) => schoolFeeTurn({ weeks: [4, 10], day: null }, w))).toEqual([1, null, 2]);
    expect(() => parseTimings({ school_fees: { weeks: [1, 2, 3, 4], day: null } })).toThrow('at most 3');
  });
  it('refuses a week or day that does not exist', () => {
    expect(() => parseTimings({ streaks: { weeks: [0], day: null } })).toThrow('choose weeks');
    expect(() => parseTimings({ streaks: { weeks: [], day: 7 } })).toThrow('choose a day');
    expect(() => parseTimings({ week_done: { weeks: [], day: 1 } })).toThrow('choose a day');
  });
  it('is obeyed by the code that sends each kind', () => {
    const at: Record<string, string[]> = {
      parent_update: ['src/app/api/cron/weekly-summary/route.ts', 'src/app/api/cron/onboarding-sweep/route.ts'],
      week_done: ['src/lib/curriculum/milestone-digest.ts'], family_fees: ['src/app/api/cron/invoice-reminders/route.ts', 'src/app/api/cron/payment-reminders/route.ts'],
      school_fees: ['src/app/api/cron/billing-reminders/route.ts'],
      assignment_reminders: ['src/app/api/cron/assignment-reminders/route.ts'], streaks: ['src/app/api/cron/streak-reminder/route.ts'],
      parent_invites: ['src/lib/server/night-office.ts'], lead_nurture: ['src/app/api/cron/lead-nurture/route.ts'], form_followup: ['src/app/api/cron/form-followup/route.ts'],
      missed_class: ['src/lib/live-sessions/recording-store.ts'], help_hour: ['src/lib/special-programs/help-hour-server.ts'],
    };
    expect(Object.keys(at).sort()).toEqual([...TIMED_KEYS].sort());
    for (const [key, files] of Object.entries(at)) for (const file of files) expect(readFileSync(file, 'utf8')).toContain(`timings.${key}`);
  });
});
