import { describe, expect, it } from 'vitest';
import { classWorkOf, emptyClassWork } from './class-work';

describe('class work still to fill', () => {
  it('counts nought as a mark and blank as empty', () => {
    expect(emptyClassWork({ classwork: 0, practical: '', homework: null })).toBe(2);
    expect(emptyClassWork({ classwork: '70', practical: 0, homework: '55' })).toBe(0);
  });
  it('leaves homework out when none was set', () => {
    expect(emptyClassWork({ classwork: 70, practical: 80, homework: '' }, false)).toBe(0);
    expect(emptyClassWork({ classwork: '', practical: 80, homework: '' }, false)).toBe(1);
  });
  it('reads homework from where a report keeps it', () => {
    expect(classWorkOf({ practical_score: 60, attendance_score: 50, engagement_metrics: { classwork_score: 40 } })).toEqual({ classwork: 40, practical: 60, homework: 50 });
  });
});
