import { describe, expect, it } from 'vitest';
import { readProgress, TEAM_KINDS, type TeamKind } from './teams';
import { answersFor, carriedWork, currentStep, hasBegun, isPrivate, isReady, TEAM_WORK, withAnswers } from './team-work';

const kinds = Object.keys(TEAM_KINDS) as TeamKind[];
const start = (kind: TeamKind) => readProgress({ kind, done: [] });
const fill = (progress: ReturnType<typeof start>) => withAnswers(progress, currentStep(progress)!, Object.fromEntries(answersFor(progress).map((item) => [item.key, item.number ? '12' : `About ${item.key}`]))).progress!;

describe('work a team does on its page', () => {
  it('gives every step a few questions, each led by a real role and with an example that could be saved', () => {
    for (const kind of kinds) for (const [step] of TEAM_KINDS[kind].steps) {
      const asks = TEAM_WORK[kind][step];
      expect(asks.length, step).toBeGreaterThanOrEqual(3);
      expect(new Set(asks.map((ask) => ask.key)).size).toBe(asks.length);
      for (const ask of asks) { expect(TEAM_KINDS[kind].roles).toContain(ask.by); expect(isPrivate(ask.hint)).toBe(false); }
    }
  });
  it('carries earlier answers forward and tells the whole story at the end', () => {
    for (const kind of kinds) {
      let progress = start(kind);
      expect(isReady(progress)).toBe(false);
      for (let step = currentStep(progress); step; step = currentStep(progress)) {
        if (progress.done.length) expect(carriedWork(progress).length, step).toBeGreaterThan(0);
        progress = fill(progress);
        expect(isReady(progress)).toBe(true);
        progress = readProgress({ ...progress, done: [...progress.done, step] });
      }
      expect(carriedWork(progress)).toHaveLength(Object.values(TEAM_WORK[kind]).flat().length);
    }
  });
  it('changes only what a phone sent, so two phones can work together', () => {
    const one = withAnswers(start('project'), 'idea', { who: 'A farmer' }).progress!;
    const two = withAnswers(one, 'idea', { does: '  Adds   up sales ' }).progress!;
    expect(two.work).toEqual({ idea: { who: 'A farmer', does: 'Adds up sales' } });
    expect(hasBegun(two)).toBe(true);
    expect(hasBegun({ kind: 'project', done: [] })).toBe(false);
    expect(withAnswers(two, 'idea', { who: '' }).progress!.work).toEqual({ idea: { does: 'Adds up sales' } });
  });
  it('refuses another step, a phone number, an email address and words where a number goes', () => {
    expect(withAnswers(start('project'), 'show', { tried: '3' }).problem).toBeTruthy();
    for (const said of ['Call 0803 123 4567', '+2348031234567', 'me@mail.com']) expect(withAnswers(start('project'), 'idea', { said }).problem).toBeTruthy();
    expect(isPrivate('Garri ₦1,200, beans ₦1,800, rice ₦2,000')).toBe(false);
    const last = readProgress({ kind: 'project', done: ['idea', 'plan', 'first', 'test', 'fix'] });
    expect(withAnswers(last, 'show', { tried: 'many' }).problem).toBeTruthy();
    expect(withAnswers(start('project'), 'idea', { constructor: 'x', other: 'y' }).progress!.work).toEqual({ idea: {} });
  });
});
