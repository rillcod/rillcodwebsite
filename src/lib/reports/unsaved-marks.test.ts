import { beforeEach, describe, expect, it } from 'vitest';
import { keepUnsavedMarks, restoreUnsavedMarks } from './unsaved-marks';
import type { MarkSplit } from './mark-split';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
});
const row = (over: object = {}) => ({ t1: '', t2: '', exam: '', classwork: '', practical: '', assignments: '', attendance: '', dirty: false, existingReport: null, ...over });

const scale: MarkSplit = { mode: 'one_test_exam', t1: 30, t2: 20, exam: 70 };

describe('unsaved marks', () => {
  beforeEach(() => store.clear());

  it('puts typed marks back after the page was closed', () => {
    keepUnsavedMarks('c', { a: row({ t1: '15', dirty: true }), b: row({ t1: '9' }) }, scale);
    const back = restoreUnsavedMarks('c', { a: row(), b: row() });
    expect(back.count).toBe(1);
    expect(back.scale).toEqual(scale);
    expect(back.rows.a).toMatchObject({ t1: '15', dirty: true });
    expect(back.rows.b.t1).toBe('');
  });
  it('never touches a published result, newer typing or another class', () => {
    keepUnsavedMarks('c', { a: row({ t1: '15', dirty: true }), b: row({ t1: '3', dirty: true }) }, scale);
    expect(restoreUnsavedMarks('c', { a: row({ existingReport: { is_published: true } }), b: row({ t1: '4', dirty: true }) }).count).toBe(0);
    expect(restoreUnsavedMarks('d', { a: row() }).count).toBe(0);
  });
  it('forgets them once saved, or after a week', () => {
    keepUnsavedMarks('c', { a: row({ t1: '15', dirty: true }) }, scale, 0);
    expect(restoreUnsavedMarks('c', { a: row() }, 8 * 86400000).count).toBe(0);
    keepUnsavedMarks('c', { a: row({ t1: '15' }) }, scale);
    expect(store.size).toBe(0);
  });
});
