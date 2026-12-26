'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { buildSmartStudentRemarks, remarkBand } from '@/lib/reports/smart-remarks';
import { convertPapers, DEFAULT_SPLIT, recallSplit, rememberSplit, sameSplit, splitFromPreset, splitOfClass, type MarkSplit } from '@/lib/reports/mark-split';
import { keepUnsavedMarks, restoreUnsavedMarks } from '@/lib/reports/unsaved-marks';
import { habitWordsFromScores } from '@/lib/reports/learning-habits';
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
  onBatchSaved: (result: { publishedIds: string[]; draftedIds: string[]; message: string }) => void;
}

export function QuickClassScoreTable({
  students,
  scoreAuthority,
  weights,
  sessionConfig,
  importedEntries,
  onClearImported,
  onOpenStudent,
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
  /** Finger-bump protection: saved draft rows start locked until tapped to unlock. */
  const [lockSavedRows, setLockSavedRows] = useState(true);
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(new Set());
  const [rowFilter, setRowFilter] = useState<BatchFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showActivities, setShowActivities] = useState(false);
  const [showCustomMax, setShowCustomMax] = useState(false);

  const studentIdsKey = useMemo(() => students.map((s) => s.id).join(','), [students]);
  const lastScoreContextRef = useRef<string>('');
  const keepKey = [sessionConfig.class_id || studentIdsKey, sessionConfig.report_term, sessionConfig.report_period, sessionConfig.course_id].join('|');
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

  const runBatchSave = async (publish: boolean) => {
    const targets = publish ? publishableStudents : actionableStudents;
    if (targets.length === 0 || batchBusy) return;
    if (!sessionConfig.course_id || !sessionConfig.course_name.trim()) {
      setTableError('Select a class with an assigned course before saving reports.');
      return;
    }
    if (!sessionConfig.instructor_name.trim()) {
      setTableError('Instructor name is required in class setup before saving.');
      return;
    }

    if (publish) {
      // Half the marks can still work out as an A, and parents are told as soon as it is published.
      const partly = targets.filter((s) => activeCoreCols.some((col) => !rowsById[s.id]?.[col]?.trim()));
      if (partly.length > 0) {
        const names = partly.slice(0, 5).map((s) => s.full_name || 'Unnamed').join(', ');
        const more = partly.length > 5 ? ` and ${partly.length - 5} more` : '';
        if (!window.confirm(`A test or exam mark is empty for ${names}${more}.\n\nPublish anyway? Parents will see the result without it.`)) return;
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
      const recordedLabels = preview.recorded.map((k) => hostPaperLabel(k));
      const smartRemarks = buildSmartStudentRemarks({
        studentName: stu.full_name,
        courseName: sessionConfig.course_name,
        currentModule: existing?.current_module || sessionConfig.current_module,
        nextModule: existing?.next_module || sessionConfig.next_module,
        overallScore: preview.overall,
        recordedLabels,
      });

      // Keep the words already on the report while the result stays at the same level.
      // They are only replaced when the result moves to another level, so a weak
      // comment never stays on a strong card and a teacher's words survive small edits.
      const prevOverall = existing?.overall_score != null ? Math.round(Number(existing.overall_score)) : null;
      const levelChanged = prevOverall === null || remarkBand(prevOverall) !== remarkBand(preview.overall);
      const resolvedStrengths =
        String(draft.importedRemark || '').trim() ||
        (!levelChanged ? String(existing?.key_strengths || '').trim() : '') ||
        smartRemarks.keyStrengths;
      const resolvedGrowth =
        (!levelChanged ? String(existing?.areas_for_growth || '').trim() : '') ||
        smartRemarks.areasForGrowth;
      const sectionClass = stu.section_class || sessionConfig.section_class || existing?.section_class || null;

      // Habit words come from that habit's own score. Nothing recorded, nothing claimed.
      const habitWords = habitWordsFromScores({
        classwork: draft.classwork.trim() !== '' ? Number(draft.classwork) : parseOptionalScore(existingEm?.classwork_score),
        practical: draft.practical.trim() !== '' ? Number(draft.practical) : parseOptionalScore(existing?.practical_score),
        homework: draft.assignments.trim() !== '' ? Number(draft.assignments) : parseOptionalScore(existing?.attendance_score),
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
      // Re-lock newly saved rows so accidental finger-scrolls can't alter them
      setUnlockedIds((prev) => {
        const next = new Set(prev);
        for (const sid of [...publishedIds, ...draftedIds]) next.delete(sid);
        return next;
      });
      onBatchSaved({ publishedIds, draftedIds, message: summary });
    }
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

  const savedDraftCount = useMemo(
    () => students.filter((s) => rowsById[s.id]?.existingReport?.id && !rowsById[s.id]?.existingReport?.is_published).length,
    [students, rowsById],
  );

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
      if (q && !(stu.full_name || '').toLowerCase().includes(q)) return false;
      const d = rowsById[stu.id];
      if (rowFilter === 'missing') {
        const p = computeRowPreview(d);
        return p.overall === null && !d?.existingReport?.is_published;
      }
      if (rowFilter === 'unsaved') return Boolean(d?.dirty);
      if (rowFilter === 'saved') return Boolean(d?.existingReport?.id);
      return true;
    });
  }, [students, rowsById, rowFilter, searchQuery, t1Max, t2Max, exMax, scoreAuthority, weights]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const runAutoFillRecorded = async (overwrite = false, onOpen = false) => {
    if (autoFilling || batchBusy || students.length === 0) return;
    setAutoFilling(true);
    setTableError('');
    setProgressText(
      overwrite
        ? 'Bringing in the newest marks…'
        : 'Looking for marks already recorded…',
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
      setWaitingExams(Array.isArray(json?.meta?.waiting) ? json.meta.waiting : []);

      let filledStudents = 0;
      setRowsById((prev) => {
        const next = { ...prev };
        for (const stu of students) {
          const cur = next[stu.id];
          if (!cur || cur.existingReport?.is_published) continue;
          const isSavedDraft = Boolean(cur.existingReport?.id);
          const rowLocked = lockSavedRows && isSavedDraft && !cur.dirty && !unlockedIds.has(stu.id);
          if (overwrite && rowLocked) continue;
          if (onOpen && isSavedDraft) continue;

          const ev = pulledMap[stu.id];
          if (!ev) continue;

          let changed = false;
          const updated: RowDraft = { ...cur };

          if (paperMode !== 'exam_only' && ev.first_test && (overwrite || !updated.t1)) {
            const val = String(Math.min(t1Max, ev.first_test.earned));
            if (updated.t1 !== val) {
              updated.t1 = val;
              changed = true;
            }
          }
          if (paperMode === 'three_papers' && ev.second_test && (overwrite || !updated.t2)) {
            const val = String(Math.min(t2Max, ev.second_test.earned));
            if (updated.t2 !== val) {
              updated.t2 = val;
              changed = true;
            }
          }
          if (ev.examination && (overwrite || !updated.exam)) {
            const val = String(Math.min(exMax, ev.examination.earned));
            if (updated.exam !== val) {
              updated.exam = val;
              changed = true;
            }
          }
          if (ev.assignments != null && (overwrite || !updated.assignments)) {
            const val = String(ev.assignments);
            if (updated.assignments !== val) {
              updated.assignments = val;
              changed = true;
            }
          }
          if (ev.attendance != null && (overwrite || !updated.attendance)) {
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
    void runAutoFillRecorded(false, true);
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

  const toggleRowUnlock = (studentId: string) => {
    setUnlockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  return (
    <div className="mb-4 max-w-full overflow-hidden rounded-2xl border border-primary/30 bg-card shadow-sm">
      {/* Row 1: Compact Header + Primary Actions only (no cluttered max inputs) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-black text-foreground truncate">
            {students.length} learners
          </p>
          <p className="text-xs text-muted-foreground">
            <strong>
              {paperMode === 'exam_only'
                ? `Exam /${exMax}`
                : paperMode === 'one_test_exam'
                  ? `Test /${t1Max} + Exam /${exMax}`
                  : `1st /${t1Max} + 2nd /${t2Max} + Exam /${exMax}`}
            </strong>
            {' '}
            <button type="button" onClick={() => setShowCustomMax((v) => !v)} aria-expanded={showCustomMax} className="min-h-8 px-1 font-bold text-primary underline">
              {showCustomMax ? 'Close' : 'Change'}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            disabled={autoFilling || Boolean(batchBusy) || loadingExisting}
            onClick={() => void runAutoFillRecorded(false)}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-primary px-2.5 py-1 font-black text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-50 touch-manipulation"
            title="Pull recorded CBT exams, written tests, assignments & attendance into blank cells without touching manual entries"
          >
            <span>{autoFilling ? 'Filling…' : 'Fill from marked work'}</span>
          </button>
          {savedDraftCount > 0 && <button
            type="button"
            disabled={autoFilling || Boolean(batchBusy) || loadingExisting}
            onClick={() => void runAutoFillRecorded(true)}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-black text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 touch-manipulation"
            title="Overwrite unlocked draft marks with the latest live CBT exam and classwork scores"
          >
            <span>Fill again</span>
          </button>}
          <button
            type="button"
            onClick={() => setShowActivities((v) => !v)}
            className={`inline-flex min-h-10 items-center gap-1 rounded-lg border px-2.5 py-1 font-black transition-colors touch-manipulation ${showActivities
              ? 'border-primary/40 bg-primary/15 text-primary'
              : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
          >
            <span>{showActivities ? 'Hide classwork' : 'Add classwork'}</span>
          </button>
          {savedDraftCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setLockSavedRows((v) => !v);
                setUnlockedIds(new Set());
              }}
              className={`inline-flex min-h-10 items-center gap-1 rounded-lg border px-2.5 py-1 font-black transition-colors touch-manipulation ${lockSavedRows
                ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-200'
                }`}
            >
              <span>{lockSavedRows ? 'Edit saved marks' : 'Lock saved marks'}</span>
            </button>
          )}
        </div>
      </div>

      {waitingExams.length > 0 && (
        <p className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-amber-500/10 px-3 py-2 text-sm">
          <span className="min-w-0 break-words">{waitingExams.map((exam) => `${exam.title}: ${exam.count} to mark`).join('. ')}. Their exam boxes stay empty until then.</span>
          <Link href={`/dashboard/grades${sessionConfig.class_id ? `?class_id=${sessionConfig.class_id}` : ''}`} className="inline-flex min-h-11 items-center font-bold text-primary underline">Mark them</Link>
        </p>
      )}

      {/* How the marks are shared out, only when someone wants to change it */}
      {showCustomMax && <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border bg-card px-3 py-2 text-[11px]">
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
                className={`min-h-10 rounded-lg px-3 text-xs font-black transition-colors touch-manipulation ${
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
              <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                {paperMode === 'one_test_exam' ? 'Test:' : '1st:'}
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="First Test maximum score"
                  value={String(t1Max)}
                  onChange={(e) => setT1Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
                  className="w-8 rounded border border-border bg-card text-center text-xs font-black text-foreground"
                />
              </label>
            )}
            {paperMode === 'three_papers' && (
              <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                2nd:
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Second Test maximum score"
                  value={String(t2Max)}
                  onChange={(e) => setT2Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
                  className="w-8 rounded border border-border bg-card text-center text-xs font-black text-foreground"
                />
              </label>
            )}
            <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              Exam:
              <input
                type="text"
                inputMode="numeric"
                aria-label="Examination maximum score"
                value={String(exMax)}
                onChange={(e) => setExMax(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 60))}
                className="w-9 rounded border border-border bg-card text-center text-xs font-black text-foreground"
              />
            </label>
          </div>
        )}
      </div>}

      {/* 1-Glance End-of-Term Readiness Strip + Filter Pills + Search */}
      <TermReadinessStrip
        totalStudents={students.length}
        scoredCount={classStats.scored}
        publishedCount={students.filter((s) => Boolean(rowsById[s.id]?.existingReport?.is_published)).length}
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
        showSearch={students.length > 6}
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
          Loading class scores…
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="py-8 text-center text-xs font-semibold text-muted-foreground">
          No students match this filter.{' '}
          <button
            type="button"
            onClick={() => {
              setRowFilter('all');
              setSearchQuery('');
            }}
            className="font-black text-primary underline"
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
              const rowLocked = isPublished || (lockSavedRows && isSavedDraft && !draft?.dirty && !unlockedIds.has(stu.id));
              const preview = computeRowPreview(draft);
              return (
                <div
                  key={stu.id}
                  className={`p-3 space-y-2 ${isPublished ? 'bg-emerald-500/[0.04]' : rowLocked ? 'bg-muted/25' : draft?.dirty ? 'bg-primary/[0.04]' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(stu)}
                        className="block min-h-9 max-w-full truncate text-left text-sm font-black text-foreground hover:text-primary"
                      >
                        {rowIdx + 1}. {stu.full_name || 'Unnamed'}
                      </button>
                      {pulledEvidenceById[stu.id]?.sourcesSummary && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="font-bold text-sky-700 dark:text-sky-300 truncate">
                            CBT: {pulledEvidenceById[stu.id].sourcesSummary}
                          </span>
                          {isRowOverridingPulled(stu.id, draft) && !rowLocked && (
                            <>
                              <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-black text-amber-800 dark:text-amber-300">
                                Manual
                              </span>
                              <button
                                type="button"
                                onClick={() => resetRowToPulled(stu.id)}
                                className="font-black text-sky-700 dark:text-sky-300 underline"
                              >
                                ↺ Reset CBT
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {preview.overall !== null && (
                        <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-black text-primary tabular-nums">
                          {preview.displayTotal} · {preview.grade}
                        </span>
                      )}
                      {isPublished ? (
                        <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black text-emerald-700 dark:text-emerald-300">
                          Published
                        </span>
                      ) : isSavedDraft && !draft?.dirty ? (
                        <button
                          type="button"
                          onClick={() => toggleRowUnlock(stu.id)}
                          className="min-h-9 rounded-lg border border-amber-500/35 bg-amber-500/15 px-3 text-xs font-black text-amber-800 dark:text-amber-300"
                        >
                          {rowLocked ? 'Edit' : 'Lock'}
                        </button>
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
                            placeholder="—"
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
                            className="h-12 w-full min-w-0 rounded-lg border border-border bg-background text-center text-lg font-black text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums touch-manipulation"
                          />
                        </label>
                      );
                    })}
                  </div>
                  {showActivities && (
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/50">
                      {([
                        { col: 'classwork' as const, label: 'Classwork /100' },
                        { col: 'practical' as const, label: 'Practical /100' },
                        { col: 'assignments' as const, label: 'Assignments /100' },
                        { col: 'attendance' as const, label: 'Attendance %' },
                      ]).map((f) => (
                        <label key={f.col} className="block">
                          <span className="mb-0.5 block text-[10px] font-semibold text-muted-foreground">{f.label}</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={rowLocked || Boolean(batchBusy)}
                            onWheel={(e) => e.currentTarget.blur()}
                            value={draft ? draft[f.col] : ''}
                            placeholder="—"
                            onChange={(e) => updateCell(stu.id, f.col, e.target.value, 100)}
                            className="h-11 w-full rounded-lg border border-border bg-background text-center text-base font-bold text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop / tablet fast spreadsheet table */}
          <div className="hidden sm:block max-h-[440px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur">
                <tr>
                  <th className="w-8 px-2.5 py-2 text-center font-black text-muted-foreground">#</th>
                  <th className="px-2.5 py-2 font-black text-foreground">Student</th>
                  {paperMode !== 'exam_only' && (
                    <th className="w-24 bg-primary/[0.06] px-2 py-2 text-center font-black text-foreground">
                      {paperMode === 'one_test_exam' ? `Test (/${t1Max})` : `1st Test (/${t1Max})`}
                    </th>
                  )}
                  {paperMode === 'three_papers' && (
                    <th className="w-24 bg-primary/[0.06] px-2 py-2 text-center font-black text-foreground">2nd Test (/{t2Max})</th>
                  )}
                  <th className="w-24 bg-primary/[0.06] px-2 py-2 text-center font-black text-foreground">Term Exam (/{exMax})</th>
                  {showActivities && (
                    <>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Classwork</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Practical</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Assign.</th>
                      <th className="w-20 px-1.5 py-2 text-center font-bold text-muted-foreground">Attend.</th>
                    </>
                  )}
                  <th className="w-32 px-2.5 py-2 text-center font-black text-foreground">Total &amp; Grade</th>
                  <th className="w-28 px-2.5 py-2 text-right font-black text-foreground">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredStudents.map((stu, rowIdx) => {
                  const draft = rowsById[stu.id];
                  const isPublished = Boolean(draft?.existingReport?.is_published);
                  const isSavedDraft = Boolean(draft?.existingReport?.id && !isPublished);
                  const rowLocked = isPublished || (lockSavedRows && isSavedDraft && !draft?.dirty && !unlockedIds.has(stu.id));
                  const preview = computeRowPreview(draft);
                  return (
                    <tr key={stu.id} className={isPublished ? 'bg-emerald-500/[0.04]' : rowLocked ? 'bg-muted/25' : draft?.dirty ? 'bg-primary/[0.04]' : 'hover:bg-muted/30'}>
                      <td className="px-2.5 py-1.5 text-center font-mono text-[11px] text-muted-foreground">{rowIdx + 1}</td>
                      <td className="px-2.5 py-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenStudent(stu)}
                          className="text-left font-bold text-foreground hover:text-primary hover:underline block"
                        >
                          {stu.full_name || 'Unnamed'}
                        </button>
                        {pulledEvidenceById[stu.id]?.sourcesSummary && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="font-bold text-sky-700 dark:text-sky-300">
                              CBT: {pulledEvidenceById[stu.id].sourcesSummary}
                            </span>
                            {isRowOverridingPulled(stu.id, draft) && !rowLocked && (
                              <>
                                <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-black text-amber-800 dark:text-amber-300">
                                  Manual
                                </span>
                                <button
                                  type="button"
                                  onClick={() => resetRowToPulled(stu.id)}
                                  className="font-black text-sky-700 dark:text-sky-300 hover:underline"
                                >
                                  ↺ Reset CBT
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
                          <td key={col} className="bg-primary/[0.02] px-2 py-1.5 text-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              data-qrow={rowIdx}
                              data-qcol={col}
                              disabled={rowLocked || Boolean(batchBusy)}
                              onWheel={(e) => e.currentTarget.blur()}
                              aria-label={`${stu.full_name || 'Student'} ${colLabel} out of ${maxForCol}`}
                              value={draft ? draft[col] : ''}
                              placeholder="—"
                              onChange={(e) => updateCell(stu.id, col, e.target.value, maxForCol)}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIdx, col)}
                              className="h-8 w-16 rounded-lg border border-border bg-background text-center text-xs font-black text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums"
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
                              placeholder="—"
                              onChange={(e) => updateCell(stu.id, col, e.target.value, 100)}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIdx, col)}
                              className="h-8 w-14 rounded-lg border border-border/80 bg-background text-center text-[11px] font-bold text-foreground focus:border-primary focus:outline-none disabled:opacity-55 tabular-nums"
                            />
                          </td>
                        ))}
                      <td className="px-2.5 py-1.5 text-center font-black tabular-nums">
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
                          <span className="inline-block rounded border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                            Published
                          </span>
                        ) : draft?.dirty ? (
                          <span className="inline-block rounded border border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] font-black uppercase text-primary">
                            Edited
                          </span>
                        ) : isSavedDraft ? (
                          <button
                            type="button"
                            onClick={() => toggleRowUnlock(stu.id)}
                            title={rowLocked ? 'Tap to unlock and edit this saved draft' : 'Tap to lock this row'}
                            className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 hover:bg-amber-500/25"
                          >
                            <span>{rowLocked ? 'Draft · edit' : 'Lock'}</span>
                          </button>
                        ) : (
                          <span className="text-[10px] font-semibold text-muted-foreground">Pending</span>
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

      <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card/95 backdrop-blur px-3 py-2.5">
        <span className="text-[11px] sm:text-xs font-semibold text-muted-foreground min-w-0 truncate">
          {progressText || actionableStudents.length > 0 ? `${actionableStudents.length} not saved yet` : publishableStudents.length > 0 ? 'Saved. Publish when the marks are right.' : ''}
        </span>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={Boolean(batchBusy) || actionableStudents.length === 0}
            onClick={() => void runBatchSave(false)}
            className="inline-flex min-h-11 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-black text-foreground hover:bg-muted disabled:opacity-50 touch-manipulation"
          >
            {batchBusy === 'save' ? 'Saving…' : `Save (${actionableStudents.length})`}
          </button>
          <button
            type="button"
            disabled={Boolean(batchBusy) || publishableStudents.length === 0}
            onClick={() => void runBatchSave(true)}
            className="inline-flex min-h-11 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-black text-white shadow-sm disabled:opacity-50 touch-manipulation"
          >
            {batchBusy === 'publish' ? 'Publishing…' : `Publish (${publishableStudents.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
