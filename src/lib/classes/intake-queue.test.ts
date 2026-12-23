import { describe, expect, it } from 'vitest';
import { mergeQueues } from './intake-queue';

describe('pass-around queue', () => {
  it('keeps unsent names, brings in names from other phones, and drops ones already saved elsewhere', () => {
    const merged = mergeQueues(
      [{ localId: 'new' }, { localId: 'both', synced: true }, { localId: 'saved-elsewhere', synced: true }],
      [{ localId: 'both' }, { localId: 'other-phone' }, { localId: 'removed-here' }],
      new Set(['removed-here']),
    );
    expect(merged.map((e) => e.localId)).toEqual(['new', 'both', 'other-phone']);
    expect(merged.map((e) => Boolean(e.synced))).toEqual([false, true, true]);
  });
});
