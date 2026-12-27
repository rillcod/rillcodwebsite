import { expect, it } from 'vitest';
import { whoNeedsACard } from './missing-cards';
import { cardStatusNow } from './status';

it('reads old issued cards as ready, and a past end date as expired', () => {
  const now = Date.parse('2026-12-27');
  expect(cardStatusNow({ status: 'issued' }, now)).toBe('active');
  expect(cardStatusNow({ status: 'active', expires_at: '2026-12-01' }, now)).toBe('expired');
  expect(cardStatusNow({ status: 'revoked', expires_at: '2026-12-01' }, now)).toBe('revoked');
});

it('makes a card only for people who never had one', () => {
  const people = [{ id: 'l', role: 'student' }, { id: 'had', role: 'student' }, { id: 't', role: 'teacher' }, { id: 'p', role: 'parent' }, { id: 'alone', role: 'parent' }, { id: 'a', role: 'admin' }];
  expect(whoNeedsACard(people, new Set(['had']), new Set(['p'])).map((p) => p.id)).toEqual(['l', 't', 'p']);
});
