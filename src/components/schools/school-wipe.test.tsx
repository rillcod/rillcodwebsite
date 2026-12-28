import { describe, expect, it } from 'vitest';
import { whatGoes } from './SchoolWipeButton';

describe('what a wipe says it will delete', () => {
  it('names the big things and counts all the rest, so nothing is hidden', () => {
    expect(whatGoes({ schools: 1, students: 15, classes: 1, receipts: 1, notifications: 9, class_term_rosters: 30 })).toEqual({ known: ['15 learners', '1 class', '1 receipt'], others: 39 });
  });
  it('an empty school has nothing to list', () => {
    expect(whatGoes({ schools: 1 })).toEqual({ known: [], others: 0 });
  });
});
