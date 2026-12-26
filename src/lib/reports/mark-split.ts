import { hostPapersFromMetrics, markFromEarned, type HostAssessmentKind, type HostPaperMarks } from '@/lib/academic/host-marks';

/**
 * How a class shares out its 100 marks: 20+20+60, 40+60, exam only.
 *
 * The class score sheet and the one-learner builder each kept their own idea of this and
 * went back to 20+20+60 every time, so a teacher using 40+60 chose it again for every
 * learner. Both read and write it here now.
 */
export type SplitMode = 'three_papers' | 'one_test_exam' | 'exam_only';
export type MarkSplit = { mode: SplitMode; t1: number; t2: number; exam: number };
export const DEFAULT_SPLIT: MarkSplit = { mode: 'three_papers', t1: 20, t2: 20, exam: 60 };

export const sameSplit = (a: MarkSplit, b: MarkSplit) =>
  a.mode === b.mode && a.exam === b.exam
  && (a.mode === 'exam_only' || a.t1 === b.t1) && (a.mode !== 'three_papers' || a.t2 === b.t2);

export function splitFromPreset(preset: { papers: readonly HostAssessmentKind[]; maxByKind: Partial<Record<HostAssessmentKind, number>> }): MarkSplit {
  return {
    mode: preset.papers.length === 3 ? 'three_papers' : preset.papers.length === 2 ? 'one_test_exam' : 'exam_only',
    t1: preset.maxByKind.first_test ?? 20,
    t2: preset.maxByKind.second_test ?? 20,
    exam: preset.maxByKind.examination ?? 60,
  };
}

/** The split a saved result was marked with, or null when it does not say. */
export function splitOfMetrics(metrics: unknown): MarkSplit | null {
  const papers = hostPapersFromMetrics((metrics ?? {}) as Record<string, unknown>);
  const t1 = papers.first_test?.max;
  const t2 = papers.second_test?.max;
  const exam = papers.examination?.max;
  if (t2) return { mode: 'three_papers', t1: t1 ?? t2, t2, exam: exam ?? 100 - (t1 ?? t2) - t2 };
  // A second test not marked yet leaves two papers that do not reach 100. That is still three papers.
  if (t1 && exam) return { mode: t1 + exam >= 100 ? 'one_test_exam' : 'three_papers', t1, t2: t1, exam };
  if (t1) return t1 > 20 ? { mode: 'one_test_exam', t1, t2: 20, exam: 100 - t1 } : { mode: 'three_papers', t1, t2: t1, exam: 100 - 2 * t1 };
  if (exam) return exam === 100 ? { mode: 'exam_only', t1: 20, t2: 20, exam } : null;
  return null;
}

/** The newest marked result speaks for the class. */
export function splitOfClass(reports: Array<{ engagement_metrics?: unknown; updated_at?: string | null }>): MarkSplit | null {
  for (const report of [...reports].sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))) {
    const split = splitOfMetrics(report.engagement_metrics);
    if (split) return split;
  }
  return null;
}

/** The same work written in another split. Two tests become one by adding them, never by cutting. */
export function convertPapers(papers: HostPaperMarks, to: MarkSplit): HostPaperMarks {
  const scale = (earned: number, max: number, newMax: number) => markFromEarned(Math.round((earned / max) * newMax), newMax);
  const { first_test: a, second_test: b, examination: e } = papers;
  const examination = e ? scale(e.earned, e.max, to.exam) : null;
  if (to.mode === 'exam_only') return { first_test: null, second_test: null, examination };
  if (to.mode === 'one_test_exam') {
    const earned = (a?.earned ?? 0) + (b?.earned ?? 0);
    const max = (a?.max ?? 0) + (b?.max ?? 0);
    return { first_test: max > 0 ? scale(earned, max, to.t1) : null, second_test: null, examination };
  }
  return { first_test: a ? scale(a.earned, a.max, to.t1) : null, second_test: b ? scale(b.earned, b.max, to.t2) : null, examination };
}

const keyFor = (kind: 'class' | 'school', id: string) => `mark-split:${kind}:${id}`;

export function rememberSplit(where: { classId?: string | null; schoolId?: string | null }, split: MarkSplit): void {
  try {
    if (where.classId) localStorage.setItem(keyFor('class', where.classId), JSON.stringify(split));
    if (where.schoolId) localStorage.setItem(keyFor('school', where.schoolId), JSON.stringify(split));
  } catch { /* storage off: the saved results still carry it */ }
}

/** This class's last choice, or else the school's: a school marks all its classes one way. */
export function recallSplit(where: { classId?: string | null; schoolId?: string | null }): MarkSplit | null {
  try {
    for (const key of [where.classId && keyFor('class', where.classId), where.schoolId && keyFor('school', where.schoolId)]) {
      const saved = key ? (JSON.parse(localStorage.getItem(key) || 'null') as MarkSplit | null) : null;
      if (saved && ['three_papers', 'one_test_exam', 'exam_only'].includes(saved.mode) && saved.t1 > 0 && saved.t2 > 0 && saved.exam > 0) return saved;
    }
  } catch { /* nothing remembered */ }
  return null;
}
