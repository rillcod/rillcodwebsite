'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { LearningPathCard } from '@/components/progression/LearningPathCard';
import {
  SchoolAlignedCurriculumRoadmap,
  type CalendarChildOption,
} from '@/components/curriculum/SchoolAlignedCurriculumRoadmap';
import { exportCurriculumToPdf } from '@/lib/curriculum/export-curriculum-pdf';
import type {
  CanonicalAcademicTermRow,
  SchoolDeliveryTiming,
} from '@/lib/curriculum/school-calendar-alignment';
import { fetchJsonWithTimeout } from '@/lib/async-timeout';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import {
  ArrowDownTrayIcon,
  BookOpenIcon,
  CheckCircleIcon,
} from '@/lib/icons';

type ChildOption = { id: string; full_name: string; user_id: string | null };
type PathItem = {
  enrollment_id: string;
  student_id: string;
  course_title: string;
  program_name: string;
  term_label: string;
  current_term: number;
  current_week: number;
  completion_pct: number;
  assignments_completed?: number;
  assignments_total?: number;
  latest_report?: {
    overall_grade: string | null;
    is_published: boolean | null;
  } | null;
  is_current_class_course?: boolean | null;
  last_topic: string | null;
  enrollment_status: string;
  status_summary: string;
  visibility_mode?: 'full' | 'milestone';
};

