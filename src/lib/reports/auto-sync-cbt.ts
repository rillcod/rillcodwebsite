import {
  hostAssessmentKindFromExam,
  hostAssessmentMetricFields,
  hostMaxFromExam,
  hostPapersFromMetrics,
  hostSchoolTotal,
  inferRecordedHostPapers,
  markFromPercent,
  mergeHostPaperMarks,
  mergeHostSchoolMetrics,
  parsePaperMarkAnswers,
  SUGGESTED_HOST_PAPER_MAX,
  type HostAssessmentKind,
} from '@/lib/academic/host-marks';
import { getWAECGrade } from '@/lib/grading';

export interface AutoSyncCbtInput {
  studentId: string;
  examRow: {
    id?: string | null;
    title?: string | null;
    class_id?: string | null;
    course_id?: string | null;
    school_id?: string | null;
    term_id?: string | null;
    metadata?: unknown;
  };
  scorePercent: number;
  answers?: unknown;
}

export interface AutoSyncCbtResult {
  action: 'created' | 'updated' | 'skipped';
  reason?: string;
  paperKind?: HostAssessmentKind;
}

/**
 * Automatically sync a completed or regraded CBT exam score into the student's
 * unpublished draft progress report.
 *
 * Safety invariants:
 * - NEVER modifies a published report (is_published === true).
 * - NEVER overwrites a paper that the teacher already manually recorded on a manual draft.
 * - Uses the exact same host-paper math (hostSchoolTotal + getWAECGrade) as Result Builder.
 */
