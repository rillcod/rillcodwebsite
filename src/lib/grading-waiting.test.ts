import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pilesOf } from './grading-review-queue';
import { isTheirsToMark } from './grading-waiting';

const me = { id: 't', classIds: new Set(['c1']), schoolIds: new Set(['s1']) };
const read = (path: string) => readFileSync(`src/${path}`, 'utf8');

describe('work waiting to be marked', () => {
  it('gives a teacher their own classes, even when the office set the exam', () => {
    expect(isTheirsToMark({ created_by: 'office', class_id: 'c1', school_id: 's1' }, me)).toBe(true);
    expect(isTheirsToMark({ created_by: 't', class_id: 'c9' }, me)).toBe(true);
    expect(isTheirsToMark({ created_by: 'office', class_id: null, school_id: 's1' }, me)).toBe(true);
  });
  it('never shows another teacher’s class, even in the same school', () => {
    expect(isTheirsToMark({ created_by: 'office', class_id: 'c9', school_id: 's1' }, me)).toBe(false);
    expect(isTheirsToMark({ class_id: null, school_id: 's1', metadata: { target_class_id: 'c9' } }, me)).toBe(false);
    expect(isTheirsToMark(null, me)).toBe(false);
  });
  it('puts the papers of one exam in one line and opens the oldest first', () => {
    const paper = (key: string, at: string) => ({ key, kind: 'Exam', title: key, where: 'JSS 1', at, href: `/${at}` });
    expect(pilesOf([paper('new', '2026-12-01'), paper('old', '2026-11-25'), paper('old', '2026-11-19')]).map((pile) => [pile.title, pile.count, pile.href]))
      .toEqual([['old', 2, '/2026-11-19'], ['new', 1, '/2026-12-01']]);
  });
  it('has one marking page, and it does not hide last term’s work', () => {
    const desk = read('components/grading/MarkingDesk.tsx');
    expect(desk).toContain('/api/grading/submissions?status=actionable&all_sessions=1');
    expect(desk).toContain('/api/grading/cbt-sessions?all_sessions=1');
    expect(read('app/dashboard/grades/page.tsx')).toContain('<MarkingDesk');
    expect(read('app/dashboard/grading/page.tsx')).toContain('redirect(');
    expect(read('components/reports/LearnerReportFlowStrip.tsx')).not.toContain('/dashboard/grading');
  });
});
