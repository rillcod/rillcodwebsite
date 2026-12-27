'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import {
  AcademicCapIcon,
  ArrowDownTrayIcon,
  BookOpenIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  SparklesIcon,
} from '@/lib/icons';
import { buildClassTeachingHref } from '@/lib/curriculum/href';
import {
  SchoolAlignedCurriculumRoadmap,
  type CalendarSchoolOption,
} from '@/components/curriculum/SchoolAlignedCurriculumRoadmap';
import {
  SyllabusPreview,
  type SyllabusContent,
} from '@/components/curriculum/SyllabusPreview';
import type {
  CanonicalAcademicTermRow,
  SchoolDeliveryTiming,
} from '@/lib/curriculum/school-calendar-alignment';
import { exportCurriculumToPdf } from '@/lib/curriculum/export-curriculum-pdf';

interface CourseItem {
  id: string;
  title: string;
  is_active?: boolean;
  program_id?: string | null;
}

interface ProgramItem {
  id: string;
  name: string;
  courses?: CourseItem[];
}

export default function OfficialCurriculumGuidePanel({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const isTeacher = profile?.role === 'teacher';

  const [programs, setPrograms] = useState<ProgramItem[]>([]);
  const [curricula, setCurricula] = useState<any[]>([]);
  const [classes, setClasses] = useState<
    Array<{ id: string; name: string; current_course_id?: string | null; program_id?: string | null; school_id?: string | null }>
  >([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>('');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string>('');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [viewTab, setViewTab] = useState<'roadmap' | 'weekly'>('roadmap');
  const [activeYear, setActiveYear] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  const [calendarCtx, setCalendarCtx] = useState<{
    schools: CalendarSchoolOption[];
    selectedSchoolId: string | null;
    selectedSchoolName: string | null;
    academicSession: string;
    termCalendar: Record<string, unknown> | null;
    academicTerms: CanonicalAcademicTermRow[];
    schedule: SchoolDeliveryTiming | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetch('/api/programs?is_active=true', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => ({ data: [] })),
      fetch('/api/curricula?copy=released', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => ({ data: [] })),
      fetch('/api/classes', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => ({ data: [] })),
    ])
      .then(([progJson, currJson, classJson]) => {
        if (cancelled) return;
        const progs = (progJson.data ?? []) as ProgramItem[];
        const currs = (currJson.data ?? []) as any[];
        const clsList = (classJson.data ?? []) as any[];
        setPrograms(progs);
        setCurricula(currs);
        setClasses(clsList);

        // Prefer a course actively taught by one of the user's classes, or one with a curriculum
        const classCourseIds = new Set(
          clsList.map((c) => c.current_course_id).filter(Boolean),
        );
        const currCourseIds = new Set(currs.map((c) => c.course_id).filter(Boolean));

        let chosenProg: ProgramItem | null = null;
        let chosenCourse: CourseItem | null = null;

        for (const p of progs) {
          const hit = (p.courses ?? []).find(
            (c) => c.is_active !== false && classCourseIds.has(c.id) && currCourseIds.has(c.id),
          );
          if (hit) {
            chosenProg = p;
            chosenCourse = hit;
            break;
          }
        }
        if (!chosenCourse) {
          for (const p of progs) {
            const hit = (p.courses ?? []).find(
              (c) => c.is_active !== false && currCourseIds.has(c.id),
            );
            if (hit) {
              chosenProg = p;
              chosenCourse = hit;
              break;
            }
          }
        }
        if (!chosenCourse && progs[0]) {
          chosenProg = progs[0];
          chosenCourse = (progs[0].courses ?? []).find((c) => c.is_active !== false) ?? null;
        }

        if (chosenProg) setSelectedProgramId(chosenProg.id);
        if (chosenCourse) setSelectedCourseId(chosenCourse.id);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (selectedSchoolId) params.set('school_id', selectedSchoolId);
    if (selectedCourseId) params.set('course_id', selectedCourseId);
    fetch(`/api/curricula/school-calendar?${params.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.data) return;
        const d = json.data;
        setCalendarCtx({
          schools: d.schools ?? [],
          selectedSchoolId: d.selectedSchoolId ?? null,
          selectedSchoolName: d.selectedSchoolName ?? null,
          academicSession: d.academicSession || '2025/2026',
          termCalendar: d.termCalendar ?? null,
          academicTerms: d.academicTerms ?? [],
          schedule: d.schedule ?? null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedSchoolId, selectedCourseId]);

  const activeProgram = useMemo(
    () => programs.find((p) => p.id === selectedProgramId) ?? programs[0] ?? null,
    [programs, selectedProgramId],
  );

  const programCourses = useMemo(
    () => (activeProgram?.courses ?? []).filter((c) => c.is_active !== false),
    [activeProgram],
  );

  const activeCourse = useMemo(
    () =>
      programCourses.find((c) => c.id === selectedCourseId) ??
      programCourses[0] ??
      null,
    [programCourses, selectedCourseId],
  );

  const courseCurricula = useMemo(() => {
    if (!activeCourse) return [];
    return curricula
      .filter((c) => c.course_id === activeCourse.id)
      .sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0));
  }, [curricula, activeCourse]);

  const activeCurriculum = useMemo(() => {
    if (courseCurricula.length === 0) return null;
    if (selectedCurriculumId) {
      const explicit = courseCurricula.find((c) => c.id === selectedCurriculumId);
      if (explicit) return explicit;
    }
    if (calendarCtx?.selectedSchoolId) {
      const schoolSpecific = courseCurricula.find(
        (c) => c.school_id === calendarCtx.selectedSchoolId,
      );
      if (schoolSpecific) return schoolSpecific;
    }
    return courseCurricula.find((c) => !c.school_id) ?? courseCurricula[0];
  }, [courseCurricula, selectedCurriculumId, calendarCtx?.selectedSchoolId]);

  const matchingClasses = useMemo(() => {
    if (!activeCourse) return classes.slice(0, 4);
    const exact = classes.filter((c) => c.current_course_id === activeCourse.id);
    if (exact.length > 0) return exact;
    const byProg = classes.filter(
      (c) => activeProgram && c.program_id === activeProgram.id,
    );
    return byProg.length > 0 ? byProg : classes.slice(0, 4);
  }, [classes, activeCourse, activeProgram]);

  const yearsAvailable = useMemo(() => {
    const terms = Array.isArray(activeCurriculum?.content?.terms)
      ? activeCurriculum.content.terms
      : [];
    const yrs = Array.from(
      new Set<number>(terms.map((t: any) => Number(t.year ?? 1) || 1)),
    ).sort((a, b) => a - b);
    return yrs.length > 0 ? yrs : [1];
  }, [activeCurriculum]);

  const handleDownloadPdf = useCallback(async () => {
    if (!activeCurriculum?.content) return;
    setExportingPdf(true);
    try {
      await exportCurriculumToPdf({
        content: activeCurriculum.content,
        courseTitle: activeCourse?.title || activeCurriculum.content.course_title,
        programName: activeProgram?.name,
        schoolName:
          activeCurriculum.schools?.name ||
          calendarCtx?.selectedSchoolName ||
          'Rillcod Partner School',
        version: activeCurriculum.version ?? 1,
        audienceIsLearner: false,
      });
    } finally {
      setExportingPdf(false);
    }
  }, [activeCurriculum, activeCourse, activeProgram, calendarCtx?.selectedSchoolName]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-4' : 'mx-auto max-w-6xl space-y-4 px-4 py-5'}>
      {/* Unified Course + View Mode + Class Delivery Handoff Card */}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">
              Official Curriculum &amp; School Calendar
            </p>
            <h2 className="mt-0.5 text-lg sm:text-xl font-black text-foreground">
              {activeCourse?.title || 'Select a course'}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              This is the released copy, the one classes are taught from.{isAdmin ? ' Changes you make in the builder show here after you release them.' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1">
              <button
                type="button"
                onClick={() => setViewTab('roadmap')}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition-colors ${
                  viewTab === 'roadmap'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Full Calendar Scope
              </button>
              <button
                type="button"
                onClick={() => setViewTab('weekly')}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition-colors ${
                  viewTab === 'weekly'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Lesson Guides
              </button>
            </div>

            {activeCurriculum && (
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3.5 py-2 text-xs font-bold text-foreground disabled:opacity-50"
              >
                <ArrowDownTrayIcon className="h-4 w-4 text-muted-foreground" />
                {exportingPdf ? 'Exporting…' : 'PDF'}
              </button>
            )}

            {isAdmin && activeCourse && (
              <Link
                href={`/dashboard/academic/build?course=${activeCourse.id}${activeProgram ? `&program=${activeProgram.id}` : ''}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-black uppercase tracking-wider text-primary-foreground hover:opacity-90"
              >
                <SparklesIcon className="h-3.5 w-3.5" />
                Edit in Builder
              </Link>
            )}
          </div>
        </div>

        {/* Selectors */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-3 border-t border-border">
          <label className="text-xs font-bold text-foreground">
            Programme
            <select
              value={activeProgram?.id ?? ''}
              onChange={(e) => {
                const pid = e.target.value;
                setSelectedProgramId(pid);
                const prog = programs.find((p) => p.id === pid);
                const firstCourse = (prog?.courses ?? []).find(
                  (c) => c.is_active !== false,
                );
                setSelectedCourseId(firstCourse?.id ?? '');
                setSelectedCurriculumId('');
              }}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal"
            >
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs font-bold text-foreground">
            Course
            <select
              value={activeCourse?.id ?? ''}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSelectedCurriculumId('');
              }}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal"
            >
              {programCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>

          {courseCurricula.length > 1 ? (
            <label className="text-xs font-bold text-foreground">
              Edition
              <select
                value={activeCurriculum?.id ?? ''}
                onChange={(e) => setSelectedCurriculumId(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal"
              >
                {courseCurricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.schools?.name || 'Official template'} · v{c.version ?? 1}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="flex flex-col justify-end">
              <p className="text-xs font-bold text-muted-foreground">Class handoff</p>
              {matchingClasses.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {matchingClasses.slice(0, 2).map((cls) => (
                    <Link
                      key={cls.id}
                      href={buildClassTeachingHref({
                        classId: cls.id,
                        courseId: activeCourse?.id,
                      })}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary/10 border border-primary/25 hover:bg-primary/15 px-3 py-2 text-xs font-black text-primary transition-colors"
                    >
                      <AcademicCapIcon className="h-4 w-4 shrink-0" />
                      <span className="truncate max-w-[160px]">
                        {isTeacher ? `Teach: ${cls.name}` : cls.name}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <Link
                  href="/dashboard/classes"
                  className="mt-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-bold text-foreground hover:border-primary/40"
                >
                  Open Classes →
                </Link>
              )}
            </div>
          )}
        </div>

        {courseCurricula.length > 1 && matchingClasses.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
            <span className="text-[11px] font-bold text-muted-foreground">
              Deliver in class:
            </span>
            {matchingClasses.slice(0, 5).map((cls) => (
              <Link
                key={cls.id}
                href={buildClassTeachingHref({
                  classId: cls.id,
                  courseId: activeCourse?.id,
                })}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/15"
              >
                <AcademicCapIcon className="h-3.5 w-3.5" />
                {cls.name}
              </Link>
            ))}
          </div>
        )}
      </section>

      {!activeCurriculum ? (
        <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center space-y-2">
          <BookOpenIcon className="mx-auto h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm font-bold text-foreground">
            No published curriculum for {activeCourse?.title || 'this course'} yet
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Once the Academic Office publishes the official edition for this course, every year, term, and weekly teaching guide will appear here automatically.
          </p>
        </section>
      ) : (
        <>
          {(activeCurriculum.content?.overview ||
            (activeCurriculum.content?.learning_outcomes?.length ?? 0) > 0) && (
            <details className="group rounded-2xl border border-border bg-card overflow-hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-black text-foreground hover:bg-muted/20 [&::-webkit-details-marker]:hidden">
                <span>Course overview, outcomes &amp; required materials</span>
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

          {viewTab === 'roadmap' ? (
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
              schools={calendarCtx?.schools ?? []}
              allowPlatformOption={isAdmin}
              onChangeSchoolId={(sid) =>
                setSelectedSchoolId(sid === 'platform' ? '' : sid)
              }
            />
          ) : (
            <div className="space-y-4">
              {yearsAvailable.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <CalendarDaysIcon className="h-4 w-4 text-primary mr-1" />
                  {yearsAvailable.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setActiveYear(yr)}
                      className={`min-h-9 rounded-xl px-3.5 py-1.5 text-xs font-black transition-colors ${
                        activeYear === yr
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Year {yr}
                    </button>
                  ))}
                </div>
              )}
              <SyllabusPreview
                content={
                  {
                    ...activeCurriculum.content,
                    terms: (activeCurriculum.content?.terms ?? []).filter(
                      (t: any) => (Number(t.year ?? 1) || 1) === activeYear,
                    ),
                  } as SyllabusContent
                }
                courseTitle={activeCourse?.title}
                audienceIsLearner={false}
                hideCourseHeader
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
