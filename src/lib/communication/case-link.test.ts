import { describe, expect, it } from 'vitest';
import { isDashboardPathBlockedForRole } from '@/lib/dashboard/route-access';
import { requestLink, teacherMayAnswer } from './case-link';

describe('alerts about a request', () => {
  it('never sends anybody to a page they cannot open', () => {
    for (const role of ['admin', 'teacher', 'school', 'student', 'parent']) {
      expect(isDashboardPathBlockedForRole(requestLink(role, 'x').split('?')[0], role), role).toBe(false);
    }
  });

  it('asks a teacher only about learners and parents', () => {
    expect(['student', 'parent'].every(teacherMayAnswer)).toBe(true);
    expect(['school', 'teacher', 'admin', null].some(teacherMayAnswer)).toBe(false);
  });
});
