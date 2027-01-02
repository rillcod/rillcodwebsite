import { describe, expect, it } from 'vitest';
import { isJobSubject, jobSubject, readJobs } from './jobs';

describe('open jobs', () => {
  it('reads one job from each line the office typed', () => {
    expect(readJobs('Online Teacher: teaches at 4pm: Saturdays\r\n\n  Driver \n: no name')).toEqual([
      { title: 'Online Teacher', about: 'teaches at 4pm: Saturdays' },
      { title: 'Driver', about: '' },
    ]);
    expect(readJobs('  \n ')).toEqual([]);
  });
  it('knows an application from a family writing to us', () => {
    expect(isJobSubject(jobSubject('Online Teacher'))).toBe(true);
    expect(isJobSubject(jobSubject())).toBe(true);
    expect(isJobSubject('Careers & Recruitment')).toBe(true);
    expect(isJobSubject('Student Enrollment')).toBe(false);
  });
});
