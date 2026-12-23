/**
 * What each class can show for the term, and the one thing to do next.
 *
 * The School Performance Report is only as good as these three records. A class with
 * good teaching and no records looks, to a principal, the same as a class not taught.
 */
import { buildSchemeHref } from '@/lib/curriculum/href';

export interface ClassEvidence {
  classId: string;
  className: string;
  schoolId: string | null;
  schoolName: string;
  learners: number;
  weeksTaught: number;
  registers: number;
  reports: number;
  next: { text: string; href: string } | null;
}

type Counted = Omit<ClassEvidence, 'next'>;

export function nextStep(row: Counted): ClassEvidence['next'] {
  if (!row.weeksTaught) return { text: 'Tick the weeks taught', href: buildSchemeHref({ schoolId: row.schoolId, classId: row.classId }) };
  if (!row.registers) return { text: 'Take attendance', href: `/dashboard/attendance?class_id=${row.classId}` };
  const left = row.learners - row.reports;
  if (left > 0) return { text: `Publish ${left} ${left === 1 ? 'report' : 'reports'}`, href: `/dashboard/reports/builder?class_id=${row.classId}` };
  return null;
}

/** Counts each class from the learners confirmed for the term. Classes with the most missing come first. */
export function classEvidence(input: {
  learners: ReadonlyArray<{ id: string; classId: string | null; className: string | null; schoolId?: string | null; schoolName: string | null }>;
  published: ReadonlySet<string>;
  taught: ReadonlyArray<{ class_id: string | null; week_number: number | null }>;
  registers: ReadonlyArray<{ id: string; class_id: string | null }>;
}): ClassEvidence[] {
  const rows = new Map<string, Counted>();
  for (const learner of input.learners) {
    if (!learner.classId) continue;
    const row = rows.get(learner.classId) ?? {
      classId: learner.classId, className: learner.className || 'Class', schoolId: learner.schoolId ?? null, schoolName: learner.schoolName || '',
      learners: 0, weeksTaught: 0, registers: 0, reports: 0,
    };
    row.learners += 1;
    if (input.published.has(learner.id)) row.reports += 1;
    rows.set(learner.classId, row);
  }
  // A class that meets twice in a week has still taught one week.
  for (const key of new Set(input.taught.map((row) => `${row.class_id}|${row.week_number}`))) {
    const row = rows.get(key.split('|')[0]);
    if (row) row.weeksTaught += 1;
  }
  for (const register of input.registers) {
    const row = rows.get(register.class_id ?? '');
    if (row) row.registers += 1;
  }
  const missing = (row: Counted) => Number(!row.weeksTaught) + Number(!row.registers) + (row.learners - row.reports) / row.learners;
  return [...rows.values()]
    .sort((a, b) => missing(b) - missing(a) || b.learners - a.learners || a.className.localeCompare(b.className))
    .map((row) => ({ ...row, next: nextStep(row) }));
}
