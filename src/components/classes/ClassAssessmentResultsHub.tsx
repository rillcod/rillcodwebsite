'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AcademicCapIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardDocumentCheckIcon,
  DocumentTextIcon,
  PlusIcon,
  PrinterIcon,
} from '@/lib/icons';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import {
  buildAssignmentNewHref,
  buildCbtNewHref,
  buildProjectNewHref,
  buildResultsHref,
  hostPaperDatasheetHref,
} from '@/lib/curriculum/href';
import type { SchoolProgrammePolicy } from '@/lib/academic/school-programme-standing';

export interface ClassResultStudent {
  id: string;
  full_name?: string | null;
  grade?: string | null;
  section_class?: string | null;
  has_published_report?: boolean;
  has_draft_report?: boolean;
  report_term?: string | null;
  report_period?: string | null;
}

interface ClassAssessmentResultsHubProps {
  classId: string;
  className: string;
  courseId?: string | null;
  programId?: string | null;
  schoolId?: string | null;
  schoolName?: string | null;
  termLabel: string;
  academicYear: string;
  isSchool: boolean;
  isAdmin: boolean;
  awaitingReviewCount: number;
  students: ClassResultStudent[];
  assessmentPolicy?: SchoolProgrammePolicy | null;
  resultsActionLabel?: string;
  onPrintBlankSheet: () => void;
  onEnterMarks: () => void;
  onSendToParents: () => void;
  onToggleHostPapers?: (nextStanding: 'compulsory' | 'optional') => Promise<void> | void;
}

