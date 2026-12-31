import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the Grades page of a learner', () => {
  it('never asks for the staff class list, whose refusal used to empty the page', () => {
    const page = readFileSync('src/app/dashboard/grades/page.tsx', 'utf8');
    expect(page).toMatch(/!isStaff \? \{ data: \[\] \} : fetch\([^\n]*\/api\/classes/);
    expect(page.match(/fetch\([^\n]*\/api\/classes/g)).toHaveLength(1);
  });
});
