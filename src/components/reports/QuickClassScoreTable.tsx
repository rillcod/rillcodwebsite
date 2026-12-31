'use client';

import { useEffect, useMemo, useRef, useState, useImperativeHandle, type Ref } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { getWAECGrade, type ScoreWeights } from '@/lib/grading';
import {
  emptyHostPaperMarks,
  formatHostMark,
  formatHostTotalWithPercent,
  HOST_PAPER_SCALE_PRESETS,
  hostAssessmentKindFromExam,
  hostAssessmentMetricFields,
  hostPaperLabel,
  hostPapersFromMetrics,
  hostSchoolTotal,
  inferRecordedHostPapers,
  markFromEarned,
  type HostPaperMarks,
} from '@/lib/academic/host-marks';
import { deriveProgressReportResult, isUnsetScore, parseOptionalScore } from '@/lib/reports/score';
import { isStaleAcademicSession } from '@/lib/reports/academic-period';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { buildSmartStudentRemarks, remarkBand, wordsMark } from '@/lib/reports/smart-remarks';
import { convertPapers, DEFAULT_SPLIT, recallSplit, rememberSplit, sameSplit, splitFromPreset, splitOfClass, type MarkSplit } from '@/lib/reports/mark-split';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';
import { keepUnsavedMarks, restoreUnsavedMarks } from '@/lib/reports/unsaved-marks';
import { habitWordsFromScores } from '@/lib/reports/learning-habits';
import { classWorkOf, emptyClassWork, QUICK_MARKS } from '@/lib/reports/class-work';
import { GREEN, LINK, QUIET, SOFT, StateTag } from '@/components/reports/builder/ResultScreens';
import type { ParsedMarkSheetEntry } from '@/lib/reports/office-printables';
import { TermReadinessStrip } from '@/components/reports/TermReadinessStrip';

export interface QuickClassStudent {
  id: string;
  full_name: string | null;
  email?: string | null;
  grade?: string | null;
  grade_level?: string | null;
  section_class?: string | null;
  school_id?: string | null;
  school_name?: string | null;
  gender?: string | null;
}

interface RowDraft {
  t1: string;
  t2: string;
  exam: string;
  classwork: string;
  practical: string;
  assignments: string;
  attendance: string;
  dirty: boolean;
  existingReport: any | null;
  importedRemark?: string;
}

type BatchFilter = 'all' | 'missing' | 'unsaved' | 'saved';
type ScoreColKey = 't1' | 't2' | 'exam' | 'classwork' | 'practical' | 'assignments' | 'attendance';

const workIn = (row: RowDraft | undefined) => ({ classwork: row?.classwork ?? '', practical: row?.practical ?? '', homework: row?.assignments ?? '' });

interface QuickClassScoreTableProps {
  students: QuickClassStudent[];
  scoreAuthority: 'host_school' | 'rillcod';
  weights?: ScoreWeights;
  sessionConfig: {
    school_id: string;
    school_name: string;
    class_id: string;
    section_class: string;
    course_id: string;
    course_name: string;
    report_term: string;
    report_period: string;
    term_id: string;
    report_date: string;
    instructor_name: string;
    school_section: string;
    course_duration: string;
    current_module: string;
    next_module: string;
    learning_milestones: string[];
    show_payment_notice: boolean;
  };
  importedEntries?: ParsedMarkSheetEntry[] | null;
  onClearImported?: () => void;
  onOpenStudent: (student: QuickClassStudent) => void;
  /** Lets the page save typed marks before it shows the learners another way. */
  saveRef?: Ref<{ save: () => Promise<boolean> }>;
  /** `emptyWork` says how many class work boxes each saved learner still has empty. */
  onBatchSaved: (result: { publishedIds: string[]; draftedIds: string[]; message: string; emptyWork: Record<string, number> }) => void;
}

