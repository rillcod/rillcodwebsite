import { describe, expect, it } from 'vitest';
import { classCoverageFromRows } from './class-coverage';
import { expandPlanWeeksForMeetings } from './school-programme-standing';
import { lessonToRecord, taughtWeeks } from './term-scheme';
import { lessonsInWeek, periodSteps, projectPeriodWeek } from './week-periods';

const weeks = [1, 2, 3].map((week) => ({ week, topic: `T${week}` }));
const scheme = (taught: number[]) => ({ weeks: weeks.map((w) => ({ ...w, kind: 'lesson', taught: taught.includes(w.week), carried: false })) }) as any;

describe('one topic a week, in every school', () => {
  it('makes one lesson a week for a class that meets once or twice', () => {
    expect(lessonsInWeek({ weeks }, 1)).toBe(1);
    expect(lessonsInWeek({ weeks }, 2)).toBe(1);
    expect(expandPlanWeeksForMeetings(weeks, 2)).toEqual(weeks);
  });
  it('keeps the separate lessons of an intensive course', () => {
    expect(lessonsInWeek({ weeks }, 5)).toBe(5);
    const two = [{ week: 1, session: 1 }, { week: 1, session: 2 }];
    expect(lessonsInWeek({ weeks: two }, 1)).toBe(2);
    expect(expandPlanWeeksForMeetings(two, 2)).toEqual(two);
  });
  it('says what each period is for, in day order', () => {
    expect(periodSteps([{ day: 'Wednesday', start: '09:00', end: '10:00' }, { day: 'Monday', start: '09:00', end: '10:00' }]).map((s) => [s.when.split(' ')[0], s.job]))
      .toEqual([['Monday', 'lesson'], ['Wednesday', 'project']]);
  });
});

describe('the second register of the week', () => {
  it('is project time for the topic just taught, not the next topic', () => {
    const held = [{ week: 1, session: 1, classSessionId: 'mon' }];
    expect(lessonToRecord(scheme([1]), held, 1, 'wed', 2)).toMatchObject({ recorded: null, week: 1, session: 2, project: true });
    // Once a week: the next register is the next topic.
    expect(lessonToRecord(scheme([1]), held, 1, 'wed', 1)).toMatchObject({ week: 2, session: 1, project: false });
  });
  it('goes on to the next topic after the project time', () => {
    const held = [{ week: 1, session: 1 }, { week: 1, session: 2 }];
    expect(projectPeriodWeek(scheme([1]).weeks, held, 2)).toBeNull();
    expect(lessonToRecord(scheme([1]), held, 1, 'next', 2)).toMatchObject({ week: 2, session: 1, project: false });
  });
  it('never makes a topic count twice, or count without its lesson', () => {
    expect(taughtWeeks([{ week_number: 1, session_number: 1 }], { plan_data: { weeks }, sessions_per_week: 2 })).toEqual([1]);
    expect(taughtWeeks([{ week_number: 1, session_number: 2 }], { plan_data: { weeks }, sessions_per_week: 2 })).toEqual([]);
    expect(classCoverageFromRows(
      [{ week_number: 1, session_number: 1, status: 'delivered' }, { week_number: 1, session_number: 2, status: 'delivered' }],
      weeks.map((w) => ({ week_number: w.week })),
    )).toEqual({ delivered: 1, planned: 3 });
  });
});
