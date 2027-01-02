import { describe, expect, it } from 'vitest';
import { helpIsNow, readHelp, sayHelp } from './help-hour';
const help = readHelp({ day: 'Wednesday', start: '18:00' })!;
describe('the weekly help hour', () => {
  it('is not shown until both the day and the time are set', () => { expect(readHelp({ day: 'Wednesday' })).toBeNull(); expect(readHelp({ day: 'Wed', start: '18:00' })).toBeNull(); expect(readHelp({ day: 'Wednesday', start: '25:00' })).toBeNull(); });
  it('reads as one plain line', () => expect(sayHelp(help)).toMatch(/^Every Wednesday.*6.*7pm/));
  // 27 January 2027 is a Wednesday. 18:00 in Lagos is 17:00 UTC.
  it.each([['16:49', false], ['16:50', true], ['17:29', true], ['17:30', false]])('at %s UTC: %s', (at, now) => expect(helpIsNow(help, new Date(`2027-01-27T${at}:00Z`))).toBe(now));
  it('stays quiet on other days', () => expect(helpIsNow(help, new Date('2027-01-28T17:00:00Z'))).toBe(false));
});
