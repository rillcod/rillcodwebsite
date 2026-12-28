import { describe, expect, it } from 'vitest';
import { roundFrom } from './round';

const now = Date.parse('2027-01-12T10:00:00Z');
const cards = (n: number, apart: number, known = 4) => Array.from({ length: n }, (_, i) => ({ card_id: `${i}`, confidence_level: known, last_reviewed_at: new Date(now - i * apart * 1000).toISOString() }));

describe('one round of practice cards', () => {
  it('counts what was saved, not what the phone says', () => {
    expect(roundFrom(cards(6, 5), 15, now)).toEqual({ studied: 6, known: 6, seconds: 25, earns: true });
    expect(roundFrom(cards(6, 5, 1), 15, now)).toMatchObject({ known: 0, earns: true });
  });
  it('gives nothing for tapping fast, for too few cards or for an old round', () => {
    expect(roundFrom(cards(6, 0.3), 15, now).earns).toBe(false);
    expect(roundFrom(cards(2, 9), 15, now).earns).toBe(false);
    expect(roundFrom(cards(2, 9), 2, now).earns).toBe(true);
    expect(roundFrom(cards(6, 5), 15, now + 7_200_000)).toMatchObject({ studied: 0, earns: false });
  });
});
