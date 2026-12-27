import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/credentials/deliver-portal-credentials', () => ({ deliverPortalCredentials: vi.fn() }));
vi.mock('@/lib/auth/list-all-users', () => ({ listAllAuthUsers: vi.fn() }));
import { contactsBySchool, dueForInvite, parentStep, type ParentSetupRow } from './parent-setup';

const NOW = Date.parse('2026-12-27T08:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const at = (over = {}) => parentStep({ opened: false, children: 1, invites: 0, told: false, email: 'a@x.test', lastFailed: false, lastMailAt: null, ...over }, NOW);

describe('where a parent stands', () => {
  it('names one step, the most important first', () => {
    expect(at({ opened: true, children: 0 })).toBe('using');
    expect(at({ children: 0 })).toBe('no_child');
    expect(at({ email: '' })).toBe('call');
    expect(at({ lastFailed: true, told: true })).toBe('not_delivered');
    expect(at()).toBe('not_told');
    expect(at({ told: true, invites: 1, lastMailAt: ago(1) })).toBe('waiting');
    expect(at({ told: true, invites: 3, lastMailAt: ago(8) })).toBe('call');
  });
});

describe('who may be invited', () => {
  const row = (id: string, over: Partial<ParentSetupRow> = {}): ParentSetupRow => ({
    id, name: id, email: `${id}@x.test`, phone: '', schoolIds: [], school: '', children: ['c'], formAt: null, opened: false,
    invites: 0, lastMailAt: null, lastMail: null, step: 'not_told', ...over,
  });
  it('spaces the emails out, stops at three, and leaves out anyone using their page', () => {
    const rows = [
      row('second-too-soon', { step: 'waiting', invites: 1, lastMailAt: ago(4) }),
      row('second-due', { step: 'waiting', invites: 1, lastMailAt: ago(5) }),
      row('third-done', { step: 'waiting', invites: 3, lastMailAt: ago(40) }),
      row('using', { step: 'using' }),
      row('had-another-email-today', { lastMailAt: ago(1) }),
      row('new'),
    ];
    expect(dueForInvite(rows, NOW).map((r) => r.id)).toEqual(['new', 'second-due']);
  });
  it('never takes more than the limit in one morning', () => {
    expect(dueForInvite(Array.from({ length: 40 }, (_, i) => row(`p${i}`)), NOW)).toHaveLength(15);
  });
});

it('counts each learner once, whoever the contact came from', () => {
  const l = (id: string, over = {}) => ({ id, school_id: 's', school_name: 'Regila', rowId: `r${id}`, phone: null, email: null, ...over });
  expect(contactsBySchool([l('1'), l('2', { phone: '08031234567' }), l('3', { email: 'x@x.test' }), l('4')], new Map([['r1', 'p1'], ['r2', 'p2']]), new Set(['p1'])))
    .toEqual([{ id: 's', school: 'Regila', learners: 4, reachable: 3, joined: 2, opened: 1 }]);
});