export function QuickClassScoreTable({
  students,
  scoreAuthority,
  weights,
  sessionConfig,
  importedEntries,
  onClearImported,
  onOpenStudent,
  saveRef,
  onBatchSaved,
}: QuickClassScoreTableProps) {
  const [paperMode, setPaperMode] = useState<'three_papers' | 'one_test_exam' | 'exam_only'>('three_papers');
  const [t1Max, setT1Max] = useState(20);
  const [t2Max, setT2Max] = useState(20);
  const [exMax, setExMax] = useState(60);
  const [rowsById, setRowsById] = useState<Record<string, RowDraft>>({});
  const [pulledEvidenceById, setPulledEvidenceById] = useState<Record<string, {
    first_test: { earned: number; max: number; percent: number; source: 'cbt' | 'exam'; title: string } | null;
    second_test: { earned: number; max: number; percent: number; source: 'cbt' | 'exam'; title: string } | null;
    examination: { earned: number; max: number; percent: number; source: 'cbt' | 'exam'; title: string } | null;
    assignments: number | null;
    attendance: number | null;
    projects: number | null;
    projectsFrom?: string | null;
    attendanceCount?: number;
    attendanceAttended?: number;
    cbtCount: number;
    examCount: number;
    sourcesSummary: string;
  }>>({});
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [autoFilling, setAutoFilling] = useState(false);
  const [waitingExams, setWaitingExams] = useState<Array<{ examId: string; title: string; count: number }>>([]);
  const filledFor = useRef('');
  const [batchBusy, setBatchBusy] = useState<'save' | 'publish' | null>(null);
  const [progressText, setProgressText] = useState('');
  const [tableError, setTableError] = useState('');
  const [rowFilter, setRowFilter] = useState<BatchFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showActivities, setShowActivities] = useState(false);
  /** Publishing was stopped for these. The list stays the same while they are filled, so no row jumps away. */
  const [toFill, setToFill] = useState<ReadonlySet<string> | null>(null);
  /** Whether homework was set this term, from the records. Null until known. */
  const [homeworkSet, setHomeworkSet] = useState<boolean | null>(null);
  /** The teacher's own choice, which wins over the records: homework may be in exercise books. */
  const [homeworkChoice, setHomeworkChoice] = useState<boolean | null>(null);
  const askHomework = homeworkChoice ?? homeworkSet ?? false;
  const [showCustomMax, setShowCustomMax] = useState(false);

  const studentIdsKey = useMemo(() => students.map((s) => s.id).join(','), [students]);
  const lastScoreContextRef = useRef<string>('');
  const keepKey = [sessionConfig.class_id || studentIdsKey, sessionConfig.report_term, sessionConfig.report_period, sessionConfig.course_id].join('|');
  useEffect(() => {
    setHomeworkSet(null);
    let kept: string | null = null;
    try { kept = localStorage.getItem(`ask-homework|${keepKey}`); } catch { /* private window */ }
    setHomeworkChoice(kept === null ? null : kept === 'yes');
  }, [keepKey]);
  const chooseHomework = (ask: boolean) => {
    setHomeworkChoice(ask);
    try { localStorage.setItem(`ask-homework|${keepKey}`, ask ? 'yes' : 'no'); } catch { /* private window */ }
  };
  const splitRef = useRef<MarkSplit>(DEFAULT_SPLIT);
  splitRef.current = { mode: paperMode, t1: t1Max, t2: t2Max, exam: exMax };
  /** Learners whose marks were typed earlier, never saved, and put back just now. */
  const [putBack, setPutBack] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const contextKey = `${studentIdsKey}|${sessionConfig.report_term}|${sessionConfig.report_period}|${sessionConfig.course_id}`;
    const isSameContext = lastScoreContextRef.current === contextKey;
    const loadExisting = async () => {
      if (students.length === 0) {
        setRowsById({});
        setLoadingExisting(false);
        return;
      }
      // Only show loading placeholder when switching to a brand-new class/course/term;
      // same-context background syncs keep the score sheet live and interactive.
      if (!isSameContext) setLoadingExisting(true);
      try {
        const db = createClient();
        let q = db
          .from('student_progress_reports')
          .select('*')
          .in(
            'student_id',
            students.map((s) => s.id),
          )
          .order('is_published', { ascending: false })
          .order('updated_at', { ascending: false });
        if (sessionConfig.report_term) q = q.eq('report_term', sessionConfig.report_term);
        if (sessionConfig.report_period) q = q.eq('report_period', sessionConfig.report_period);
        // A result saved without a course still belongs to this class: hiding it made teachers enter it twice.
        if (sessionConfig.course_id) q = q.or(`course_id.eq.${sessionConfig.course_id},course_id.is.null`);
        const { data, error } = await q;
        if (cancelled) return;
        if (error) {
          setTableError('Saved marks could not be loaded, so nothing is shown. Check your network and open this page again before typing.');
          return;
        }
        setTableError('');

        const latestByStudent: Record<string, any> = {};
        const thisCourseFirst = [...(data ?? [])].sort((a, b) => Number(b.course_id === sessionConfig.course_id) - Number(a.course_id === sessionConfig.course_id));
        for (const r of thisCourseFirst) {
          if (r.student_id && !latestByStudent[r.student_id]) {
            latestByStudent[r.student_id] = r;
          }
        }

        // Older reports hold one figure for all tests, not two separate papers. When the
        // whole class is like that, open it as Tests out of 40 and Exam out of 60, so the
        // combined figure is never shown as if it were the First Test alone.
        const classReports = students.map((stu) => latestByStudent[stu.id]).filter(Boolean);
        const olderStyleClass = scoreAuthority !== 'host_school'
          && classReports.some((r) => !isUnsetScore(r.engagement_metrics?.assessment_score))
          && classReports.every((r) => Object.values(hostPapersFromMetrics(r.engagement_metrics ?? {})).every((mark) => !mark));
        const where = { classId: sessionConfig.class_id, schoolId: sessionConfig.school_id };
        const classSplit: MarkSplit = olderStyleClass
          ? { mode: 'one_test_exam', t1: 40, t2: 20, exam: 60 }
          : splitOfClass(classReports) ?? recallSplit(where) ?? DEFAULT_SPLIT;
        const rowsIn = (split: MarkSplit) => {
        const nextRows: Record<string, RowDraft> = {};

        for (const stu of students) {
          const existing = latestByStudent[stu.id] ?? null;
          const em = existing?.engagement_metrics ?? {};
          const storedPapers = existing ? hostPapersFromMetrics(em) : emptyHostPaperMarks();
          const papers = convertPapers(storedPapers, split);
          let t1 = papers.first_test ? String(papers.first_test.earned) : '';
          const t2 = papers.second_test ? String(papers.second_test.earned) : '';
          let exam = papers.examination ? String(papers.examination.earned) : '';

          if (!t1 && !t2 && !exam && existing && scoreAuthority !== 'host_school') {
            if (!isUnsetScore(em.assessment_score)) {
              t1 = String(Math.round((Number(em.assessment_score) * split.t1) / 100));
            }
            if (!isUnsetScore(existing.theory_score)) {
              exam = String(Math.round((Number(existing.theory_score) * split.exam) / 100));
            }
          }

          nextRows[stu.id] = {
            t1,
            t2,
            exam,
            classwork: !isUnsetScore(em.classwork_score) ? String(Math.round(Number(em.classwork_score))) : '',
            practical: !isUnsetScore(existing?.practical_score) ? String(Math.round(Number(existing.practical_score))) : '',
            // DB column mapping (see score.ts): attendance_score = Assignments, participation_score = Attendance
            assignments: !isUnsetScore(existing?.attendance_score) ? String(Math.round(Number(existing.attendance_score))) : '',
            attendance: !isUnsetScore(existing?.participation_score) ? String(Math.round(Number(existing.participation_score))) : '',
            dirty: false,
            existingReport: existing,
          };
        }

          return nextRows;
        };

        // A quiet refresh keeps the split on the screen, so typed marks never change meaning.
        const base = isSameContext ? splitRef.current : classSplit;
        let nextRows = rowsIn(base);
        let kept: { rows: Record<string, RowDraft>; count: number; scale?: MarkSplit } = isSameContext ? { rows: nextRows, count: 0 } : restoreUnsavedMarks(keepKey, nextRows);
        if (kept.scale && !sameSplit(kept.scale, base)) {
          nextRows = rowsIn(kept.scale);
          kept = restoreUnsavedMarks(keepKey, nextRows);
        }
        const split = kept.scale ?? base;
        setPaperMode(split.mode);
        setT1Max(split.t1);
        setT2Max(split.t2);
        setExMax(split.exam);
        setPutBack(kept.count);
        lastScoreContextRef.current = contextKey;
        setRowsById((prev) => {
          if (!isSameContext) return kept.rows;
          // Preserve any unsaved dirty edits during a silent background refresh
          const merged: Record<string, RowDraft> = { ...nextRows };
          for (const [sid, cur] of Object.entries(prev)) {
            if (cur?.dirty && merged[sid]) merged[sid] = cur;
          }
          return merged;
        });
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    };
    void loadExisting();
    return () => {
      cancelled = true;
    };
  }, [studentIdsKey, sessionConfig.report_term, sessionConfig.report_period, sessionConfig.course_id, scoreAuthority]);

  /** Everything already typed is rewritten in the new split, then saved with the class as usual. */
  const chooseSplit = (to: MarkSplit) => {
    const from = splitRef.current;
    if (sameSplit(from, to)) return;
    const mark = (value: string, max: number) => (value.trim() === '' ? null : markFromEarned(Number(value), max));
    setRowsById((prev) => Object.fromEntries(Object.entries(prev).map(([id, row]) => {
      const next = convertPapers({
        first_test: from.mode === 'exam_only' ? null : mark(row.t1, from.t1),
        second_test: from.mode === 'three_papers' ? mark(row.t2, from.t2) : null,
        examination: mark(row.exam, from.exam),
      }, to);
      const text = { t1: next.first_test ? String(next.first_test.earned) : '', t2: next.second_test ? String(next.second_test.earned) : '', exam: next.examination ? String(next.examination.earned) : '' };
      const hasMarks = Boolean(text.t1 || text.t2 || text.exam);
      return [id, { ...row, ...text, dirty: row.dirty || (hasMarks && !row.existingReport?.is_published) }];
    })));
    setPaperMode(to.mode);
    setT1Max(to.t1);
    setT2Max(to.t2);
    setExMax(to.exam);
    rememberSplit({ classId: sessionConfig.class_id, schoolId: sessionConfig.school_id }, to);
  };

  // Phones close a page without asking when another app needs the room.
  useEffect(() => {
    if (loadingExisting || Object.keys(rowsById).length === 0) return;
    keepUnsavedMarks(keepKey, rowsById, { mode: paperMode, t1: t1Max, t2: t2Max, exam: exMax });
  }, [keepKey, loadingExisting, rowsById, paperMode, t1Max, t2Max, exMax]);

  // Apply multi-student imported score entries whenever a file is uploaded
  useEffect(() => {
    if (!importedEntries || importedEntries.length === 0 || loadingExisting) return;
    setRowsById((prev) => {
      const next = { ...prev };
      for (const item of importedEntries) {
        const cur = next[item.studentId];
        if (!cur || cur.existingReport?.is_published) continue;
        const nextT1 =
          item.first_test_earned != null
            ? String(item.first_test_earned)
            : item.assessment_score != null
              ? String(Math.round((item.assessment_score * t1Max) / 100))
              : cur.t1;
        const nextT2 = item.second_test_earned != null ? String(item.second_test_earned) : cur.t2;
        const nextEx =
          item.examination_earned != null
            ? String(item.examination_earned)
            : item.theory_score != null
              ? String(Math.round((item.theory_score * exMax) / 100))
              : cur.exam;
        next[item.studentId] = {
          ...cur,
          t1: nextT1,
          t2: nextT2,
          exam: nextEx,
          importedRemark: item.key_strengths || cur.importedRemark,
          dirty: true,
        };
      }
      return next;
    });
    onClearImported?.();
  }, [importedEntries, loadingExisting, t1Max, exMax, onClearImported]);

  const activeCoreCols = useMemo<Array<'t1' | 't2' | 'exam'>>(
    () =>
      paperMode === 'exam_only'
        ? ['exam']
        : paperMode === 'one_test_exam'
          ? ['t1', 'exam']
          : ['t1', 't2', 'exam'],
    [paperMode],
  );

  const computeRowPreview = (draft: RowDraft | undefined) => {
    if (!draft) return { papers: emptyHostPaperMarks(), recorded: [], overall: null as number | null, grade: null as string | null, displayTotal: '—', testPct: null as number | null, examPct: null as number | null };
    const papers: HostPaperMarks = {
      first_test: paperMode !== 'exam_only' && draft.t1.trim() !== '' ? markFromEarned(Number(draft.t1), t1Max) : null,
      second_test: paperMode === 'three_papers' && draft.t2.trim() !== '' ? markFromEarned(Number(draft.t2), t2Max) : null,
      examination: draft.exam.trim() !== '' ? markFromEarned(Number(draft.exam), exMax) : null,
    };
    const recorded = inferRecordedHostPapers(papers);
    if (recorded.length === 0) {
      return { papers, recorded, overall: null, grade: null, displayTotal: '—', testPct: null, examPct: null };
    }

    const total = hostSchoolTotal(papers, recorded);
    const pct = total?.percent ?? null;
    const tEarned = (papers.first_test?.earned ?? 0) + (papers.second_test?.earned ?? 0);
    const tMax = (papers.first_test ? papers.first_test.max : 0) + (papers.second_test ? papers.second_test.max : 0);
    const testPct = tMax > 0 ? Math.round((tEarned / tMax) * 100) : null;
    const examPct = papers.examination ? papers.examination.percent : null;
    return {
      papers,
      recorded,
      overall: pct,
      grade: pct != null ? getWAECGrade(pct).code : null,
      displayTotal: total ? formatHostTotalWithPercent(total) : '—',
      testPct: scoreAuthority === 'host_school' ? null : testPct,
      examPct: scoreAuthority === 'host_school' ? null : examPct,
    };
  };

  const actionableStudents = useMemo(() => {
    return students.filter((s) => {
      const row = rowsById[s.id];
      if (!row || row.existingReport?.is_published) return false;
      if (s.id.startsWith('manual-') || s.id.startsWith('students-')) return false;
      const prev = computeRowPreview(row);
      return prev.overall !== null && (row.dirty || !row.existingReport?.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, rowsById, t1Max, t2Max, exMax, scoreAuthority]);

  const publishableStudents = useMemo(() => {
    return students.filter((s) => {
      const row = rowsById[s.id];
      if (!row || row.existingReport?.is_published) return false;
      if (s.id.startsWith('manual-') || s.id.startsWith('students-')) return false;
      const prev = computeRowPreview(row);
      return prev.overall !== null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, rowsById, t1Max, t2Max, exMax, scoreAuthority]);

  const focusCellInput = (currentRowIdx: number, colName: ScoreColKey, deltaRow: number, deltaCol = 0) => {
    const activeCols: ScoreColKey[] = showActivities
      ? [...activeCoreCols, 'classwork', 'practical', 'assignments', 'attendance']
      : [...activeCoreCols];
    const colIdx = activeCols.indexOf(colName);
    const targetCol = activeCols[colIdx + deltaCol] ?? colName;
    if (deltaCol !== 0) {
      const el = document.querySelector<HTMLInputElement>(
        `input[data-qrow="${currentRowIdx}"][data-qcol="${targetCol}"]:not(:disabled)`,
      );
      if (el) {
        el.focus();
        el.select();
      }
      return;
    }
    const step = deltaRow >= 0 ? 1 : -1;
    for (let next = currentRowIdx + step; next >= 0 && next < students.length; next += step) {
      const el = document.querySelector<HTMLInputElement>(
        `input[data-qrow="${next}"][data-qcol="${targetCol}"]:not(:disabled)`,
      );
      if (el) {
        el.focus();
        el.select();
        return;
      }
    }
  };

  const needWork = publishableStudents.filter((s) => emptyClassWork(workIn(rowsById[s.id]), askHomework) > 0);
  const readyToPublish = publishableStudents.filter((s) => !needWork.includes(s));
  const showEmpty = () => { setShowActivities(true); setRowFilter('all'); setSearchQuery(''); setToFill(new Set(needWork.map((s) => s.id))); };
  /** The teacher's judgement for everyone listed, only where a box is empty. */
  const fillEmpty = (pct: number) => setRowsById((prev) => {
    const next = { ...prev };
    for (const { id } of needWork) {
      const row = next[id];
      next[id] = { ...row, classwork: row.classwork.trim() || String(pct), practical: row.practical.trim() || String(pct), assignments: row.assignments.trim() || (askHomework ? String(pct) : ''), dirty: true };
    }
    return next;
  });

  /** True when everything asked for was saved. */
  const runBatchSave = async (publish: boolean, only?: QuickClassStudent[]): Promise<boolean> => {
    const targets = only ?? (publish ? publishableStudents : actionableStudents);
    if (batchBusy) return false;
    if (targets.length === 0) return true;
    // Saving takes the marks as they are. Publishing from this sheet waits for the class work too.
    if (publish && !only && needWork.length > 0) {
      showEmpty();
      return false;
    }
    if (!sessionConfig.course_id || !sessionConfig.course_name.trim()) {
      setTableError('Choose the course of this class first.');
      return false;
    }
    if (!sessionConfig.instructor_name.trim()) {
      setTableError('Add the teacher name first, under Topics, payment notice and teacher.');
      return false;
    }

    if (publish) {
      // Half the marks can still work out as an A, and parents are told as soon as it is published.
      const partly = targets.filter((s) => activeCoreCols.some((col) => !rowsById[s.id]?.[col]?.trim()));
      if (partly.length > 0) {
        const names = partly.slice(0, 5).map((s) => s.full_name || 'Unnamed').join(', ');
        const more = partly.length > 5 ? ` and ${partly.length - 5} more` : '';
        if (!window.confirm(`A test or exam mark is empty for ${names}${more}.\n\nPublish anyway? Parents will see the result without it.`)) return false;
      }
    }

    setBatchBusy(publish ? 'publish' : 'save');
    setPutBack(0);
    setTableError('');
    const publishedIds: string[] = [];
    const draftedIds: string[] = [];
    let failCount = 0;
    let firstError = '';

    let done = 0;
    const word = publish ? 'Publishing' : 'Saving';
    setProgressText(`${word} ${targets.length}…`);
    const saveOne = async (stu: QuickClassStudent) => {
      const draft = rowsById[stu.id];
      const preview = computeRowPreview(draft);
      if (!draft || preview.overall === null || !preview.grade) return;


      const existing = draft.existingReport;
      const existingEm = existing?.engagement_metrics ?? {};
      const testPapers = [preview.papers.first_test, preview.papers.second_test].flatMap((paper) => paper ?? []);
      const testMax = testPapers.reduce((sum, paper) => sum + paper.max, 0);
      const typedOr = (typed: string, saved: unknown) => typed.trim() !== '' ? Number(typed) : parseOptionalScore(saved as any);
      const smartRemarks = buildSmartStudentRemarks({
        studentName: stu.full_name,
        gender: stu.gender || existing?.gender,
        courseName: sessionConfig.course_name,
        currentModule: existing?.current_module || sessionConfig.current_module,
        nextModule: existing?.next_module || sessionConfig.next_module,
        overallScore: preview.overall,
        tests: testMax > 0 ? Math.round((testPapers.reduce((sum, paper) => sum + paper.earned, 0) / testMax) * 100) : null,
        exam: preview.papers.examination?.percent ?? null,
        classwork: typedOr(draft.classwork, existingEm?.classwork_score),
        practical: typedOr(draft.practical, existing?.practical_score),
        homework: typedOr(draft.assignments, existing?.attendance_score),
        attendance: typedOr(draft.attendance, existing?.participation_score),
        // Neighbours in the list do not get the same sentence.
        variant: Math.max(0, students.findIndex((s) => s.id === stu.id)),
      });

      // Keep the words already on the report while the result stays at the same level.
      // They are only replaced when the result moves to another level, so a weak
      // comment never stays on a strong card and a teacher's words survive small edits.
      const prevOverall = existing?.overall_score != null ? Math.round(Number(existing.overall_score)) : null;
      const levelChanged = prevOverall === null || remarkBand(prevOverall) !== remarkBand(preview.overall)
        // The class work came in after the words were written, so they are written again with it.
        || (existing && emptyClassWork(classWorkOf(existing)) === 3 && emptyClassWork(workIn(draft)) < 3 && Boolean(existingEm.ready_words) && existingEm.ready_words === wordsMark(existing.key_strengths, existing.areas_for_growth));
      const resolvedStrengths =
        String(draft.importedRemark || '').trim() ||
        (!levelChanged ? String(existing?.key_strengths || '').trim() : '') ||
        smartRemarks.keyStrengths;
      const resolvedGrowth =
        (!levelChanged ? String(existing?.areas_for_growth || '').trim() : '') ||
        smartRemarks.areasForGrowth;
      const sectionClass = stu.section_class || sessionConfig.section_class || existing?.section_class || null;

      // Each habit speaks only from its own mark. With no mark, the card says nothing about it.
      const cwVal = draft.classwork.trim() !== '' ? Number(draft.classwork) : parseOptionalScore(existingEm?.classwork_score);
      const prVal = draft.practical.trim() !== '' ? Number(draft.practical) : parseOptionalScore(existing?.practical_score);
      const hwVal = draft.assignments.trim() !== '' ? Number(draft.assignments) : parseOptionalScore(existing?.attendance_score);
      const habitWords = habitWordsFromScores({
        classwork: cwVal,
        practical: prVal,
        homework: hwVal,
      });
      const resolvedParticipationGrade = (!levelChanged ? existing?.participation_grade : null) || habitWords.participation_grade || null;
      const resolvedProjectsGrade = (!levelChanged ? existing?.projects_grade : null) || habitWords.projects_grade || null;
      const resolvedHomeworkGrade = (!levelChanged ? existing?.homework_grade : null) || habitWords.homework_grade || null;

      const payload = {
        student_id: stu.id,
        school_id: sessionConfig.school_id || stu.school_id || existing?.school_id || null,
        course_id: sessionConfig.course_id,
        student_name: stu.full_name || existing?.student_name || 'Student',
        gender: stu.gender || existing?.gender || null,
        school_name: sessionConfig.school_name || stu.school_name || existing?.school_name || null,
        section_class: sectionClass,
        student_grade:
          resolveReportClassIdentity({
            studentGrade: stu.grade || stu.grade_level || existing?.student_grade,
            sectionClass,
          }).classLabel || null,
        course_name: sessionConfig.course_name,
        report_date: sessionConfig.report_date || new Date().toISOString().split('T')[0],
        report_term: sessionConfig.report_term,
        report_period: sessionConfig.report_period || null,
        term_id: sessionConfig.term_id || null,
        instructor_name: sessionConfig.instructor_name,
        current_module: existing?.current_module || sessionConfig.current_module || null,
        next_module: existing?.next_module || sessionConfig.next_module || null,
        learning_milestones: existing?.learning_milestones ?? sessionConfig.learning_milestones ?? [],
        course_duration: sessionConfig.course_duration || null,
        theory_score: scoreAuthority === 'host_school' ? null : preview.examPct,
        practical_score: draft.practical.trim() !== '' ? Number(draft.practical) : parseOptionalScore(existing?.practical_score),
        // DB column mapping (see score.ts): attendance_score = Assignments, participation_score = Attendance
        attendance_score: draft.assignments.trim() !== '' ? Number(draft.assignments) : parseOptionalScore(existing?.attendance_score),
        participation_score: draft.attendance.trim() !== '' ? Number(draft.attendance) : parseOptionalScore(existing?.participation_score),
        participation_grade: resolvedParticipationGrade,
        projects_grade: resolvedProjectsGrade,
        homework_grade: resolvedHomeworkGrade,
        overall_grade: preview.grade,
        overall_score: preview.overall,
        key_strengths: resolvedStrengths,
        areas_for_growth: resolvedGrowth,
        has_certificate: preview.overall >= 45,
        certificate_text:
          preview.overall >= 45
            ? `This is to certify that ${stu.full_name || 'the student'} has completed the programme in ${sessionConfig.course_name}.`
            : null,
        course_completed: preview.overall >= 45 ? `Completed — ${sessionConfig.report_term}` : null,
        proficiency_level: preview.overall >= 80 ? 'advanced' : preview.overall >= 50 ? 'intermediate' : 'beginner',
        photo_url: existing?.photo_url || null,
        school_section: sessionConfig.school_section || 'school',
        show_payment_notice: sessionConfig.show_payment_notice,
        engagement_metrics: {
          ...existingEm,
          classwork_score: draft.classwork.trim() !== '' ? Number(draft.classwork) : parseOptionalScore(existingEm.classwork_score),
          assessment_score: scoreAuthority === 'host_school' ? null : preview.testPct,
          // Known again later as the system's own words. A teacher's edit no longer matches, so it is never replaced.
          ready_words: resolvedStrengths === smartRemarks.keyStrengths && resolvedGrowth === smartRemarks.areasForGrowth ? wordsMark(resolvedStrengths, resolvedGrowth) : existingEm.ready_words ?? null,
          ...(registerFor(stu.id, draft.attendance) ?? {}),
          score_authority: scoreAuthority,
          programme_standing: scoreAuthority === 'host_school' ? 'compulsory' : 'optional',
          // Always preserve entered paper splits + explicit active_papers for single-source-of-truth sync
          ...hostAssessmentMetricFields(
            preview.papers,
            paperMode === 'exam_only'
              ? ['examination']
              : paperMode === 'one_test_exam'
                ? ['first_test', 'examination']
                : preview.recorded,
          ),
        },
        calculation_mode: 'manual',
        existing_id: existing?.id ?? null,
        expected_updated_at: existing?.updated_at ?? null,
        allow_backfill: isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period),
        // The page asks which term this is before the table opens.
        term_sure: true,
      };

      try {
        // A saved draft nobody touched is published exactly as it was saved.
        const asSaved = publish && !draft.dirty && Boolean(existing?.id);
        const res = asSaved ? null : await fetch('/api/progress-reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = res ? await res.json().catch(() => ({})) : { data: existing };
        if (res && !res.ok) {
          failCount += 1;
          if (!firstError) firstError = json.error || `Could not save ${stu.full_name}`;
          return;
        }
        const savedRow = json.data ?? existing;
        const savedId = savedRow?.id;
        const savedUpdatedAt = savedRow?.updated_at ?? null;

        if (publish && savedId) {
          const pubRes = await fetch(`/api/progress-reports/${savedId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              is_published: true,
              expected_updated_at: savedUpdatedAt,
            }),
          });
          const pubJson = await pubRes.json().catch(() => ({}));
          if (!pubRes.ok) {
            failCount += 1;
            draftedIds.push(stu.id);
            if (!firstError) firstError = pubJson.error || `Saved draft for ${stu.full_name}, but publish failed`;
            return;
          }
          publishedIds.push(stu.id);
          setRowsById((prev) => ({
            ...prev,
            [stu.id]: {
              ...prev[stu.id],
              dirty: false,
              existingReport: { ...savedRow, ...(pubJson.data ?? {}), is_published: true },
            },
          }));
        } else {
          draftedIds.push(stu.id);
          setRowsById((prev) => ({
            ...prev,
            [stu.id]: {
              ...prev[stu.id],
              dirty: false,
              existingReport: savedRow,
            },
          }));
        }
      } catch (err: any) {
        failCount += 1;
        if (!firstError) firstError = err?.message || 'Network error while saving';
      }
    };

    // A few at a time: one by one kept a teacher with 40 learners waiting, all together would flood the server.
    const queue = [...targets];
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let stu = queue.shift(); stu; stu = queue.shift()) {
        await saveOne(stu);
        done += 1;
        setProgressText(`${word}: ${done} of ${targets.length} done`);
      }
    }));

    setBatchBusy(null);
    setProgressText('');
    if (firstError) setTableError(`${firstError}${failCount > 1 ? ` (+${failCount - 1} more)` : ''}`);

    const summary = publish
      ? `Published ${publishedIds.length} report${publishedIds.length === 1 ? '' : 's'}${draftedIds.length > 0 ? ` (${draftedIds.length} saved as draft)` : ''}!`
      : `Saved ${draftedIds.length} draft report${draftedIds.length === 1 ? '' : 's'}!`;
    if (publishedIds.length > 0 || draftedIds.length > 0) {
      onBatchSaved({ publishedIds, draftedIds, message: summary, emptyWork: Object.fromEntries([...publishedIds, ...draftedIds].map((id) => [id, emptyClassWork(workIn(rowsById[id]), askHomework)])) });
    }
    return failCount === 0;
  };
  // Marks typed here must already be there when a learner is opened, or the list is shown one by one.
  const typedNotSaved = actionableStudents.filter((s) => rowsById[s.id]?.dirty);
  // Asked again while a save is on its way, the second press waits for the first instead of doing nothing.
  const saving = useRef<Promise<boolean> | null>(null);
  useImperativeHandle(saveRef, () => ({ save: () => (saving.current ??= runBatchSave(false, typedNotSaved).finally(() => { saving.current = null; })) }));
  const openLearner = async (stu: QuickClassStudent) => {
    if (await runBatchSave(false, typedNotSaved.filter((s) => s.id === stu.id))) onOpenStudent(stu);
  };

  const classStats = useMemo(() => {
    const totals: number[] = [];
    for (const stu of students) {
      const d = rowsById[stu.id];
      const p = computeRowPreview(d);
      const val = d?.existingReport?.is_published
        ? Number(d.existingReport.overall_score ?? p.overall)
        : p.overall;
      if (val !== null && Number.isFinite(val)) totals.push(val);
    }
    if (totals.length === 0) return { scored: 0, avg: null as number | null, highest: null as number | null, passRate: null as number | null };
    const avg = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length);
    const highest = Math.max(...totals);
    const passRate = Math.round((totals.filter((v) => v >= 50).length / totals.length) * 100);
    return { scored: totals.length, avg, highest, passRate };
  }, [students, rowsById, t1Max, t2Max, exMax, scoreAuthority, weights]); // eslint-disable-line react-hooks/exhaustive-deps



  const filterCounts = useMemo(() => {
    let missing = 0;
    let unsaved = 0;
    let saved = 0;
    for (const stu of students) {
      const d = rowsById[stu.id];
      if (d?.dirty) unsaved += 1;
      if (d?.existingReport?.id) saved += 1;
      const p = computeRowPreview(d);
      if (p.overall === null && !d?.existingReport?.is_published) missing += 1;
    }
    return { all: students.length, missing, unsaved, saved };
  }, [students, rowsById, t1Max, t2Max, exMax, scoreAuthority, weights]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((stu) => {
      if (toFill && !toFill.has(stu.id)) return false;
      if (q && !matchesStudentQuery(stu, q)) return false;
      const d = rowsById[stu.id];
      if (rowFilter === 'missing') {
        const p = computeRowPreview(d);
        return p.overall === null && !d?.existingReport?.is_published;
      }
      if (rowFilter === 'unsaved') return Boolean(d?.dirty);
      if (rowFilter === 'saved') return Boolean(d?.existingReport?.id);
      return true;
    });
  }, [students, rowsById, rowFilter, searchQuery, toFill, t1Max, t2Max, exMax, scoreAuthority, weights]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateCell = (studentId: string, col: ScoreColKey, rawValue: string, maxForCol: number) => {
    const digits = rawValue.replace(/[^0-9]/g, '');
    const clamped = digits === '' ? '' : String(Math.min(maxForCol, parseInt(digits, 10) || 0));
    setRowsById((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] ?? {
          t1: '',
          t2: '',
          exam: '',
          classwork: '',
          practical: '',
          assignments: '',
          attendance: '',
          dirty: true,
          existingReport: null,
        }),
        [col]: clamped,
        dirty: true,
      },
    }));
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, col: ScoreColKey) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusCellInput(rowIdx, col, 1, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCellInput(rowIdx, col, -1, 0);
    } else if (e.key === 'ArrowRight' && e.currentTarget.selectionStart === e.currentTarget.value.length) {
      e.preventDefault();
      focusCellInput(rowIdx, col, 0, 1);
    } else if (e.key === 'ArrowLeft' && e.currentTarget.selectionStart === 0) {
      e.preventDefault();
      focusCellInput(rowIdx, col, 0, -1);
    }
  };

  /** `onOpen` is the sheet filling itself: only new learners, only empty boxes, and no fuss when there is nothing. */
  const runAutoFillRecorded = async (onOpen = false) => {
    if (autoFilling || batchBusy || students.length === 0) return;
    setAutoFilling(true);
    setTableError('');
    setProgressText(
      'Looking for marks already recorded…',
    );
    try {
      const studentIds = students
        .map((s) => s.id)
        .filter((id) => !id.startsWith('manual-') && !id.startsWith('students-'));
      if (studentIds.length === 0) return;

      const res = await fetch('/api/reports/sync-evidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentIds,
          classId: sessionConfig.class_id || undefined,
          courseId: sessionConfig.course_id || undefined,
          schoolId: sessionConfig.school_id || undefined,
          termId: sessionConfig.term_id || undefined,
          maxByKind: {
            first_test: t1Max,
            second_test: t2Max,
            examination: exMax,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not pull recorded class marks.');
      const pulledMap = (json?.data ?? {}) as typeof pulledEvidenceById;
      setPulledEvidenceById(pulledMap);
      setHomeworkSet(typeof json?.meta?.homeworkSet === 'boolean' ? json.meta.homeworkSet : null);
      setWaitingExams(Array.isArray(json?.meta?.waiting) ? json.meta.waiting : []);

      let filledStudents = 0;
      setRowsById((prev) => {
        const next = { ...prev };
        for (const stu of students) {
          const cur = next[stu.id];
          if (!cur || cur.existingReport?.is_published) continue;
          const isSavedDraft = Boolean(cur.existingReport?.id);
          if (onOpen && isSavedDraft) continue;

          const ev = pulledMap[stu.id];
          if (!ev) continue;

          let changed = false;
          const updated: RowDraft = { ...cur };

          if (paperMode !== 'exam_only' && ev.first_test && (!updated.t1)) {
            const val = String(Math.min(t1Max, ev.first_test.earned));
            if (updated.t1 !== val) {
              updated.t1 = val;
              changed = true;
            }
          }
          if (paperMode === 'three_papers' && ev.second_test && (!updated.t2)) {
            const val = String(Math.min(t2Max, ev.second_test.earned));
            if (updated.t2 !== val) {
              updated.t2 = val;
              changed = true;
            }
          }
          if (ev.examination && (!updated.exam)) {
            const val = String(Math.min(exMax, ev.examination.earned));
            if (updated.exam !== val) {
              updated.exam = val;
              changed = true;
            }
          }
          if (ev.assignments != null && (!updated.assignments)) {
            const val = String(ev.assignments);
            if (updated.assignments !== val) {
              updated.assignments = val;
              changed = true;
            }
          }
          if (ev.projects != null && !updated.practical) {
            updated.practical = String(ev.projects);
            changed = true;
          }
          if (ev.attendance != null && (!updated.attendance)) {
            const val = String(ev.attendance);
            if (updated.attendance !== val) {
              updated.attendance = val;
              changed = true;
            }
          }
          if (changed) {
            updated.dirty = true;
            next[stu.id] = updated;
            filledStudents += 1;
          }
        }
        return next;
      });

      const foundTotal = Number(json?.meta?.studentsWithEvidence ?? 0);
      setProgressText(
        filledStudents > 0
          ? `Marks already recorded were put in for ${filledStudents} learner${filledStudents === 1 ? '' : 's'}. Check them, then save.`
          : onOpen
            ? ''
            : foundTotal > 0
              ? 'Every recorded mark is already in.'
              : 'No exam, assignment or attendance marks are recorded for this class yet.',
      );
    } catch (err: any) {
      // Filling itself is a help, not a need: the teacher can still type.
      if (!onOpen) setTableError(err?.message || 'The recorded marks could not be read. Please try again.');
      setProgressText('');
    } finally {
      setAutoFilling(false);
    }
  };

  useEffect(() => {
    if (loadingExisting || !studentIdsKey) return;
    const key = `${keepKey}|${studentIdsKey}`;
    if (filledFor.current === key) return;
    filledFor.current = key;
    void runAutoFillRecorded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingExisting, keepKey, studentIdsKey]);

  /** Lesson counts for the card, only when the attendance shown really is the register's figure. */
  function registerFor(stuId: string, attendance: string): { attendance_attended: number; attendance_counted: number } | null {
    const ev = pulledEvidenceById[stuId];
    if (ev?.attendance != null && ev.attendanceCount && attendance.trim() === String(ev.attendance)) {
      return { attendance_attended: ev.attendanceAttended ?? 0, attendance_counted: ev.attendanceCount };
    }
    const saved = rowsById[stuId]?.existingReport;
    const metrics = saved?.engagement_metrics ?? {};
    if (metrics.attendance_counted != null && attendance.trim() === String(saved?.participation_score ?? '')) {
      return { attendance_attended: metrics.attendance_attended, attendance_counted: metrics.attendance_counted };
    }
    return null;
  }

  const isRowOverridingPulled = (stuId: string, draft?: RowDraft): boolean => {
    const ev = pulledEvidenceById[stuId];
    if (!ev || !draft) return false;
    if (paperMode !== 'exam_only' && ev.first_test && draft.t1 !== '' && draft.t1 !== String(Math.min(t1Max, ev.first_test.earned))) return true;
    if (paperMode === 'three_papers' && ev.second_test && draft.t2 !== '' && draft.t2 !== String(Math.min(t2Max, ev.second_test.earned))) return true;
    if (ev.examination && draft.exam !== '' && draft.exam !== String(Math.min(exMax, ev.examination.earned))) return true;
    return false;
  };

  const resetRowToPulled = (stuId: string) => {
    const ev = pulledEvidenceById[stuId];
    if (!ev) return;
    setRowsById((prev) => {
      const cur = prev[stuId];
      if (!cur || cur.existingReport?.is_published) return prev;
      return {
        ...prev,
        [stuId]: {
          ...cur,
          t1: paperMode !== 'exam_only' && ev.first_test ? String(Math.min(t1Max, ev.first_test.earned)) : cur.t1,
          t2: paperMode === 'three_papers' && ev.second_test ? String(Math.min(t2Max, ev.second_test.earned)) : cur.t2,
          exam: ev.examination ? String(Math.min(exMax, ev.examination.earned)) : cur.exam,
          assignments: ev.assignments != null ? String(ev.assignments) : cur.assignments,
          attendance: ev.attendance != null ? String(ev.attendance) : cur.attendance,
          dirty: true,
        },
      };
    });
  };

  const applyHabitPresetToStudent = (stuId: string, pct: number) => {
    setRowsById((prev) => {
      const cur = prev[stuId];
      if (!cur || cur.existingReport?.is_published) return prev;
      const v = String(pct);
      return {
        ...prev,
        [stuId]: {
          ...cur,
          classwork: v,
          practical: v,
          assignments: v,
          dirty: true,
        },
      };
    });
  };


  return (
    <div className="max-w-full overflow-clip rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-primary/5 px-4 py-2.5">
        <p className="text-sm font-semibold">
          {paperMode === 'exam_only' ? `Exam ${exMax}` : paperMode === 'one_test_exam' ? `Test ${t1Max}, exam ${exMax}` : `Tests ${t1Max} and ${t2Max}, exam ${exMax}`}{' '}
          <button type="button" onClick={() => setShowCustomMax((v) => !v)} aria-expanded={showCustomMax} className={`${LINK} ml-2`}>{showCustomMax ? 'Close' : 'Change'}</button>
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={autoFilling || Boolean(batchBusy) || loadingExisting} onClick={() => void runAutoFillRecorded()} className={`${SOFT} max-sm:px-3`}>{autoFilling ? 'Filling…' : 'Fill from marked work'}</button>
          <button type="button" aria-expanded={showActivities} onClick={() => setShowActivities((v) => !v)} className={`${QUIET} max-sm:px-2.5`}>{showActivities ? 'Hide class work' : 'Add class work & habits'}</button>
        </div>
      </div>

      {showActivities && !loadingExisting && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-border px-4 py-2 text-sm">
          <input type="checkbox" role="switch" className="peer sr-only" checked={askHomework} onChange={() => chooseHomework(!askHomework)} />
          <span className="min-w-0 flex-1"><span className="block font-semibold">Homework is needed before publishing</span><span className="block text-muted-foreground">{homeworkSet === false ? 'No homework is recorded for this class this term. ' : homeworkSet ? 'Homework was set this term. ' : ''}{askHomework ? '' : 'You can still type a homework mark.'}</span></span>
          <span aria-hidden="true" className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 ${askHomework ? 'justify-end bg-primary' : 'justify-start bg-slate-500'}`}><span className="h-5 w-5 rounded-full bg-white" /></span>
        </label>
      )}

      {!loadingExisting && (needWork.length > 0 || toFill) && (
        <div className="space-y-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          {needWork.length === 0 ? <p className="font-semibold">All the class work is in. You can publish now.</p> : <>
            <p><b>{needWork.length} of {publishableStudents.length}</b> {publishableStudents.length === 1 ? 'learner still needs' : 'learners still need'} class work and habits before you publish from here. You can save now and finish later.</p>
            {toFill && (
              <div role="group" aria-label="Fill the empty boxes" className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">Fill every empty box as</span>
                {QUICK_MARKS.map(([word, pct]) => <button key={word} type="button" disabled={Boolean(batchBusy)} onClick={() => fillEmpty(pct)} className={`${QUIET} px-3`}>{word}</button>)}
              </div>
            )}
          </>}
          <div className="flex flex-wrap gap-2">
            {!toFill && <button type="button" onClick={showEmpty} className={`${QUIET} px-3`}>Show {needWork.length === 1 ? 'the one' : `the ${needWork.length}`} to fill</button>}
            {toFill && <button type="button" onClick={() => setToFill(null)} className={`${QUIET} px-3`}>Show the whole class</button>}
            {toFill && needWork.length > 0 && readyToPublish.length > 0 && <button type="button" disabled={Boolean(batchBusy)} onClick={() => void runBatchSave(true, readyToPublish)} className={`${GREEN} px-3`}>Publish the {readyToPublish.length} ready</button>}
          </div>
        </div>
      )}

      {waitingExams.length > 0 && (
        <p className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-4 py-2 text-sm">
          <span className="min-w-0 break-words">{waitingExams.map((exam) => `${exam.title}: ${exam.count} to mark`).join('. ')}. Their exam boxes stay empty until then.</span>
          <Link href={`/dashboard/grades${sessionConfig.class_id ? `?class_id=${sessionConfig.class_id}` : ''}`} className="inline-flex min-h-11 items-center font-bold text-primary">Mark them</Link>
        </p>
      )}

      {/* How the marks are shared out, only when someone wants to change it */}
      {showCustomMax && <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border bg-card px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {HOST_PAPER_SCALE_PRESETS.map((preset) => {
            const isSelected =
              (preset.papers.length === 3 && paperMode === 'three_papers' && t1Max === (preset.maxByKind.first_test ?? 20) && exMax === (preset.maxByKind.examination ?? 60)) ||
              (preset.papers.length === 2 && paperMode === 'one_test_exam' && t1Max === (preset.maxByKind.first_test ?? 30) && exMax === (preset.maxByKind.examination ?? 70)) ||
              (preset.papers.length === 1 && paperMode === 'exam_only' && exMax === (preset.maxByKind.examination ?? 100));
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => chooseSplit(splitFromPreset(preset))}
                className={`min-h-10 rounded-lg px-3 text-xs font-bold transition-colors touch-manipulation ${
                  isSelected
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'border border-border bg-background text-foreground hover:border-primary/50 hover:text-primary'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {showCustomMax && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 w-full sm:w-auto sm:pt-0">
            {paperMode !== 'exam_only' && (
              <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 text-sm">
                {paperMode === 'one_test_exam' ? 'Test:' : '1st:'}
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="First Test maximum score"
                  value={String(t1Max)}
                  onChange={(e) => setT1Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
                  className="min-h-11 w-14 bg-card text-center text-base font-bold text-foreground"
                />
              </label>
            )}
            {paperMode === 'three_papers' && (
              <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 text-sm">
                2nd:
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Second Test maximum score"
                  value={String(t2Max)}
                  onChange={(e) => setT2Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
                  className="min-h-11 w-14 bg-card text-center text-base font-bold text-foreground"
                />
              </label>
            )}
            <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 text-sm">
              Exam:
              <input
                type="text"
                inputMode="numeric"
                aria-label="Examination maximum score"
                value={String(exMax)}
                onChange={(e) => setExMax(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 60))}
                className="min-h-11 w-14 bg-card text-center text-base font-bold text-foreground"
              />
            </label>
          </div>
        )}
      </div>}

      {/* Find a learner, or only those still to do */}
      <TermReadinessStrip
        totalStudents={students.length}
        scoredCount={classStats.scored}
        missingCount={filterCounts.missing}
        unsavedCount={filterCounts.unsaved}
        savedCount={filterCounts.saved}
        avgScore={classStats.avg ?? 0}
        highestScore={classStats.highest ?? 0}
        passRate={classStats.passRate ?? 0}
        activeFilter={rowFilter}
        onChangeFilter={setRowFilter}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
      />

      {putBack > 0 && (
        <p role="status" className="border-b border-border bg-primary/5 px-3 py-2 text-sm text-foreground">
          Marks you typed for {putBack} {putBack === 1 ? 'learner' : 'learners'} were not saved last time. They are back. Tap Save.
        </p>
      )}

      {tableError && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
          {tableError}
        </div>
      )}

      {loadingExisting ? (
        <div className="py-8 text-center text-xs font-semibold text-muted-foreground">
          Loading marks…
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="py-8 text-center text-xs font-semibold text-muted-foreground">
          No learner matches.{' '}
          <button
            type="button"
            onClick={() => {
              setRowFilter('all');
              setSearchQuery('');
            }}
            className="font-bold text-primary"
          >
            Show all {students.length}
          </button>
        </div>
      ) : (
        <>
          {/* Mobile-native card list (no nested scroll trap, zero horizontal bleed) */}
          <div className="divide-y divide-border/70 sm:hidden">
            {filteredStudents.map((stu, rowIdx) => {
              const draft = rowsById[stu.id];
              const isPublished = Boolean(draft?.existingReport?.is_published);
              const isSavedDraft = Boolean(draft?.existingReport?.id && !isPublished);
              const rowLocked = isPublished;
              const preview = computeRowPreview(draft);
              return (
                <div
                  key={stu.id}
                  className={`p-3 space-y-2 ${isPublished ? 'bg-emerald-500/5' : draft?.dirty ? 'bg-primary/5' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => void openLearner(stu)}
                        className="block min-h-9 max-w-full truncate text-left text-sm font-bold text-foreground hover:text-primary"
                      >
                        {rowIdx + 1}. {stu.full_name || 'Unnamed'}
                      </button>
                      {pulledEvidenceById[stu.id]?.sourcesSummary && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm">
                          <span className="text-muted-foreground">
                            Marked: {pulledEvidenceById[stu.id].sourcesSummary}
                          </span>
                          {isRowOverridingPulled(stu.id, draft) && !rowLocked && (
                            <>
                              <button
                                type="button"
                                onClick={() => resetRowToPulled(stu.id)}
                                className="font-bold text-sky-700 dark:text-sky-300"
                              >
                                Use the marked paper
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {preview.overall !== null && (
                        <span className="text-sm font-bold tabular-nums">
                          {preview.displayTotal} · {preview.grade}
                        </span>
                      )}
                      {isPublished ? (
                        <StateTag state="out" />
                      ) : draft?.dirty ? (
                        <span className="text-sm font-semibold text-primary">Not saved</span>
                      ) : isSavedDraft ? (
                        <StateTag state="draft" />
                      ) : null}
                    </div>
                  </div>
                  <div className={`grid gap-2 ${activeCoreCols.length === 1 ? 'grid-cols-1' : activeCoreCols.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                    {activeCoreCols.map((col) => {
                      const label =
                        col === 't1'
                          ? `${paperMode === 'one_test_exam' ? 'Test' : '1st Test'} /${t1Max}`
                          : col === 't2'
                            ? `2nd Test /${t2Max}`
                            : `Exam /${exMax}`;
                      const max = col === 't1' ? t1Max : col === 't2' ? t2Max : exMax;
                      return (
                        <label key={col} className="block">
                          <span className="mb-1 block text-xs font-bold text-muted-foreground">{label}</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            enterKeyHint="next"
                            data-mcell="true"
                            disabled={rowLocked || Boolean(batchBusy)}
                            onWheel={(e) => e.currentTarget.blur()}
                            onFocus={(e) => e.currentTarget.select()}
                            value={draft ? draft[col] : ''}
                            
                            onChange={(e) => updateCell(stu.id, col, e.target.value, max)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-mcell="true"]:not(:disabled)'));
                                const idx = all.indexOf(e.currentTarget);
                                if (idx >= 0 && idx < all.length - 1) {
                                  all[idx + 1].focus();
                                  all[idx + 1].select();
                                } else {
                                  e.currentTarget.blur();
                                }
                              }
                            }}
                            className="h-12 w-full min-w-0 rounded-lg border border-border bg-background text-center text-lg font-bold text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums touch-manipulation"
                          />
                        </label>
                      );
                    })}
                  </div>
                  {showActivities && (
                    <div className="space-y-2 pt-1.5 border-t border-border/50">
                      {!rowLocked && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm text-muted-foreground">All three as</span>
                          {QUICK_MARKS.map(([label, pct]) => (
                            <button
                              key={label}
                              type="button"
                              disabled={Boolean(batchBusy)}
                              onClick={() => applyHabitPresetToStudent(stu.id, pct)}
                              className="min-h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                      {([
                        { col: 'classwork' as const, label: 'Exercises %' },
                        { col: 'practical' as const, label: 'Practical %' },
                        { col: 'assignments' as const, label: 'Homework %' },
                        { col: 'attendance' as const, label: 'Attendance %' },
                      ]).map((f) => (
                        <label key={f.col} className="block">
                          <span className="mb-1 block text-xs font-semibold text-muted-foreground">{f.label}</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={rowLocked || Boolean(batchBusy)}
                            onWheel={(e) => e.currentTarget.blur()}
                            value={draft ? draft[f.col] : ''}
                            
                            onChange={(e) => updateCell(stu.id, f.col, e.target.value, 100)}
                            className={`h-11 w-full rounded-lg border text-center text-base font-bold text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums ${!rowLocked && preview.overall !== null && f.col !== 'attendance' && !draft?.[f.col] ? 'border-amber-500 bg-amber-500/10' : 'border-border bg-background'}`}
                          />
                        </label>
                      ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop / tablet fast spreadsheet table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th className="w-8 px-2.5 py-2 text-center font-bold text-muted-foreground">#</th>
                  <th className="px-2.5 py-2 font-bold text-foreground">Learner</th>
                  {paperMode !== 'exam_only' && (
                    <th className="w-24 px-2 py-2 text-center font-bold text-foreground">
                      {paperMode === 'one_test_exam' ? `Test (/${t1Max})` : `1st Test (/${t1Max})`}
                    </th>
                  )}
                  {paperMode === 'three_papers' && (
                    <th className="w-24 px-2 py-2 text-center font-bold text-foreground">2nd Test (/{t2Max})</th>
                  )}
                  <th className="w-24 px-2 py-2 text-center font-bold text-foreground">Exam (/{exMax})</th>
                  {showActivities && (
                    <>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Exercises</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Practical</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Homework</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Attendance</th>
                    </>
                  )}
                  <th className="w-32 px-2.5 py-2 text-center font-bold text-foreground">Total &amp; Grade</th>
                  <th className="w-28 px-2.5 py-2 text-right font-bold text-foreground">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredStudents.map((stu, rowIdx) => {
                  const draft = rowsById[stu.id];
                  const isPublished = Boolean(draft?.existingReport?.is_published);
                  const isSavedDraft = Boolean(draft?.existingReport?.id && !isPublished);
                  const rowLocked = isPublished;
                  const preview = computeRowPreview(draft);
                  return (
                    <tr key={stu.id} className={isPublished ? 'bg-emerald-500/5' : draft?.dirty ? 'bg-primary/5' : 'hover:bg-muted/30'}>
                      <td className="px-2.5 py-1.5 text-center font-mono text-[11px] text-muted-foreground">{rowIdx + 1}</td>
                      <td className="px-2.5 py-1.5">
                        <button
                          type="button"
                          onClick={() => void openLearner(stu)}
                          className="text-left font-bold text-foreground hover:text-primary hover:underline block"
                        >
                          {stu.full_name || 'Unnamed'}
                        </button>
                        {pulledEvidenceById[stu.id]?.sourcesSummary && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm">
                            <span className="text-muted-foreground">
                              Marked: {pulledEvidenceById[stu.id].sourcesSummary}
                            </span>
                            {isRowOverridingPulled(stu.id, draft) && !rowLocked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => resetRowToPulled(stu.id)}
                                  className="min-h-11 text-sm font-semibold text-primary"
                                >
                                  Use the marked paper
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                      {activeCoreCols.map((col) => {
                        const maxForCol = col === 't1' ? t1Max : col === 't2' ? t2Max : exMax;
                        const colLabel = col === 't1' ? (paperMode === 'one_test_exam' ? 'Test' : '1st Test') : col === 't2' ? '2nd Test' : 'Exam';
                        return (
                          <td key={col} className="px-2 py-1.5 text-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              data-qrow={rowIdx}
                              data-qcol={col}
                              disabled={rowLocked || Boolean(batchBusy)}
                              onWheel={(e) => e.currentTarget.blur()}
                              aria-label={`${stu.full_name || 'Student'} ${colLabel} out of ${maxForCol}`}
                              value={draft ? draft[col] : ''}
                              onChange={(e) => updateCell(stu.id, col, e.target.value, maxForCol)}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIdx, col)}
                              className="h-11 w-16 rounded-lg border border-border bg-background text-center text-base font-bold text-foreground disabled:opacity-55 tabular-nums"
                            />
                          </td>
                        );
                      })}
                      {showActivities &&
                        (['classwork', 'practical', 'assignments', 'attendance'] as const).map((col) => (
                          <td key={col} className="px-1.5 py-1.5 text-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              data-qrow={rowIdx}
                              data-qcol={col}
                              disabled={rowLocked || Boolean(batchBusy)}
                              onWheel={(e) => e.currentTarget.blur()}
                              aria-label={`${stu.full_name || 'Student'} ${col} out of 100`}
                              value={draft ? draft[col] : ''}
                              onChange={(e) => updateCell(stu.id, col, e.target.value, 100)}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIdx, col)}
                              className="h-11 w-14 rounded-lg border border-border/80 bg-background text-center text-base font-bold text-foreground disabled:opacity-55 tabular-nums"
                            />
                          </td>
                        ))}
                      <td className="px-2.5 py-1.5 text-center font-bold tabular-nums">
                        {isPublished ? (
                          <span className="text-emerald-700 dark:text-emerald-300">
                            {draft?.existingReport?.overall_score ?? preview.overall ?? '—'}/100 · {draft?.existingReport?.overall_grade ?? preview.grade ?? '—'}
                          </span>
                        ) : preview.overall !== null ? (
                          <span className="text-foreground">
                            {preview.displayTotal} · <span className="text-primary">{preview.grade}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-right">
                        {isPublished ? (
                          <StateTag state="out" />
                        ) : draft?.dirty ? (
                          <span className="font-semibold text-primary">
                            Not saved
                          </span>
                        ) : isSavedDraft ? (
                          <StateTag state="draft" />
                        ) : (
                          <StateTag state="none" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="sticky bottom-[var(--app-bottom-nav-height)] z-20 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-2.5 md:bottom-0">
        <span role="status" className="min-w-0 break-words text-sm text-muted-foreground">
          {progressText || (actionableStudents.length > 0 ? `${actionableStudents.length} not saved yet` : publishableStudents.length > 0 ? 'Saved. Publish when the marks are right.' : '')}
        </span>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={Boolean(batchBusy) || actionableStudents.length === 0}
            onClick={() => void runBatchSave(false)}
            className={`${QUIET} flex-1 sm:flex-none`}
          >
            {batchBusy === 'save' ? 'Saving…' : `Save (${actionableStudents.length})`}
          </button>
          <button
            type="button"
            disabled={Boolean(batchBusy) || publishableStudents.length === 0}
            onClick={() => void runBatchSave(true)}
            className={`${GREEN} flex-1 sm:flex-none`}
          >
            {batchBusy === 'publish' ? 'Publishing…' : `Publish (${publishableStudents.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
