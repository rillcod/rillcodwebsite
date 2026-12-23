import { describe, expect, it } from 'vitest';
import { classEvidence } from './class-evidence';

describe('class evidence', () => {
  const learner = (id: string, classId: string | null) => ({ id, classId, className: classId, schoolName: 'S' });
  const rows = classEvidence({
    learners: [learner('1', 'done'), learner('2', 'part'), learner('3', 'part'), learner('4', 'none'), learner('5', null)],
    published: new Set(['1', '2']),
    taught: [{ class_id: 'done', week_number: 1 }, { class_id: 'done', week_number: 1 }, { class_id: 'done', week_number: 2 }, { class_id: 'part', week_number: 1 }],
    registers: [{ id: 'a', class_id: 'done' }, { id: 'b', class_id: 'part' }],
  });

  it('puts the class with the most missing first and gives one next step', () => {
    expect(rows.map((row) => [row.classId, row.next?.text ?? null])).toEqual([
      ['none', 'Tick the weeks taught'], ['part', 'Publish 1 report'], ['done', null],
    ]);
  });

  it('opens each next step on the right class', () => {
    const [row] = classEvidence({ learners: [{ ...learner('1', 'c1'), schoolId: 's1' }], published: new Set(), taught: [], registers: [] });
    expect(row.next?.href).toBe('/dashboard/scheme-of-work?school=s1&class=c1');
  });

  it('counts two lessons in one week as one week taught', () => {
    expect(rows.find((row) => row.classId === 'done')).toMatchObject({ weeksTaught: 2, registers: 1, reports: 1 });
  });
});
