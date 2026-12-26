'use client';

import { useMemo, useState } from 'react';
import BodyPortal, { useOverlayScrollLock } from '@/components/ui/BodyPortal';
import { LessonGuide } from '@/components/curriculum/LessonGuide';
import { schemeWeeks } from '@/lib/academic/term-scheme';
import { SchoolAlignedCurriculumRoadmap } from '@/components/curriculum/SchoolAlignedCurriculumRoadmap';
import { exportCurriculumToPdf } from '@/lib/curriculum/export-curriculum-pdf';
import type {
  AlignableCurriculumContent,
  AlignableWeek,
  SchoolDeliveryTiming,
} from '@/lib/curriculum/school-calendar-alignment';
import {
  AcademicCapIcon,
  ArrowDownTrayIcon,
  BookOpenIcon,
  CalendarDaysIcon,
  SparklesIcon,
  XMarkIcon,
} from '@/lib/icons';

export interface ClassCurriculumDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  courseTitle?: string | null;
  className?: string | null;
  schoolName?: string | null;
  academicSession: string;
  termStart?: string | null;
  termEnd?: string | null;
  termNumber?: number | null;
  schedule?: SchoolDeliveryTiming | null;
  content: AlignableCurriculumContent | null | undefined;
  focusWeek?: {
    week: number;
    programmeTerm?: number | null;
    programmeWeek?: number | null;
    slotLabel: string;
    topic: string;
  } | null;
  onJumpToClassWeek?: (weekNumber: number) => void;
}

function findMatchingCurriculumWeek(
  content: AlignableCurriculumContent | null | undefined,
  focus: NonNullable<ClassCurriculumDrawerProps['focusWeek']>,
  fallbackTermNumber?: number | null,
): AlignableWeek | null {
  const terms = Array.isArray(content?.terms) ? content!.terms! : [];
  if (terms.length === 0) return null;

  const targetTerm = focus.programmeTerm ?? fallbackTermNumber ?? null;
  const targetWeek = focus.programmeWeek ?? focus.week;

  if (targetTerm != null) {
    const termObj = terms.find((t) => Number(t.term) === Number(targetTerm));
    const exact = termObj?.weeks?.find((w) => Number(w.week) === Number(targetWeek));
    if (exact) return exact;
  }

  // Fallback by topic match or week number
  const cleanTopic = focus.topic.trim().toLowerCase();
  for (const t of terms) {
    for (const w of t.weeks ?? []) {
      if (cleanTopic && String(w.topic ?? '').trim().toLowerCase() === cleanTopic) {
        return w;
      }
    }
  }
  for (const t of terms) {
    const byWeek = (t.weeks ?? []).find((w) => Number(w.week) === Number(targetWeek));
    if (byWeek) return byWeek;
  }
  return null;
}

