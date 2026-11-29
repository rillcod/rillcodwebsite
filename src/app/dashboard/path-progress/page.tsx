'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { LearningPathCard } from '@/components/progression/LearningPathCard';
import { SchoolAlignedCurriculumRoadmap } from '@/components/curriculum/SchoolAlignedCurriculumRoadmap';
import { exportCurriculumToPdf } from '@/lib/curriculum/export-curriculum-pdf';
import type {
  CanonicalAcademicTermRow,
  SchoolDeliveryTiming,
} from '@/lib/curriculum/school-calendar-alignment';
import { fetchJsonWithTimeout } from '@/lib/async-timeout';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  BookOpenIcon,
  CheckCircleIcon,
} from '@/lib/icons';

type PathItem = {
  enrollment_id: string;
  course_title: string;
  program_name: string;
  enrollment_status: string;
  term_label: string;
  current_term: number;
  current_week: number;
  completed_weeks: number;
  total_weeks: number;
  completion_pct: number;
  assignments_completed?: number;
  assignments_total?: number;
  assignment_completion_pct?: number;
  latest_report?: {
    overall_grade: string | null;
    overall_score: number | null;
    is_published: boolean | null;
    report_term: string | null;
    report_period: string | null;
  } | null;
  is_current_class_course?: boolean | null;
  last_topic: string | null;
  status_summary: string;
  term_statuses: Array<{ key: string; status: string }>;
  visibility_mode?: 'full' | 'milestone';
  can_view_full?: boolean;
};

