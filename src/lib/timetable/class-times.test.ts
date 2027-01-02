import { describe, expect, it } from 'vitest';
import { clashesFor, meetingsProblem, onThatDay, readNote, readRegisters, sayClash, sayMeetings, type ClassTimes } from './class-times';
import { timetableHtml } from './print-timetable';

const room = (o: Partial<ClassTimes>): ClassTimes => ({ classId: 'a', kind: 'school', name: 'Test · Young Innov · Basic 4-6', schoolId: 's1', school: 'Test School', teacherId: 't', teacher: 'Sample Teacher', termStart: '2027-01-08', termEnd: '2027-04-10', meetings: [{ day: 'Wednesday', start: '14:00', end: '16:00' }], guess: null, ...o });

describe('when a class meets', () => {
  it('reads what teachers typed', () => {
    const say = (note: string) => sayMeetings(readNote(note));
    expect(say('Wed/Fri 2pm - 4pm')).toBe('Wednesday and Friday, 2:00pm to 4:00pm');
    expect(say('Wed/Fri 9am-11am')).toBe('Wednesday and Friday, 9:00am to 11:00am');
    expect(say('Mon & Thurs/ 9 : 00AM- 1 : 00PM')).toBe('Monday and Thursday, 9:00am to 1:00pm');
    expect(say('Tues/Thurs 8:00am')).toBe('Tuesday and Thursday, 8:00am');
    expect(say('Friday/9am')).toBe('Friday, 9:00am');
    expect(say('Every Thursdays')).toBe('Thursday');
    expect(readNote('Flexible')).toEqual([]);
    expect(readNote(null)).toEqual([]);
  });
  it('learns the days from registers and leaves out a rare one', () => {
    const on = (date: string, n: number) => Array.from({ length: n }, () => ({ session_date: date, start_time: '09:00:00', end_time: '13:00:00' }));
    expect(readRegisters([...on('2026-11-27', 16), ...on('2026-11-25', 18), ...on('2026-11-24', 2)])).toEqual([{ day: 'Wednesday', start: '09:00', end: '13:00' }, { day: 'Friday', start: '09:00', end: '13:00' }]);
    expect(readRegisters(on('2026-08-02', 1))).toEqual([]);
  });
  it('never saves half a time', () => {
    expect(meetingsProblem([{ day: 'Monday', start: '09:00', end: '' }])).toMatch(/start and end/);
    expect(meetingsProblem([{ day: 'Monday', start: '09:00', end: '08:00' }])).toMatch(/end after/);
    expect(meetingsProblem([{ day: 'Monday', start: '09:00', end: '10:00' }, { day: 'Monday', start: '09:00', end: '11:00' }])).toMatch(/two lessons/);
    expect(meetingsProblem([{ day: 'Monday', start: '09:00', end: '10:00' }, { day: 'Monday', start: '10:00', end: '11:00' }])).toBeNull();
  });
  it('has no lessons in the holidays', () => {
    expect(onThatDay(room({}), '2027-01-13')).toHaveLength(1);
    expect(onThatDay(room({}), '2027-01-14')).toEqual([]);
    expect(onThatDay(room({}), '2026-12-30')).toEqual([]);
    expect(onThatDay(room({ termStart: null }), '2027-01-13')).toEqual([]);
  });
  it('tells classes taught together from a teacher in two places', () => {
    const all = [room({}), room({ classId: 'b', name: 'Test · B' }), room({ classId: 'c', name: 'Far · C', schoolId: 's2', meetings: [{ day: 'Wednesday', start: '15:00', end: '17:00' }] }), room({ classId: 'd', meetings: [{ day: 'Wednesday', start: '16:00', end: '17:00' }] }), room({ classId: 'e', teacherId: 'x' })];
    expect(clashesFor(all[0], all[0].meetings, all).map((x) => [x.other, x.together])).toEqual([['Test · B', true], ['Far · C', false]]);
  });
  it('keeps online lessons and the school run apart', () => {
    const online = (o: Partial<ClassTimes>) => room({ kind: 'online', schoolId: 'on', ...o });
    const club = online({ classId: 'club', termStart: '2027-01-16', termEnd: '2027-03-13' });
    expect(clashesFor(club, club.meetings, [club, room({})], '2027-01-02')).toMatchObject([{ together: false }]);
    expect(clashesFor(club, club.meetings, [online({ classId: 'two', termStart: '2027-01-20', termEnd: '2027-02-20' })])).toMatchObject([{ together: false }]);
    expect(clashesFor(club, club.meetings, [online({ classId: 'later', termStart: '2027-03-20', termEnd: '2027-04-20' })])).toEqual([]);
    expect(clashesFor(room({}), room({}).meetings, [online({ classId: 'old', termEnd: '2026-08-28' })], '2027-01-02')).toEqual([]);
    expect(sayClash('Sample Teacher', clashesFor(room({}), room({}).meetings, [club])[0])).toContain('online on Wednesday, 2:00pm to 4:00pm');
  });
  it('prints names safely, a page for each school', () => {
    const html = timetableHtml([room({ name: 'T · <b>x</b>' }), room({ classId: 'b', school: 'Second' })], { title: 'All', bySchool: true, logo: '/l.png', date: '1 January 2027' });
    expect(html).not.toContain('<b>x</b>');
    expect(html.match(/<section>/g)).toHaveLength(2);
    expect(html).toContain('2:00pm to 4:00pm');
  });
});