export function ClassCurriculumDrawer({
  isOpen,
  onClose,
  courseTitle,
  className,
  schoolName,
  academicSession,
  termStart,
  termEnd,
  termNumber,
  schedule,
  content,
  focusWeek,
  onJumpToClassWeek,
}: ClassCurriculumDrawerProps) {
  useOverlayScrollLock(isOpen);

  const [tab, setTab] = useState<'week' | 'roadmap'>(focusWeek ? 'week' : 'roadmap');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Sync tab when opened with or without a specific week
  const effectiveTab = focusWeek ? tab : 'roadmap';

  const matchedWeek = useMemo(
    () =>
      focusWeek ? findMatchingCurriculumWeek(content, focusWeek, termNumber) : null,
    [content, focusWeek, termNumber],
  );

  const syntheticTermCalendar = useMemo(() => {
    if (!termNumber || (!termStart && !termEnd)) return null;
    return {
      [String(termNumber)]: {
        start: termStart || '',
        end: termEnd || '',
      },
    };
  }, [termNumber, termStart, termEnd]);

  if (!isOpen) return null;

  // The same guide as the scheme of work, the register and the activity book.
  const term = content?.terms?.find((item) => item.weeks?.some((week) => week === matchedWeek));
  const weeks = matchedWeek && term ? schemeWeeks({ weeks: term.weeks }, null) : [];
  const guided = weeks.find((week) => week.week === Number(matchedWeek?.week));
  const lp = matchedWeek?.lesson_plan;
  const ap = matchedWeek?.assessment_plan;

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[200] flex flex-col justify-end md:flex-row md:justify-end">
        <div
          className="absolute inset-0 bg-black/60 backdrop-blur-xs"
          onClick={onClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Class curriculum guide and school calendar"
          className="relative z-10 flex w-full md:max-w-3xl max-h-[92dvh] md:max-h-none md:h-full flex-col overflow-hidden rounded-t-3xl md:rounded-none bg-background border-t md:border-t-0 md:border-l border-border shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {/* Mobile drag bar */}
          <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
            <div className="h-1 w-10 rounded-full bg-border" />
          </div>

          {/* Drawer Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-card px-4 py-3.5 sm:px-5 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
                  <BookOpenIcon className="h-3 w-3" />
                  Official Curriculum Guide
                </span>
                {schoolName && (
                  <span className="text-xs font-bold text-muted-foreground truncate">
                    {schoolName} · {academicSession}
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-base sm:text-lg font-black text-foreground truncate">
                {effectiveTab === 'week' && focusWeek
                  ? `${focusWeek.slotLabel}: ${focusWeek.topic}`
                  : courseTitle || content?.course_title || 'Full Course Curriculum'}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {focusWeek && (
                <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1">
                  <button
                    type="button"
                    onClick={() => setTab('week')}
                    className={`min-h-9 rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                      effectiveTab === 'week'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    This Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('roadmap')}
                    className={`min-h-9 rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                      effectiveTab === 'roadmap'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Full Roadmap
                  </button>
                </div>
              )}

              {content && (
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={async () => {
                    setExportingPdf(true);
                    try {
                      await exportCurriculumToPdf({
                        content,
                        courseTitle,
                        schoolName,
                        audienceIsLearner: false,
                      });
                    } finally {
                      setExportingPdf(false);
                    }
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3 py-1.5 text-xs font-bold text-foreground disabled:opacity-50"
                  title="Download full curriculum PDF"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 text-muted-foreground" />
                  <span className="hidden sm:inline">{exportingPdf ? '…' : 'PDF'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close curriculum drawer"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 space-y-4">
            {!content ? (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                No official curriculum content is attached to this class yet.
              </div>
            ) : effectiveTab === 'week' && focusWeek ? (
              <div className="space-y-4">
                {guided?.kind === 'lesson' && <div className="rounded-2xl border border-border bg-card px-4 pt-1"><LessonGuide open week={guided} scheme={{ className: className ?? '', courseTitle: courseTitle ?? '', weeks }} /></div>}
                {matchedWeek?.subtopics && matchedWeek.subtopics.length > 0 && (
                  <div className="rounded-2xl border border-border bg-card p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
                      Focus Subtopics
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {matchedWeek.subtopics.map((s, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {lp ? (
                  <div className="space-y-3">
                    {lp.objectives && lp.objectives.length > 0 && (
                      <section className="rounded-2xl border border-border bg-card p-4">
                        <p className="text-[10px] font-black uppercase tracking-widest text-primary mb-2">
                          Learning Objectives
                        </p>
                        <ul className="space-y-1.5 text-xs sm:text-sm text-foreground/90">
                          {lp.objectives.map((obj, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="font-black text-emerald-700 dark:text-emerald-400">✓</span>
                              <span>{obj}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {lp.teacher_activities && lp.teacher_activities.length > 0 && (
                      <section className="rounded-2xl border border-primary/25 bg-primary/5 p-4">
                        <p className="text-[10px] font-black uppercase tracking-widest text-primary mb-2">
                          Step-by-Step Teacher Delivery Guide
                        </p>
                        <ol className="space-y-2 text-xs sm:text-sm text-foreground/90">
                          {lp.teacher_activities.map((step, i) => (
                            <li key={i} className="flex items-start gap-2.5">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-black text-primary-foreground">
                                {i + 1}
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ol>
                      </section>
                    )}

                    {lp.student_activities && lp.student_activities.length > 0 && (
                      <section className="rounded-2xl border border-border bg-card p-4">
                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
                          Student Hands-On Steps
                        </p>
                        <ul className="space-y-1.5 text-xs sm:text-sm text-foreground/90">
                          {lp.student_activities.map((step, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="font-bold text-primary">{i + 1}.</span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      {lp.classwork && (lp.classwork.title || lp.classwork.instructions) && (
                        <div className="rounded-2xl border border-border bg-card p-4">
                          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            In-Class Practical
                          </p>
                          {lp.classwork.title && (
                            <p className="mt-1 text-sm font-black text-foreground">
                              {lp.classwork.title}
                            </p>
                          )}
                          {lp.classwork.instructions && (
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              {lp.classwork.instructions}
                            </p>
                          )}
                        </div>
                      )}

                      {lp.assignment && (lp.assignment.title || lp.assignment.instructions) && (
                        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4">
                          <p className="text-[10px] font-black uppercase tracking-widest text-sky-700 dark:text-sky-300">
                            Take-Home Assignment
                          </p>
                          {lp.assignment.title && (
                            <p className="mt-1 text-sm font-black text-foreground">
                              {lp.assignment.title}
                            </p>
                          )}
                          {lp.assignment.instructions && (
                            <p className="mt-1 text-xs leading-5 text-foreground/85">
                              {lp.assignment.instructions}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {lp.project && (lp.project.title || lp.project.description) && (
                      <section className="rounded-2xl border border-primary/25 bg-card p-4">
                        <div className="flex items-center gap-1.5">
                          <AcademicCapIcon className="h-4 w-4 text-primary" />
                          <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                            Practical Project Blueprint
                          </p>
                        </div>
                        {lp.project.title && (
                          <p className="mt-1 text-sm font-black text-foreground">
                            {lp.project.title}
                          </p>
                        )}
                        {lp.project.description && (
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            {lp.project.description}
                          </p>
                        )}
                      </section>
                    )}

                    {lp.engagement_tips && lp.engagement_tips.length > 0 && (
                      <section className="rounded-2xl border border-border bg-muted/30 p-4">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <SparklesIcon className="h-3.5 w-3.5 text-primary" />
                          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            Classroom Engagement Tips
                          </p>
                        </div>
                        <ul className="space-y-1 text-xs text-foreground/85">
                          {lp.engagement_tips.map((tip, i) => (
                            <li key={i}>• {tip}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                ) : ap ? (
                  <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">
                      {ap.title || 'Assessment Week'}
                      {ap.format ? ` · ${ap.format}` : ''}
                    </p>
                    {ap.coverage && ap.coverage.length > 0 && (
                      <p className="text-xs text-foreground/90">
                        <strong>Coverage:</strong> {ap.coverage.join(', ')}
                      </p>
                    )}
                    {ap.scoring_guide && (
                      <p className="text-xs text-muted-foreground">
                        <strong>Scoring Guide:</strong> {ap.scoring_guide}
                      </p>
                    )}
                  </section>
                ) : (
                  <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-2">
                    <p className="text-sm font-bold text-foreground">
                      Topic: {focusWeek.topic}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Switch to <strong>Full Roadmap</strong> above to inspect the entire multi-term course sequence aligned to this school&apos;s calendar.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('roadmap')}
                      className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground"
                    >
                      <CalendarDaysIcon className="h-4 w-4" />
                      Open Full School-Calendar Roadmap
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <SchoolAlignedCurriculumRoadmap
                content={content}
                academicSession={academicSession}
                termCalendar={syntheticTermCalendar}
                schedule={schedule}
                schoolName={schoolName}
                audienceIsLearner={false}
                onOpenWeekInBuilder={
                  onJumpToClassWeek
                    ? ({ week }) => {
                        onJumpToClassWeek(week);
                        onClose();
                      }
                    : undefined
                }
              />
            )}
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