export async function syncCbtScoreToDraftReport(
  admin: any,
  input: AutoSyncCbtInput,
): Promise<AutoSyncCbtResult> {
  const { studentId, examRow, scorePercent, answers } = input;
  if (!studentId || !Number.isFinite(scorePercent)) {
    return { action: 'skipped', reason: 'invalid_input' };
  }

  const kind: HostAssessmentKind = hostAssessmentKindFromExam(examRow) ?? 'examination';
  const examMax = hostMaxFromExam({ metadata: examRow.metadata }) ?? SUGGESTED_HOST_PAPER_MAX[kind];
  const fromPaper = parsePaperMarkAnswers(answers);
  const newMark = fromPaper ?? markFromPercent(scorePercent, examMax);
  if (!newMark) return { action: 'skipped', reason: 'invalid_mark' };

  // 1. Load student + active term context
  const [{ data: student }, { data: termRow }] = await Promise.all([
    admin
      .from('portal_users')
      .select('id, full_name, school_id, school_name, class_id, section_class')
      .eq('id', studentId)
      .maybeSingle(),
    examRow.term_id
      ? admin
          .from('academic_terms')
          .select('id, academic_year, term_label')
          .eq('id', examRow.term_id)
          .maybeSingle()
      : admin
          .from('academic_terms')
          .select('id, academic_year, term_label')
          .eq('is_current', true)
          .limit(1)
          .maybeSingle(),
  ]);

  if (!student) return { action: 'skipped', reason: 'student_not_found' };

  const reportTerm = termRow?.term_label || 'First Term';
  const reportPeriod = termRow?.academic_year || `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`;
  // An exam made for a class carries the class's course when it was not given its own.
  let targetCourseId = examRow.course_id || null;
  const examClassId = examRow.class_id || student.class_id || null;
  if (!targetCourseId && examClassId) {
    const { data: classRow } = await admin
      .from('classes')
      .select('current_course_id')
      .eq('id', examClassId)
      .maybeSingle();
    targetCourseId = classRow?.current_course_id || null;
  }

  // 2. Find existing progress report for this student + term + period (+ course if set)
  let reportQuery = admin
    .from('student_progress_reports')
    .select('id, is_published, calculation_mode, course_id, course_name, engagement_metrics, theory_score, practical_score, attendance_score, participation_score, overall_score')
    .eq('student_id', studentId)
    .eq('report_term', reportTerm)
    .eq('report_period', reportPeriod);

  if (targetCourseId) {
    reportQuery = reportQuery.eq('course_id', targetCourseId);
  }

  const { data: existingList, error: existingError } = await reportQuery.limit(1);
  if (existingError) return { action: 'skipped', reason: existingError.message };
  const existing = Array.isArray(existingList) && existingList.length > 0 ? existingList[0] : null;

  // Never touch published reports
  if (existing?.is_published) {
    return { action: 'skipped', reason: 'already_published', paperKind: kind };
  }

  const existingMetrics = (existing?.engagement_metrics && typeof existing.engagement_metrics === 'object'
    ? existing.engagement_metrics
    : {}) as Record<string, unknown>;
  const existingPapers = hostPapersFromMetrics(existingMetrics);

  // Never overwrite a manually entered paper on a manual-mode draft
  if (existing?.calculation_mode === 'manual' && existingPapers[kind] != null) {
    return { action: 'skipped', reason: 'manual_override_preserved', paperKind: kind };
  }

  // Respect teacher's existing max for this paper if already configured on the draft
  const existingPaperMax = existingPapers[kind]?.max;
  const scaledMark = existingPaperMax && existingPaperMax !== newMark.max
    ? (markFromPercent(newMark.percent, existingPaperMax) ?? newMark)
    : newMark;

  const incomingPapers = {
    first_test: kind === 'first_test' ? scaledMark : null,
    second_test: kind === 'second_test' ? scaledMark : null,
    examination: kind === 'examination' ? scaledMark : null,
  };

  // Incoming CBT mark updates this specific paper; other papers stay untouched
  const mergedPapers = mergeHostPaperMarks(existingPapers, incomingPapers);
  const activePapers = inferRecordedHostPapers(mergedPapers);
  const total = hostSchoolTotal(mergedPapers, activePapers);
  const overall = total?.percent ?? Math.round(scorePercent);
  const waec = getWAECGrade(overall);

  const nextMetrics = {
    ...mergeHostSchoolMetrics(existingMetrics, hostAssessmentMetricFields(mergedPapers)),
    active_papers: activePapers,
    last_cbt_sync_at: new Date().toISOString(),
    last_cbt_exam_id: examRow.id || null,
  };

  if (existing?.id) {
    const { error } = await admin
      .from('student_progress_reports')
      .update({
        theory_score: mergedPapers.examination?.percent ?? existing.theory_score ?? overall,
        overall_score: overall,
        overall_grade: waec.code,
        engagement_metrics: nextMetrics,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('is_published', false);

    if (error) return { action: 'skipped', reason: error.message, paperKind: kind };
    return { action: 'updated', paperKind: kind };
  }

  // Without a course the report would sit beside the real one, so the teacher's sheet picks the mark up instead.
  if (!targetCourseId) return { action: 'skipped', reason: 'no_course', paperKind: kind };

  // Create a clean unpublished draft report so it's ready and waiting in Result Builder
  const { data: courseRow } = await admin
    .from('courses')
    .select('title')
    .eq('id', targetCourseId)
    .maybeSingle();
  if (!courseRow?.title) return { action: 'skipped', reason: 'no_course', paperKind: kind };

  const { error: insertErr } = await admin
    .from('student_progress_reports')
    .insert({
      student_id: studentId,
      student_name: student.full_name || 'Student',
      school_id: student.school_id || examRow.school_id || null,
      school_name: student.school_name || null,
      class_id: examClassId,
      section_class: student.section_class || null,
      course_id: targetCourseId,
      course_name: courseRow.title,
      report_term: reportTerm,
      report_period: reportPeriod,
      theory_score: mergedPapers.examination?.percent ?? overall,
      overall_score: overall,
      overall_grade: waec.code,
      calculation_mode: 'automatic',
      is_published: false,
      engagement_metrics: nextMetrics,
    });

  if (insertErr) return { action: 'skipped', reason: insertErr.message, paperKind: kind };
  return { action: 'created', paperKind: kind };
}
