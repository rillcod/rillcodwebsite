import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { bookLink, classLink, learnerKey, readBookLink, readClassLink, readLearnerKey, readTeamLink, teamLink } from './link';
import { findLearner } from './find-learner';

const plan = '3f2b8c1e-9a4d-4c6b-8e21-0123456789ab', child = '11111111-2222-4333-8444-555555555555';
describe('practice links', () => {
  beforeAll(() => { process.env.PRACTICE_LINK_SECRET = 'test'; });
  it('open only what they were made for', () => {
    const link = classLink(plan, 7);
    expect(readClassLink(link)).toEqual({ planId: plan, week: 7 });
    expect(readClassLink(`${link.slice(0, -1)}${link.endsWith('A') ? 'B' : 'A'}`.replace(/^./, 'Z'))).toBeNull();
    expect(readLearnerKey(learnerKey(child, plan))).toEqual({ studentId: child, classId: plan });
    expect(readClassLink(learnerKey(child, plan))).toBeNull();
    expect(readTeamLink(teamLink(plan))).toBe(plan);
    expect(readTeamLink(classLink(plan, 7))).toBeNull();
    expect(readBookLink(bookLink(plan))).toBe(plan);
    expect(readBookLink(teamLink(plan))).toBeNull();
  });
});

describe('finding the learner by name', () => {
  const list = [{ id: '1', full_name: 'Ada Obi' }, { id: '2', full_name: 'Ada Eze' }, { id: '3', full_name: 'Oghenetega Efe' }];
  it('accepts small spelling mistakes and either order', () => {
    expect(findLearner('Efe oghenetaga', list)).toMatchObject({ found: { id: '3' } });
    expect(findLearner('obi ada', list)).toMatchObject({ found: { id: '1' } });
  });
  it('asks for more when two children share a name, and never guesses', () => {
    expect(findLearner('Ada', list)).toEqual({ found: null, several: true });
    expect(findLearner('Musa', list)).toEqual({ found: null, several: false });
    expect(findLearner('a', list)).toEqual({ found: null, several: false });
  });
});