function ParentPathProgressWorkspace() {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const requestedChildId = searchParams.get('child_id') || '';
  const canView = profile?.role === 'parent';

  const [loading, setLoading] = useState(true);
  const [children, setChildren] = useState<ChildOption[]>([]);
  const [selectedChildId, setSelectedChildId] = useState(requestedChildId);
  const [paths, setPaths] = useState<PathItem[]>([]);
  const [curricula, setCurricula] = useState<any[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const [calendarCtx, setCalendarCtx] = useState<{
    children: CalendarChildOption[];
    selectedSchoolId: string | null;
    selectedSchoolName: string | null;
    academicSession: string;
    termCalendar: Record<string, unknown> | null;
    academicTerms: CanonicalAcademicTermRow[];
    schedule: SchoolDeliveryTiming | null;
  } | null>(null);

  const load = useCallback(async (childId?: string) => {
    setLoading(true);
    try {
      const qs = childId ? `?child_id=${encodeURIComponent(childId)}` : '';
      const [json, currJson] = await Promise.all([
        fetchJsonWithTimeout(
          `/api/progression/path-view${qs}`,
          { data: { children: [], paths: [] } },
          'parent path progress',
        ),
        fetchJsonWithTimeout(
          '/api/curricula',
          { data: [] },
          'parent curricula',
        ),
      ]);

      const c = (json.data?.children ?? []) as ChildOption[];
      const nextCurrs = (currJson.data ?? []) as any[];
      setChildren(c);
      setCurricula(nextCurrs);

      const activeStudentRow = c.find((row) => row.id === childId) ?? c[0] ?? null;
      let resolvedPaths = (json.data?.paths ?? []) as PathItem[];

      if (!childId && activeStudentRow) {
        setSelectedChildId(activeStudentRow.id);
        const j2 = await fetchJsonWithTimeout(
          `/api/progression/path-view?child_id=${encodeURIComponent(activeStudentRow.id)}`,
          { data: { paths: [] } },
          'parent selected child path progress',
        );
        resolvedPaths = (j2.data?.paths ?? []) as PathItem[];
      }
      setPaths(resolvedPaths);

      // Sync school calendar for the chosen child's portal user_id
      const calQs = activeStudentRow?.user_id
        ? `?child_id=${encodeURIComponent(activeStudentRow.user_id)}`
        : '';
      const calJson = await fetchJsonWithTimeout<{
        data: {
          children?: CalendarChildOption[];
          selectedSchoolId?: string | null;
          selectedSchoolName?: string | null;
          academicSession?: string;
          termCalendar?: Record<string, unknown> | null;
          academicTerms?: CanonicalAcademicTermRow[];
          schedule?: SchoolDeliveryTiming | null;
        } | null;
      }>(
        `/api/curricula/school-calendar${calQs}`,
        { data: null },
        'parent school calendar',
      );
      if (calJson.data) {
        setCalendarCtx({
          children: calJson.data.children ?? [],
          selectedSchoolId: calJson.data.selectedSchoolId ?? null,
          selectedSchoolName: calJson.data.selectedSchoolName ?? null,
          academicSession: calJson.data.academicSession || '2025/2026',
          termCalendar: calJson.data.termCalendar ?? null,
          academicTerms: calJson.data.academicTerms ?? [],
          schedule: calJson.data.schedule ?? null,
        });
        const matchedCalChild = activeStudentRow?.user_id
          ? (calJson.data.children ?? []).find(
              (ch: CalendarChildOption) => ch.id === activeStudentRow?.user_id,
            )
          : (calJson.data.children ?? [])[0];
        if (matchedCalChild?.current_course_id) {
          setSelectedCourseId(matchedCalChild.current_course_id);
        } else if (nextCurrs[0]?.course_id) {
          setSelectedCourseId((prev) => prev || nextCurrs[0].course_id);
        }
      } else if (nextCurrs[0]?.course_id) {
        setSelectedCourseId((prev) => prev || nextCurrs[0].course_id);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canView) return;
    void load(requestedChildId || undefined);
  }, [canView, requestedChildId, load]);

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
    return <div className="p-6 text-sm text-muted-foreground">Loading child path &amp; curriculum…</div>;
  }
  if (!canView) {
    return <div className="p-6 text-sm text-muted-foreground">Parent access required.</div>;
  }

  return (
    <div className={`max-w-5xl mx-auto p-4 sm:p-6 space-y-5 mobile-page-root ${MOBILE_PAGE_BOTTOM}`}>
      {/* Unified Child Selector + Course Curriculum Controls */}
      <section className="rounded-3xl border border-border/80 bg-card/90 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-foreground">
              Child Learning Path &amp; Full Curriculum
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Track weekly classroom progress alongside your child&apos;s complete multi-term curriculum aligned to their school calendar.
            </p>
          </div>

          {activeCurriculum && (
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-black uppercase tracking-wider text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <ArrowDownTrayIcon className="h-4 w-4" />
              {exportingPdf ? 'Exporting…' : 'Download PDF'}
            </button>
          )}
        </div>

        {(children.length > 0 || courseOptions.length > 1) && (
          <div className="grid gap-3 sm:grid-cols-2 pt-3 border-t border-border">
            {children.length > 0 && (
              <label className="text-xs font-bold text-foreground">
                Child
                <select
                  aria-label="Select child"
                  value={selectedChildId}
                  onChange={(e) => {
                    setSelectedChildId(e.target.value);
                    void load(e.target.value);
                  }}
                  className="mt-1 min-h-11 w-full px-3 py-2 bg-background border border-border rounded-xl text-sm font-normal"
                >
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {courseOptions.length > 1 && (
              <label className="text-xs font-bold text-foreground">
                Course curriculum
                <select
                  aria-label="Select course curriculum"
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="mt-1 min-h-11 w-full px-3 py-2 bg-background border border-border rounded-xl text-sm font-normal"
                >
                  {courseOptions.map((opt) => (
                    <option key={opt.courseId} value={opt.courseId}>
                      {opt.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </section>

      {/* Progress Cards */}
      {paths.length > 0 && (
        <section className="space-y-3" aria-label="Child progress summary">
          {paths.map((p) => (
            <LearningPathCard key={p.enrollment_id} path={p} />
          ))}
        </section>
      )}

      {/* Full Multi-Year, School-Calendar-Aligned Curriculum */}
      {activeCurriculum ? (
        <section className="space-y-4">
          {(activeCurriculum.content?.overview ||
            (activeCurriculum.content?.learning_outcomes?.length ?? 0) > 0) && (
            <details className="group rounded-2xl border border-border bg-card overflow-hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-black text-foreground hover:bg-muted/20 [&::-webkit-details-marker]:hidden">
                <span>
                  About {activeCurriculum.courses?.title || activeCurriculum.content?.course_title || 'this course'} &amp; learning outcomes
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
            No active curriculum path found for this child yet.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export default function ParentPathProgressPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading child path &amp; curriculum…</div>}>
      <ParentPathProgressWorkspace />
    </Suspense>
  );
}
