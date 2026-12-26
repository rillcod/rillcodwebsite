import { describe, expect, it } from 'vitest';
import { mergePlanWithRelease } from './plan-from-release';
import { choosePart, contentForPart, courseHasPart, partName, partOf, partOfPlan, partPlace, withTopics } from './course-part';

const term = (academic_year: string, term_number: number) => ({ academic_year, term_number });
const weeks = (...names: string[]) => names.map((topic, i) => ({ week: i + 1, topic }));
const COURSE = { terms: [{ term: 1, weeks: weeks('One') }, { term: 2, weeks: weeks('Two') }, { term: 3, weeks: weeks('Three') }, { year: 2, term: 1, weeks: weeks('Four') }] };
const NEW_SCHOOL = { class_id: null, curriculum_year_number: 1, curriculum_term_number: 1, entry_term_number: 2 };

/** Runs a class through the calendar, making each plan the way the daily job does. */
function walk(calendar: Array<ReturnType<typeof term>>, schedule: Record<string, unknown> | null, content = COURSE) {
  const plans: Array<{ planData: unknown; term: ReturnType<typeof term> }> = [];
  return calendar.map((now) => {
    const place = withTopics(choosePart({ now, earlier: plans, schedule }), content);
    if (place.begun && !courseHasPart(content, place.part)) return null;
    const at = partPlace(place.part);
    const made = mergePlanWithRelease({ existingPlanData: null, releaseContent: contentForPart(content, place.part), termLabel: `Term ${at.term}`, programmeYear: at.year })!;
    plans.push({ planData: { ...made, course_part: place.part }, term: now });
    return made.weeks[0].topic;
  });
}
const YEARS = [term('2026/2027', 1), term('2026/2027', 2), term('2026/2027', 3), term('2027/2028', 1), term('2027/2028', 2)];

describe('where a class is in its course', () => {
  it('takes every school through the same path, whichever term it joins', () => {
    expect(walk(YEARS, null)).toEqual(['One', 'Two', 'Three', 'Four', null]);
    expect(walk(YEARS.slice(1), NEW_SCHOOL)).toEqual(['One', 'Two', 'Three', 'Four']);
    expect(walk(YEARS.slice(2), NEW_SCHOOL)).toEqual(['One', 'Two', 'Three']);
  });
  it('does not skip a part when a school misses a term', () => {
    expect(walk([YEARS[0], YEARS[2]], null)).toEqual(['One', 'Two']);
  });
  it('starts a school where the office says, then moves it on', () => {
    expect(walk(YEARS.slice(1), { ...NEW_SCHOOL, curriculum_term_number: 2 })).toEqual(['Two', 'Three', 'Four', null]);
  });
  it('lets the office move one class that has already begun, for that term only', () => {
    const earlier = [{ planData: { weeks: weeks('One'), course_part: 1 }, term: YEARS[0] }];
    const own = { class_id: 'k', entry_term_number: 2, curriculum_year_number: 1, curriculum_term_number: 1 };
    expect(choosePart({ now: YEARS[1], earlier, schedule: own })).toEqual({ part: 1, begun: true });
    expect(choosePart({ now: YEARS[2], earlier: [...earlier, { planData: { weeks: weeks('One'), course_part: 1 }, term: YEARS[1] }], schedule: own }).part).toBe(2);
  });
  it('begins at the first part a course has, and never gives it twice', () => {
    const late = { terms: [{ term: 2, weeks: weeks('Film one') }, { term: 3, weeks: weeks('Film two') }] };
    expect(walk(YEARS, null, late as typeof COURSE)).toEqual(['Film one', 'Film two', null, null, null]);
  });
  it('reads plans made before parts were saved', () => {
    const old = { weeks: weeks('One') };
    expect(partOfPlan(old, 1)).toBe(1);
    // Taught in Third Term, but the topics were the first ones of the course.
    expect(partOfPlan({ weeks: [{ week: 1, topic: 'One', official_position: { programme_year: 1, programme_term: 1 } }] }, 3)).toBe(1);
    expect(choosePart({ now: YEARS[1], earlier: [{ planData: old, term: term('2025/2026', 3) }, { planData: old, term: YEARS[0] }] })).toEqual({ part: 2, begun: true });
  });
  it('ignores an empty plan and a plan for a later term', () => {
    expect(choosePart({ now: YEARS[1], earlier: [{ planData: { weeks: [] }, term: YEARS[0] }, { planData: { weeks: weeks('Two') }, term: YEARS[2] }] })).toEqual({ part: 1, begun: false });
  });
  it('counts on past the first year', () => {
    expect([partOf(1, 3), partOf(2, 1), partPlace(5), partName(2, 2), partName(1)]).toEqual([3, 4, { year: 2, term: 2 }, 'Part 5', 'Part 1']);
  });
});