export default function StudentPathProgressPage() {
  const { profile, loading: authLoading } = useAuth();
  const canView = profile?.role === 'student';
  const [loading, setLoading] = useState(true);
  const [paths, setPaths] = useState<PathItem[]>([]);
  const [curricula, setCurricula] = useState<any[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [calendarCtx, setCalendarCtx] = useState<{
    selectedSchoolId: string | null;
    selectedSchoolName: string | null;
    academicSession: string;
    termCalendar: Record<string, unknown> | null;
    academicTerms: CanonicalAcademicTermRow[];
    schedule: SchoolDeliveryTiming | null;
  } | null>(null);

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [pathJson, currJson, calJson] = await Promise.all([
          fetchJsonWithTimeout(
            '/api/progression/path-view',
            { data: { paths: [] } },
            'student path progress',
          ),
          fetchJsonWithTimeout(
            '/api/curricula',
            { data: [] },
            'student curricula',
          ),
          fetchJsonWithTimeout<{
            data: {
              selectedSchoolId?: string | null;
              selectedSchoolName?: string | null;
              academicSession?: string;
              termCalendar?: Record<string, unknown> | null;
              academicTerms?: CanonicalAcademicTermRow[];
              schedule?: SchoolDeliveryTiming | null;
            } | null;
          }>(
            '/api/curricula/school-calendar',
            { data: null },
            'student school calendar',
          ),
        ]);
        if (cancelled) return;
        const nextPaths = (pathJson.data?.paths ?? []) as PathItem[];
        const nextCurrs = (currJson.data ?? []) as any[];
        setPaths(nextPaths);
        setCurricula(nextCurrs);
        if (calJson.data) {
          setCalendarCtx({
            selectedSchoolId: calJson.data.selectedSchoolId ?? null,
            selectedSchoolName: calJson.data.selectedSchoolName ?? null,
            academicSession: calJson.data.academicSession || '2025/2026',
            termCalendar: calJson.data.termCalendar ?? null,
            academicTerms: calJson.data.academicTerms ?? [],
            schedule: calJson.data.schedule ?? null,
          });
        }
        if (nextCurrs[0]?.course_id) {
          const currentPathTitle = nextPaths.find((p) => p.is_current_class_course)?.course_title;
          const matchByTitle = currentPathTitle
            ? nextCurrs.find(
                (c) =>
                  String(c.courses?.title || c.content?.course_title || '')
                    .toLowerCase() === currentPathTitle.toLowerCase(),
              )
            : null;
          setSelectedCourseId(matchByTitle?.course_id || nextCurrs[0].course_id);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canView]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, { courseId: string; title: string }>();
    for (const c of curricula) {
      if (!c?.course_id || map.has(c.course_id)) continue;
      map.set(c.course_id, {
        courseId: c.course_id,
        title: c.courses?.title || c.content?.course_title || 'Course Curriculum',
      });
    }
    return Array.from(map.values());
  }, [curricula]);

  const activeCurriculum = useMemo(() => {
    const matching = selectedCourseId
      ? curricula.filter((c) => c.course_id === selectedCourseId)
      : curricula;
    if (matching.length === 0) return null;
    if (calendarCtx?.selectedSchoolId) {
      const schoolRow = matching.find((c) => c.school_id === calendarCtx.selectedSchoolId);
      if (schoolRow) return schoolRow;
    }
    return matching.find((c) => !c.school_id) ?? matching[0];
  }, [curricula, selectedCourseId, calendarCtx?.selectedSchoolId]);

  const handleDownloadPdf = useCallback(async () => {
    if (!activeCurriculum?.content) return;
    setExportingPdf(true);
    try {
      await exportCurriculumToPdf({
        content: activeCurriculum.content,
        courseTitle:
          activeCurriculum.courses?.title || activeCurriculum.content.course_title,
        schoolName:
          activeCurriculum.schools?.name || calendarCtx?.selectedSchoolName,
        version: activeCurriculum.version ?? 1,
        audienceIsLearner: true,
      });
    } finally {
      setExportingPdf(false);
    }
  }, [activeCurriculum, calendarCtx?.selectedSchoolName]);

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] p-6">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!canView) {
    return <div className="p-6 text-sm text-muted-foreground">Student access required.</div>;
  }

  return (
    <div className={`max-w-5xl mx-auto p-4 sm:p-6 space-y-5 mobile-page-root ${MOBILE_PAGE_BOTTOM}`}>
      {/* Compact Header */}
      <section className="rounded-3xl border border-border/80 bg-card/90 p-5 sm:p-6 shadow-sm space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Link
              href="/dashboard/learning"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline mb-2"
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              Back to Learning Center
            </Link>
            <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
              My Learning Path &amp; Full Curriculum
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Your complete multi-term course roadmap aligned to your school&apos;s academic calendar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {courseOptions.length > 1 && (
              <select
                aria-label="Select course curriculum"
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground"
              >
                {courseOptions.map((opt) => (
                  <option key={opt.courseId} value={opt.courseId}>
                    {opt.title}
                  </option>
                ))}
              </select>
            )}

            {activeCurriculum && (
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black uppercase tracking-wider text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
                {exportingPdf ? 'Exporting…' : 'Download PDF'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live Progress Cards */}
      {paths.length > 0 && (
        <section className="space-y-3" aria-label="Active course progress">
          {paths.map((p) => (
            <LearningPathCard key={p.enrollment_id} path={p} showTermDetails />
          ))}
        </section>
      )}

      {/* Full Multi-Year, School-Calendar-Aligned Curriculum Scope */}
      {activeCurriculum ? (
        <section className="space-y-4">
          {(activeCurriculum.content?.overview ||
            (activeCurriculum.content?.learning_outcomes?.length ?? 0) > 0) && (
            <details className="group rounded-2xl border border-border bg-card overflow-hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-black text-foreground hover:bg-muted/20 [&::-webkit-details-marker]:hidden">
                <span>
                  About {activeCurriculum.courses?.title || activeCurriculum.content?.course_title || 'this course'} &amp; what you&apos;ll achieve
                </span>
                <span className="text-primary group-open:hidden">Show</span>
                <span className="hidden text-primary group-open:inline">Hide</span>
              </summary>
              <div className="border-t border-border p-4 space-y-3">
                {activeCurriculum.content.overview && (
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                    {activeCurriculum.content.overview}
                  </p>
                )}
                {activeCurriculum.content.learning_outcomes?.length > 0 && (
                  <ul className="grid gap-1.5 sm:grid-cols-2 text-xs sm:text-sm">
                    {activeCurriculum.content.learning_outcomes.map(
                      (outcome: string, i: number) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircleIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{outcome}</span>
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </div>
            </details>
          )}

          <SchoolAlignedCurriculumRoadmap
            content={activeCurriculum.content}
            academicSession={calendarCtx?.academicSession || '2025/2026'}
            termCalendar={calendarCtx?.termCalendar}
            academicTerms={calendarCtx?.academicTerms}
            schedule={calendarCtx?.schedule}
            schoolName={
              activeCurriculum.schools?.name || calendarCtx?.selectedSchoolName
            }
            selectedSchoolId={calendarCtx?.selectedSchoolId}
            audienceIsLearner
          />
        </section>
      ) : paths.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center space-y-2">
          <BookOpenIcon className="mx-auto h-9 w-9 text-muted-foreground/40" />
          <p className="text-sm font-bold text-foreground">
            Your course curriculum will appear here once assigned to your class.
          </p>
          <Link
            href="/dashboard/learning"
            className="inline-block text-xs font-black text-primary hover:underline"
          >
            Open Learning Center →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
