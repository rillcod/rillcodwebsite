import { describe, expect, it } from 'vitest';
import { readProgress } from './teams';
import { decideStep, lessonReached, weakAnswer } from './team-check';
import { TEAM_WORK } from './team-work';

const idea = (work: Record<string, string>) => readProgress({ kind: 'project', done: [], work: { idea: work } });
const good = { who: 'A tailor or hair salon', said: 'She forgets who has paid her for the week', does: 'Keep a list of customers and what each one owes' };

describe('what the system decides about a step', () => {
  it('opens the next step when the words are the team’s own', () => {
    expect(weakAnswer(idea(good))).toBeNull();
    expect(decideStep(idea(good), null)).toEqual({ open: true });
  });
  it('asks again for our own example, for one letter pressed many times, and for the same words twice', () => {
    expect(weakAnswer(idea({ ...good, said: TEAM_WORK.project.idea[1].hint }))?.say).toMatch(/our example/);
    expect(weakAnswer(idea({ ...good, does: 'aaaaaaaaaaaa' }))?.say).toMatch(/cannot read/);
    expect(weakAnswer(idea({ ...good, does: good.said }))?.say).toMatch(/twice/);
    expect(decideStep(idea({ who: good.who }), null).open).toBe(false);
  });
  it('sees through shortcuts', () => {
    const say = (does: string, others: unknown[] = []) => weakAnswer(idea({ ...good, does }), others)?.say;
    expect(say('asdfghjkl qwertyui')).toMatch(/cannot read/);
    expect(say('bcdfghjklm')).toMatch(/cannot read/);
    expect(say(TEAM_WORK.project.idea[2].think)).toMatch(/That is the question/);
    expect(say(good.does, [idea(good)])).toMatch(/Another team/);
    expect(say('Garri ₦1,200, beans ₦1,800, rice ₦2,000')).toBeUndefined();
    const plan = readProgress({ kind: 'project', done: ['idea'], work: { idea: good, plan: { see: good.said, facts: 'Two prices from her shop', parts: 'Ada draws and Musa writes' } } });
    expect(weakAnswer(plan)?.say).toMatch(/step before/);
  });
  it('opens one step in a day by itself', () => {
    expect(decideStep({ ...idea(good), autoDay: '2027-01-12' }, null, [], '2027-01-12')).toMatchObject({ open: false, say: expect.stringContaining('tomorrow') });
    expect(decideStep({ ...idea(good), autoDay: '2027-01-11' }, null, [], '2027-01-12')).toEqual({ open: true });
  });
  it('lets a team say that nothing is broken', () => {
    const progress = readProgress({ kind: 'project', done: ['idea', 'plan'], work: { first: { works: 'It adds up three prices', proof: 'Two garri gave 2400, correct', stuck: 'Nothing' } } });
    expect(decideStep(progress, null)).toEqual({ open: true });
  });
  it('does not run ahead of the lessons, and leaves the show to the teacher', () => {
    const lessons = { next: { week: 2 }, stepWeek: { idea: 2, plan: 4 }, due: [] as string[] };
    expect(lessonReached('idea', lessons)).toBe(true);
    expect(lessonReached('plan', lessons)).toBe(false);
    expect(lessonReached('plan', { ...lessons, due: ['plan'] })).toBe(true);
    expect(decideStep(idea(good), { ...lessons, next: { week: 1 } })).toMatchObject({ open: false, say: expect.stringContaining('week 2') });
    const show = readProgress({ kind: 'project', done: ['idea', 'plan', 'first', 'test', 'fix'], work: { show: { tried: '12', said: 'I will use it every Saturday', next: 'A list of people who owe' } } });
    expect(decideStep(show, null)).toMatchObject({ open: false, say: expect.stringContaining('teacher') });
  });
});
