'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getWAECGrade, type ScoreWeights } from '@/lib/grading';
import {
  emptyHostPaperMarks,
  formatHostMark,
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
import { buildSmartStudentRemarks } from '@/lib/reports/smart-remarks';
import type { ParsedMarkSheetEntry } from '@/lib/reports/office-printables';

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
  dirty: boolean;
  existingReport: any | null;
  importedRemark?: string;
}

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
  const [t1Max, setT1Max] = useState(20);
  const [t2Max, setT2Max] = useState(20);
  const [exMax, setExMax] = useState(60);
  const [rowsById, setRowsById] = useState<Record<string, RowDraft>>({});
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [batchBusy, setBatchBusy] = useState<'save' | 'publish' | null>(null);
  const [progressText, setProgressText] = useState('');
  const [tableError, setTableError] = useState('');

  const studentIdsKey = useMemo(() => students.map((s) => s.id).join(','), [students]);

  useEffect(() => {
    let cancelled = false;
    const loadExisting = async () => {
      if (students.length === 0) {
        setRowsById({});
        setLoadingExisting(false);
        return;
      }
      setLoadingExisting(true);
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
        if (sessionConfig.course_id) q = q.eq('course_id', sessionConfig.course_id);
        const { data } = await q;
        if (cancelled) return;

        const latestByStudent: Record<string, any> = {};
        for (const r of data ?? []) {
          if (r.student_id && !latestByStudent[r.student_id]) {
            latestByStudent[r.student_id] = r;
          }
        }

        let detectedT1Max = 20;
        let detectedT2Max = 20;
        let detectedExMax = 60;
        const nextRows: Record<string, RowDraft> = {};

        for (const stu of students) {
          const existing = latestByStudent[stu.id] ?? null;
          const em = existing?.engagement_metrics ?? {};
          const storedPapers = existing ? hostPapersFromMetrics(em) : emptyHostPaperMarks();
          if (storedPapers.first_test?.max) detectedT1Max = storedPapers.first_test.max;
          if (storedPapers.second_test?.max) detectedT2Max = storedPapers.second_test.max;
          if (storedPapers.examination?.max) detectedExMax = storedPapers.examination.max;

          let t1 = storedPapers.first_test ? String(storedPapers.first_test.earned) : '';
          const t2 = storedPapers.second_test ? String(storedPapers.second_test.earned) : '';
          let exam = storedPapers.examination ? String(storedPapers.examination.earned) : '';

          if (!t1 && !t2 && !exam && existing && scoreAuthority !== 'host_school') {
            if (!isUnsetScore(em.assessment_score)) {
              t1 = String(Math.round((Number(em.assessment_score) * detectedT1Max) / 100));
            }
            if (!isUnsetScore(existing.theory_score)) {
              exam = String(Math.round((Number(existing.theory_score) * detectedExMax) / 100));
            }
          }

          nextRows[stu.id] = {
            t1,
            t2,
            exam,
            dirty: false,
            existingReport: existing,
          };
        }

        setT1Max(detectedT1Max);
        setT2Max(detectedT2Max);
        setExMax(detectedExMax);
        setRowsById(nextRows);
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    };
    void loadExisting();
    return () => {
      cancelled = true;
    };
  }, [studentIdsKey, sessionConfig.report_term, sessionConfig.report_period, sessionConfig.course_id, scoreAuthority]);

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

  const computeRowPreview = (draft: RowDraft | undefined) => {
    if (!draft) return { papers: emptyHostPaperMarks(), recorded: [], overall: null as number | null, grade: null as string | null, displayTotal: '—', testPct: null as number | null, examPct: null as number | null };
    const papers: HostPaperMarks = {
      first_test: draft.t1.trim() !== '' ? markFromEarned(Number(draft.t1), t1Max) : null,
      second_test: draft.t2.trim() !== '' ? markFromEarned(Number(draft.t2), t2Max) : null,
      examination: draft.exam.trim() !== '' ? markFromEarned(Number(draft.exam), exMax) : null,
    };
    const recorded = inferRecordedHostPapers(papers);
    if (recorded.length === 0) {
      return { papers, recorded, overall: null, grade: null, displayTotal: '—', testPct: null, examPct: null };
    }

    if (scoreAuthority === 'host_school') {
      const total = hostSchoolTotal(papers, recorded);
      const pct = total?.percent ?? null;
      return {
        papers,
        recorded,
        overall: pct,
        grade: pct != null ? getWAECGrade(pct).code : null,
        displayTotal: total ? formatHostMark(total) : '—',
        testPct: null,
        examPct: null,
      };
    }

    const tEarned = (papers.first_test?.earned ?? 0) + (papers.second_test?.earned ?? 0);
    const tMax = (papers.first_test ? papers.first_test.max : 0) + (papers.second_test ? papers.second_test.max : 0);
    const testPct = tMax > 0 ? Math.round((tEarned / tMax) * 100) : null;
    const examPct = papers.examination ? papers.examination.percent : null;
    const existing = draft.existingReport;
    const existingEm = existing?.engagement_metrics ?? {};
    const derived = deriveProgressReportResult(
      {
        theory_score: examPct,
        practical_score: parseOptionalScore(existing?.practical_score),
        attendance_score: parseOptionalScore(existing?.attendance_score),
        participation_score: parseOptionalScore(existing?.participation_score),
        engagement_metrics: {
          classwork_score: parseOptionalScore(existingEm.classwork_score),
          assessment_score: testPct,
        },
      },
      weights,
    );
    return {
      papers,
      recorded,
      overall: derived.overallScore,
      grade: derived.overallGrade,
      displayTotal: `${derived.overallScore}/100`,
      testPct,
      examPct,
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

  const focusNextRowInput = (currentRowIdx: number, colName: 't1' | 't2' | 'exam') => {
    for (let next = currentRowIdx + 1; next < students.length; next += 1) {
      const el = document.querySelector<HTMLInputElement>(
        `input[data-qrow="${next}"][data-qcol="${colName}"]:not(:disabled)`,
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

    setBatchBusy(publish ? 'publish' : 'save');
    setTableError('');
    const publishedIds: string[] = [];
    const draftedIds: string[] = [];
    let failCount = 0;
    let firstError = '';

    for (let i = 0; i < targets.length; i += 1) {
      const stu = targets[i];
      const draft = rowsById[stu.id];
      const preview = computeRowPreview(draft);
      if (!draft || preview.overall === null || !preview.grade) continue;

      setProgressText(`${publish ? 'Publishing' : 'Saving'} ${i + 1} of ${targets.length} (${stu.full_name || 'Student'})…`);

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

      const resolvedStrengths = String(draft.importedRemark || existing?.key_strengths || '').trim() || smartRemarks.keyStrengths;
      const resolvedGrowth = String(existing?.areas_for_growth || '').trim() || smartRemarks.areasForGrowth;
      const sectionClass = stu.section_class || sessionConfig.section_class || existing?.section_class || null;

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
        practical_score: parseOptionalScore(existing?.practical_score),
        attendance_score: parseOptionalScore(existing?.attendance_score),
        participation_score: parseOptionalScore(existing?.participation_score),
        participation_grade:
          existing?.participation_grade ||
          (preview.overall >= 85 ? 'Active Learner' : preview.overall >= 70 ? 'Improving Steadily' : preview.overall >= 50 ? 'Needs Encouragement' : 'Needs Support'),
        projects_grade:
          existing?.projects_grade ||
          (preview.overall >= 85 ? 'Strong Deliverables' : preview.overall >= 70 ? 'Projects Complete' : preview.overall >= 50 ? 'Partially Submitted' : 'Needs Improvement'),
        homework_grade:
          existing?.homework_grade ||
          (preview.overall >= 85 ? 'Always Submitted' : preview.overall >= 70 ? 'Above Average' : preview.overall >= 50 ? 'Partially Complete' : 'Needs Catch-up'),
        overall_grade: preview.grade,
        overall_score: preview.overall,
        key_strengths: resolvedStrengths,
        areas_for_growth: resolvedGrowth,
        has_certificate: preview.overall >= 45,
        certificate_text:
          preview.overall >= 45
            ? `This document officially recognizes that ${stu.full_name || 'the student'} has successfully completed the intensive study programme in ${sessionConfig.course_name}.`
            : null,
        course_completed: preview.overall >= 45 ? `Completed — ${sessionConfig.report_term}` : null,
        proficiency_level: preview.overall >= 80 ? 'advanced' : preview.overall >= 50 ? 'intermediate' : 'beginner',
        photo_url: existing?.photo_url || null,
        school_section: sessionConfig.school_section || 'school',
        show_payment_notice: sessionConfig.show_payment_notice,
        engagement_metrics: {
          ...existingEm,
          classwork_score: parseOptionalScore(existingEm.classwork_score),
          assessment_score: scoreAuthority === 'host_school' ? null : preview.testPct,
          score_authority: scoreAuthority,
          programme_standing: scoreAuthority === 'host_school' ? 'compulsory' : 'optional',
          ...(scoreAuthority === 'host_school'
            ? hostAssessmentMetricFields(preview.papers, preview.recorded)
            : {}),
        },
        existing_id: existing?.id ?? null,
        expected_updated_at: existing?.updated_at ?? null,
        allow_backfill: isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period),
      };

      try {
        const res = await fetch('/api/progress-reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          failCount += 1;
          if (!firstError) firstError = json.error || `Could not save ${stu.full_name}`;
          continue;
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
            continue;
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
    }

    setBatchBusy(null);
    setProgressText('');
    if (firstError) setTableError(`${firstError}${failCount > 1 ? ` (+${failCount - 1} more)` : ''}`);

    const summary = publish
      ? `Published ${publishedIds.length} report${publishedIds.length === 1 ? '' : 's'}${draftedIds.length > 0 ? ` (${draftedIds.length} saved as draft)` : ''}!`
      : `Saved ${draftedIds.length} draft report${draftedIds.length === 1 ? '' : 's'}!`;
    if (publishedIds.length > 0 || draftedIds.length > 0) {
      onBatchSaved({ publishedIds, draftedIds, message: summary });
    }
  };

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-primary/30 bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-3 py-2.5">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-foreground">
            Quick Class Score Sheet · {students.length} Learners
          </p>
          <p className="text-[11px] text-muted-foreground">
            Type 1st Test, 2nd Test, or Exam — leave unused columns blank! Press <strong>Enter</strong> to jump down to the next student.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 font-bold text-muted-foreground">
            1st Max:
            <input
              type="text"
              inputMode="numeric"
              aria-label="First Test maximum score"
              value={String(t1Max)}
              onChange={(e) => setT1Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
              className="w-9 rounded border border-border bg-background text-center text-xs font-black text-foreground"
            />
          </label>
          <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 font-bold text-muted-foreground">
            2nd Max:
            <input
              type="text"
              inputMode="numeric"
              aria-label="Second Test maximum score"
              value={String(t2Max)}
              onChange={(e) => setT2Max(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 20))}
              className="w-9 rounded border border-border bg-background text-center text-xs font-black text-foreground"
            />
          </label>
          <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 font-bold text-muted-foreground">
            Exam Max:
            <input
              type="text"
              inputMode="numeric"
              aria-label="Examination maximum score"
              value={String(exMax)}
              onChange={(e) => setExMax(Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 60))}
              className="w-10 rounded border border-border bg-background text-center text-xs font-black text-foreground"
            />
          </label>
        </div>
      </div>

      {tableError && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
          {tableError}
        </div>
      )}

      {loadingExisting ? (
        <div className="py-8 text-center text-xs font-semibold text-muted-foreground">
          Loading class scores…
        </div>
      ) : (
        <div className="max-h-[440px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur">
              <tr>
                <th className="w-8 px-2.5 py-2 text-center font-black text-muted-foreground">#</th>
                <th className="px-2.5 py-2 font-black text-foreground">Student</th>
                <th className="w-24 px-2 py-2 text-center font-black text-foreground">1st Test (/{t1Max})</th>
                <th className="w-24 px-2 py-2 text-center font-black text-foreground">2nd Test (/{t2Max})</th>
                <th className="w-24 px-2 py-2 text-center font-black text-foreground">Exam (/{exMax})</th>
                <th className="w-32 px-2.5 py-2 text-center font-black text-foreground">Total &amp; Grade</th>
                <th className="w-28 px-2.5 py-2 text-right font-black text-foreground">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {students.map((stu, rowIdx) => {
                const draft = rowsById[stu.id];
                const locked = Boolean(draft?.existingReport?.is_published);
                const preview = computeRowPreview(draft);
                return (
                  <tr key={stu.id} className={locked ? 'bg-emerald-500/[0.04]' : draft?.dirty ? 'bg-primary/[0.04]' : 'hover:bg-muted/30'}>
                    <td className="px-2.5 py-1.5 text-center font-mono text-[11px] text-muted-foreground">{rowIdx + 1}</td>
                    <td className="px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(stu)}
                        className="text-left font-bold text-foreground hover:text-primary hover:underline"
                      >
                        {stu.full_name || 'Unnamed'}
                      </button>
                    </td>
                    {(['t1', 't2', 'exam'] as const).map((col) => {
                      const maxForCol = col === 't1' ? t1Max : col === 't2' ? t2Max : exMax;
                      const colLabel = col === 't1' ? '1st Test' : col === 't2' ? '2nd Test' : 'Exam';
                      return (
                        <td key={col} className="px-2 py-1.5 text-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            data-qrow={rowIdx}
                            data-qcol={col}
                            disabled={locked || Boolean(batchBusy)}
                            aria-label={`${stu.full_name || 'Student'} ${colLabel} out of ${maxForCol}`}
                            value={draft ? draft[col] : ''}
                            placeholder="—"
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9]/g, '');
                              const clamped = raw === '' ? '' : String(Math.min(maxForCol, parseInt(raw, 10) || 0));
                              setRowsById((prev) => ({
                                ...prev,
                                [stu.id]: {
                                  ...(prev[stu.id] ?? { t1: '', t2: '', exam: '', dirty: true, existingReport: null }),
                                  [col]: clamped,
                                  dirty: true,
                                },
                              }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'ArrowDown') {
                                e.preventDefault();
                                focusNextRowInput(rowIdx, col);
                              }
                            }}
                            className="h-8 w-16 rounded-lg border border-border bg-background text-center text-xs font-black text-foreground focus:border-primary focus:outline-none disabled:opacity-50 tabular-nums"
                          />
                        </td>
                      );
                    })}
                    <td className="px-2.5 py-1.5 text-center font-black tabular-nums">
                      {locked ? (
                        <span className="text-emerald-700 dark:text-emerald-300">
                          {draft?.existingReport?.overall_score ?? preview.overall ?? '—'}% · {draft?.existingReport?.overall_grade ?? preview.grade ?? '—'}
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
                      {locked ? (
                        <span className="inline-block rounded border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                          Published
                        </span>
                      ) : draft?.dirty ? (
                        <span className="inline-block rounded border border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] font-black uppercase text-primary">
                          Edited
                        </span>
                      ) : draft?.existingReport?.id ? (
                        <span className="inline-block rounded border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800 dark:text-amber-300">
                          Draft
                        </span>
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
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/25 px-3 py-2.5">
        <span className="text-xs font-semibold text-muted-foreground">
          {progressText || `${actionableStudents.length} unsaved · ${publishableStudents.length} ready to publish (smart remarks auto-included)`}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(batchBusy) || actionableStudents.length === 0}
            onClick={() => void runBatchSave(false)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-black text-foreground hover:bg-muted disabled:opacity-50"
          >
            {batchBusy === 'save' ? 'Saving…' : `Save Drafts (${actionableStudents.length})`}
          </button>
          <button
            type="button"
            disabled={Boolean(batchBusy) || publishableStudents.length === 0}
            onClick={() => void runBatchSave(true)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 text-xs font-black text-white shadow-sm disabled:opacity-50"
          >
            {batchBusy === 'publish' ? 'Publishing…' : `Save & Publish All (${publishableStudents.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