export function ClassAssessmentResultsHub({
  classId,
  className,
  courseId,
  programId,
  schoolId,
  schoolName,
  termLabel,
  academicYear,
  isSchool,
  isAdmin,
  awaitingReviewCount,
  students,
  assessmentPolicy,
  resultsActionLabel,
  onPrintBlankSheet,
  onEnterMarks,
  onSendToParents,
  onToggleHostPapers,
}: ClassAssessmentResultsHubProps) {
  const [showStudentReportList, setShowStudentReportList] = useState(false);

  const reportStats = useMemo(() => {
    const total = students.length;
    const published = students.filter((s) => s.has_published_report).length;
    const drafts = students.filter((s) => !s.has_published_report && s.has_draft_report).length;
    const remaining = Math.max(0, total - published - drafts);
    const pct = total > 0 ? Math.round((published / total) * 100) : 0;
    const pendingStudents = students.filter((s) => !s.has_published_report);
    return { total, published, drafts, remaining, pct, pendingStudents };
  }, [students]);

  const writeReportsHref = learnerReportHref('write', {
    classId,
    schoolId: schoolId ?? undefined,
    courseId: courseId ?? undefined,
    term: termLabel,
    period: academicYear,
    from: 'class',
  });

  const publishResultsHref = learnerReportHref('publish', {
    classId,
    schoolId: schoolId ?? undefined,
    courseId: courseId ?? undefined,
    term: termLabel,
    period: academicYear,
    from: 'class',
  });

  return (
    <div className="min-w-0 space-y-4">
      {/* 1. Live Teacher Mark Work & Results Status Cockpit */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Card A: Mark Work (Submissions waiting) */}
        <div
          className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
            awaitingReviewCount > 0
              ? 'border-amber-500/40 bg-amber-500/[0.06]'
              : 'border-border bg-card'
          }`}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Mark Student Work
            </p>
            <p className="mt-1 text-lg font-black text-foreground tabular-nums">
              {awaitingReviewCount > 0
                ? `${awaitingReviewCount} awaiting marking`
                : 'All submissions marked'}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {awaitingReviewCount > 0
                ? 'Grade assignments, projects, and theory exam answers for this class.'
                : 'No ungraded submissions waiting right now.'}
            </p>
          </div>
          {!isSchool && (
            <Link
              href={`/dashboard/grades?class_id=${classId}`}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-colors touch-manipulation"
            >
              <AcademicCapIcon className="h-4 w-4 shrink-0" />
              <span>{awaitingReviewCount > 0 ? `Mark Work Now (${awaitingReviewCount})` : 'Open Mark work'}</span>
            </Link>
          )}
          {!isSchool && (
            <button type="button" onClick={onEnterMarks} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-xs font-black text-foreground hover:bg-muted">
              Enter exercise book marks
            </button>
          )}
        </div>

        {/* Card B: Term Report Progress & Result Builder */}
        <div className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                {termLabel} Reports
              </p>
              <span className="text-[11px] font-black text-foreground tabular-nums">
                {reportStats.published}/{reportStats.total}
              </span>
            </div>
            <p className="mt-1 text-sm font-black text-foreground">
              {reportStats.total === 0
                ? 'Confirm students first'
                : reportStats.remaining === 0 && reportStats.drafts === 0
                  ? 'All reports published!'
                  : `${reportStats.remaining + reportStats.drafts} student${reportStats.remaining + reportStats.drafts === 1 ? '' : 's'} left to finish`}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${reportStats.pct}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {reportStats.published} published · {reportStats.drafts} draft{reportStats.drafts === 1 ? '' : 's'} · {reportStats.remaining} not started
            </p>
          </div>
          {!isSchool && (
            <Link
              href={writeReportsHref}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary hover:opacity-95 px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm transition-opacity touch-manipulation"
            >
              <DocumentTextIcon className="h-4 w-4 shrink-0" />
              <span>Score Class / Write Reports</span>
            </Link>
          )}
        </div>

        {/* Card C: Published Report Cards & Broadsheet */}
        <div className="rounded-2xl border border-border bg-card p-4 flex flex-col justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Cards &amp; Broadsheet
            </p>
            <p className="mt-1 text-sm font-black text-foreground">
              {reportStats.published > 0
                ? `${reportStats.published} report card${reportStats.published === 1 ? '' : 's'} ready`
                : 'No published cards yet'}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Preview, print PDF report cards, or export a blank mark sheet for {className}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isSchool && reportStats.published > 0 && (
              <button
                type="button"
                onClick={onSendToParents}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-emerald-700 px-3 text-xs font-black text-white hover:bg-emerald-800"
              >
                Send to parents
              </button>
            )}
            <Link
              href={publishResultsHref}
              className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 text-xs font-black text-primary hover:bg-primary/15 transition-colors touch-manipulation"
            >
              <ClipboardDocumentCheckIcon className="h-4 w-4 shrink-0" />
              <span>View &amp; Print Cards</span>
            </Link>
            {students.length > 0 && (
              <button
                type="button"
                onClick={onPrintBlankSheet}
                title="Print blank mark sheet PDF"
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors touch-manipulation"
              >
                <PrinterIcon className="h-4 w-4 text-primary" />
                <span className="sr-only sm:not-sr-only">Sheet</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Direct 1-Tap Pending Student Grading (no extra click to open) */}
      {!isSchool && reportStats.pendingStudents.length > 0 && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-muted/20 border-b border-border">
            <span className="text-xs font-black text-foreground">
              Ready to Grade ({reportStats.pendingStudents.length}) — Tap any student to open their report directly
            </span>
            {reportStats.pendingStudents.length > 5 && (
              <button
                type="button"
                onClick={() => setShowStudentReportList((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-black text-primary hover:underline"
              >
                <span>{showStudentReportList ? 'Show Less' : `Show All (${reportStats.pendingStudents.length})`}</span>
                <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${showStudentReportList ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
          <div className="divide-y divide-border max-h-64 overflow-y-auto">
            {(showStudentReportList ? reportStats.pendingStudents : reportStats.pendingStudents.slice(0, 5)).map((stu) => (
              <Link
                key={`pending-rep-${stu.id}`}
                href={learnerReportHref('write', {
                  studentId: stu.id,
                  classId,
                  schoolId: schoolId ?? undefined,
                  courseId: courseId ?? undefined,
                  term: stu.report_term || termLabel,
                  period: stu.report_period || academicYear,
                  from: 'class',
                })}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-primary/5 transition-colors"
              >
                <div className="min-w-0">
                  <p className="font-bold text-foreground truncate">{stu.full_name || 'Student'}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {stu.grade || 'Class student'} · {stu.has_draft_report ? 'Draft saved' : 'Not started'}
                  </p>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-black text-primary">
                  {stu.has_draft_report ? 'Finish Draft' : 'Write Report'} →
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* 3. Issue New Assessment Strip */}
      {!isSchool && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-muted/20 p-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Issue new assessment">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-1">
              Create New:
            </span>
            <Link
              href={buildAssignmentNewHref({ classId, courseId })}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Assignment
            </Link>
            <Link
              href={buildCbtNewHref({ classId, courseId, programId, schoolId })}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-black text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              {assessmentPolicy?.usesHostEvaluation ? 'Practice CBT' : 'CBT Exam'}
            </Link>
            <Link
              href={buildProjectNewHref({ classId, courseId })}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary/40"
            >
              <PlusIcon className="h-3.5 w-3.5 text-primary" />
              Project
            </Link>
            <Link
              href={`/dashboard/exams/new?class_id=${classId}${courseId ? `&course_id=${courseId}` : ''}${programId ? `&program_id=${programId}` : ''}`}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary/40"
            >
              <PlusIcon className="h-3.5 w-3.5 text-primary" />
              Written Exam
            </Link>
          </div>
          {assessmentPolicy?.usesHostEvaluation && (
            <Link
              href={buildResultsHref({ classId, courseId })}
              className="inline-flex min-h-9 items-center rounded-xl border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-black text-primary hover:bg-primary/20"
            >
              {resultsActionLabel ?? 'School Scores'}
            </Link>
          )}
        </div>
      )}

      {/* 4. Official School Papers (3-Paper Mode) or Admin Pathway Switch */}
      {!isSchool && assessmentPolicy?.usesHostEvaluation ? (
        <div className="rounded-2xl border border-primary/20 bg-primary/[0.03] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                Record official school papers ({termLabel} {academicYear})
              </h3>
              <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                First Test + Second Test + Examination · live 3-paper sync · mobile entry &amp; official broadsheet PDF
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && schoolId && onToggleHostPapers && (
                <button
                  type="button"
                  onClick={() => {
                    if (!confirm('Switch this school from Official 3-Paper mode (1st Test, 2nd Test, Exam) to the 6-Component WAEC continuous assessment model?')) return;
                    void onToggleHostPapers('optional');
                  }}
                  className="inline-flex min-h-9 items-center rounded-xl border border-border bg-background px-2.5 py-1 text-[10px] font-bold text-muted-foreground hover:text-foreground"
                >
                  Switch to 6-Box WAEC
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(['first_test', 'second_test', 'examination'] as const).map((kind) => (
              <Link
                key={kind}
                href={hostPaperDatasheetHref({ kind, classId, courseId, programId, schoolId })}
                className="inline-flex min-h-12 items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-black text-foreground shadow-sm transition-all hover:border-primary/50 hover:text-primary"
              >
                <span className="flex flex-col">
                  <span>{kind === 'first_test' ? 'First Test' : kind === 'second_test' ? 'Second Test' : 'Examination'}</span>
                  <span className="text-[10px] font-semibold text-muted-foreground">
                    {kind === 'examination' ? 'Suggested /60 · Hall or CBT' : 'Suggested /20 · Hall or CBT'}
                  </span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      ) : !isSchool && isAdmin && schoolId && onToggleHostPapers ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/70 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-black text-foreground">
              Active Pathway: 6-Component WAEC Continuous Assessment
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Does {schoolName || 'this school'} grade by <strong>First Test + Second Test + Examination</strong> instead? Enable Official School Papers in one click.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onToggleHostPapers('compulsory')}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2 text-xs font-black text-primary hover:bg-primary/20"
          >
            Enable 1st Test · 2nd Test · Exam
          </button>
        </div>
      ) : null}
    </div>
  );
}
