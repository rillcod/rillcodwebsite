import { describe, expect, it } from 'vitest';
import { bandForGrade } from '@/lib/classes/naming';
import { GROUP_TRACKS, groupsForLevels } from './grouped-tracks';
import { levelsForScope, type ProgressionLevel } from './curriculum';

const all = GROUP_TRACKS.flatMap((g) => g.grades).map((grade) => ({ grade }) as ProgressionLevel);

describe('classes taught in groups', () => {
  it('uses the same groups the class lists use', () => {
    for (const g of GROUP_TRACKS) {
      expect(new Set(g.grades.map((x) => bandForGrade(x)?.label)).size).toBe(1);
    }
  });

  it('has a plan for every year a learner stays, and no topic twice', () => {
    for (const g of GROUP_TRACKS) expect(g.plans).toHaveLength(g.grades.length);
    const topics = GROUP_TRACKS.flatMap((g) => g.plans.flatMap((p) => p.terms));
    expect(new Set(topics).size).toBe(36);
  });

  it('never sells a year the offer leaves out', () => {
    const top = groupsForLevels(levelsForScope(all, 'Basic 1 through SS 2')).at(-1)!;
    expect(top.label).toBe('SS 1 to SS 2');
    expect(top.plans).toHaveLength(2);
    expect(groupsForLevels(all.slice(0, 6)).map((g) => g.name)).toEqual(['Explorers', 'Creators']);
  });

  it('asks for no kit', () => {
    for (const t of GROUP_TRACKS.flatMap((g) => g.plans.flatMap((p) => p.terms))) {
      if (/robot|sensor/i.test(t)) expect(t).toMatch(/on screen/);
    }
  });
});
