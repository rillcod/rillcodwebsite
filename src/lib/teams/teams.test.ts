import { describe, expect, it } from 'vitest';
import { nextStep, placeLearners, readProgress, rolesFor, teamRoles, turnFor, shortName, stepsInWeeks, TEAM_KINDS } from './teams';

const many = (n: number, grade: string | null, tag = 'l') => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, full_name: `${tag} ${String(i).padStart(2, '0')}`, grade }));
describe('making teams', () => {
  it('uses everyone once, keeps sizes even and spreads the older ones', () => {
    const learners = [...many(35, 'JSS 1', 'a'), ...many(18, 'SS 2', 'b')];
    const teams = placeLearners(learners, [], 5);
    expect(teams).toHaveLength(11);
    expect(new Set(teams.flatMap((team) => team.add.map((one) => one.id))).size).toBe(53);
    const sizes = teams.map((team) => team.add.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    for (const team of teams) expect(team.add.some((one) => one.grade === 'SS 2')).toBe(true);
    expect(new Set(teams.map((team) => team.name)).size).toBe(11);
  });
  it('puts a new learner in the smallest team and moves nobody', () => {
    const now = [{ id: 'x', name: 'Team Lions', members: 5 }, { id: 'y', name: 'Team Eagles', members: 4 }];
    expect(placeLearners(many(1, 'JSS 1'), now, 5)).toEqual([{ id: 'y', name: 'Team Eagles', add: many(1, 'JSS 1') }]);
    expect(placeLearners(many(2, 'JSS 1'), now, 5).every((team) => team.id)).toBe(true);
    const more = placeLearners(many(6, 'JSS 1'), now, 5);
    expect(more.find((team) => !team.id)?.name).toBe('Team Rockets');
    expect(placeLearners([], now, 5)).toEqual([]);
  });
  it('mixes teams again in a new term, and gives the same answer inside one term', () => {
    const learners = many(20, 'JSS 1');
    const inTerm = (term: string) => placeLearners(learners, [], 5, term).map((team) => team.add.map((one) => one.id).sort().join());
    expect(inTerm('second')).toEqual(inTerm('second'));
    expect(inTerm('second')).not.toEqual(inTerm('third'));
  });
  it('puts each film step in the lesson that teaches it, and never goes backwards', () => {
    const weeks = ['Choosing Our Story', 'Writing the Script', 'Storyboards', 'Recording Voices', 'First Assessment', 'AI Video Clips', 'Editing Our Film and How We Built It', 'Building Our Own Film Website', 'Making Two Adverts', 'End-of-Term Project']
      .map((topic) => ({ topic, kind: /Assessment/.test(topic) ? 'test' : /Project/.test(topic) ? 'exam' : 'lesson' }));
    expect(stepsInWeeks('film', weeks).map((steps) => steps.map((step) => step.key).join('+'))).toEqual(['story', 'script', 'scenes', 'voices', '', 'clips', 'film+built', 'website', 'advert', 'show']);
  });
  it('spreads any other project over the lessons, however many there are', () => {
    for (const count of [1, 3, 6, 12]) {
      const placed = stepsInWeeks('project', Array.from({ length: count }, (_, i) => ({ topic: `Topic ${i}`, kind: 'lesson' })));
      expect(placed.flat().map((step) => step.key)).toEqual(TEAM_KINDS.project.steps.map(([key]) => key));
      expect(placed[count - 1].length).toBeGreaterThan(0);
    }
    expect(stepsInWeeks('project', [{ topic: 'Test', kind: 'test' }])).toEqual([[]]);
  });
  it('gives every member each role in turn', () => {
    const seen = new Set(Array.from({ length: 5 }, (_, i) => rolesFor('film', 3, new Date(Date.UTC(2027, 0, 11 + i * 7)))[0]));
    expect(seen.size).toBe(5);
    expect(rolesFor('film', 3, new Date('2027-01-11T08:00:00Z'))).toEqual(rolesFor('film', 3, new Date('2027-01-17T20:00:00Z')));
  });
  it('leaves no role empty in a small team', () => {
    for (const size of [2, 3, 4, 5, 7]) {
      const roles = rolesFor('film', size, new Date('2027-02-01'));
      expect(roles).toHaveLength(size);
      expect(new Set(roles.flatMap((role) => role.split(' and '))).size).toBe(5);
    }
  });
  it('never leaves a role with someone who is not coming', () => {
    const roles = teamRoles('film', [{}, { away: true }, {}, {}, {}], new Date('2027-02-01'));
    expect(roles[1]).toBe('Helper');
    expect(new Set(roles.filter((role) => role !== 'Helper').flatMap((role) => role.split(' and '))).size).toBe(5);
    expect(teamRoles('film', [{ away: true }, { away: true }], new Date('2027-02-01'))).not.toContain('Helper');
  });
  it('gives leaders fair turns', () => {
    expect([0, 1, 2, 3, 4, 5].map((pick) => turnFor(pick, 3))).toEqual([0, 1, 2, 2, 1, 0]);
  });
  it('knows what comes next and ignores what it does not know', () => {
    expect(nextStep(readProgress(null))).toBe('Choose the idea');
    expect(nextStep(readProgress({ kind: 'film', done: ['story', 'x'] }))).toBe('Write the script');
    expect(readProgress({ kind: 'film', done: ['story', 'x'] }).done).toEqual(['story']);
  });
  it('never shows a full name', () => {
    expect(shortName('Ada  Ngozi Obi')).toBe('Ada O.');
    expect(shortName('Ada')).toBe('Ada');
  });
});
