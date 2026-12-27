'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  UserGroupIcon, AcademicCapIcon, ChartBarIcon,
  ClipboardDocumentListIcon, TrophyIcon, DocumentTextIcon,
  ArrowRightIcon, ArrowPathIcon, CogIcon, ClipboardDocumentCheckIcon,
  ExclamationTriangleIcon, CheckCircleIcon, BookOpenIcon,
} from '@/lib/icons';
import Link from 'next/link';
import { PicturePart, TermColumns } from '@/components/school/SchoolPicture';
import type { TermPoint } from '@/lib/school/picture';

interface DashStats { label: string; value: string | number; icon: any; gradient: string }
interface Activity { id: string; title: string; desc: string; time: string; icon: any; color: string }
interface QuickAction { name: string; href: string; icon: any; desc: string }
interface Slot { id: string; start_time: string; subject: string; room: string | null; school_name?: string }

interface SchoolOversightData {
  schoolId: string;
  schoolName: string;
  termLabel: string;
  periodLabel: string;
  history?: TermPoint[];
  headline?: string;
  kpis: {
    totalStudents: number;
    totalClasses: number;
    avgScore: number | null;
    scoredStudents: number;
    examsDone: number;
    distinctExamsCount: number;
    studentsTested: number;
    avgExamScore: number | null;
    workSubmitted: number;
    workGraded: number;
    reportsPublished: number;
    reportsDraft: number;
    attendanceRate: number | null;
    measuredAttendanceCount: number;
  };
  classes: Array<{
    id: string | null;
    name: string;
    studentCount: number;
    examsDone: number;
    workSubmitted: number;
    reportsPublished: number;
    avgScore: number | null;
    attendanceRate: number | null;
  }>;
  recentExams: Array<{
    examId: string;
    title: string;
    completedCount: number;
    avgScore: number | null;
    latestAt: string;
  }>;
  topPerformers: Array<{
    id: string;
    name: string;
    className: string;
    avgScore: number | null;
    examsDone: number;
  }>;
  needsAttention: Array<{
    id: string;
    name: string;
    className: string;
    avgScore: number | null;
    examsDone: number;
    workSubmitted: number;
    reportsPublished: number;
  }>;
}

interface SchoolDashboardProps {
  profile: { full_name: string | null; email: string; school_name?: string | null };
  stats: DashStats[];
  activities: Activity[];
  upcomingSlots: Slot[];
  quickActions: QuickAction[];
  dataLoading: boolean;
  onRefresh: () => void;
}

function scoreTone(score: number | null): string {
  if (score == null) return 'bg-muted text-foreground border border-border';
  if (score >= 75) return 'bg-emerald-100 text-emerald-950 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30';
  if (score >= 50) return 'bg-amber-100 text-amber-950 border border-amber-300 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30';
  return 'bg-rose-100 text-rose-950 border border-rose-300 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30';
}

export default function SchoolDashboard({
  profile,
  activities,
  upcomingSlots,
  dataLoading,
  onRefresh,
}: SchoolDashboardProps) {
  const [oversight, setOversight] = useState<SchoolOversightData | null>(null);
  const [loadingOversight, setLoadingOversight] = useState(true);

  const loadOversight = useCallback(async () => {
    setLoadingOversight(true);
    try {
      const res = await fetch('/api/dashboard/school-oversight', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json?.data) setOversight(json.data);
      }
    } catch {
      // keep existing state on transient network error
    } finally {
      setLoadingOversight(false);
    }
  }, []);

  useEffect(() => {
    void loadOversight();
  }, [loadOversight]);

  const handleRefreshAll = () => {
    onRefresh();
    void loadOversight();
  };

  const k = oversight?.kpis;
  const reportPct = k && k.totalStudents > 0 ? Math.round((k.reportsPublished / k.totalStudents) * 100) : 0;
  const isBusy = dataLoading || loadingOversight;

  return (
    <div className="space-y-5">
      {/* Executive School Oversight Header */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-950 dark:text-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-700 dark:bg-emerald-400" />
                Partner School Oversight
              </span>
              {oversight && (
                <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                  {oversight.termLabel} · {oversight.periodLabel}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight text-foreground truncate">
              {oversight?.schoolName || profile.school_name || profile.full_name || 'School Portal'}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
              {oversight?.headline ?? 'Results, attendance and class work, straight from the teachers’ records.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/dashboard/school-overview"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90 transition-opacity"
            >
              <ChartBarIcon className="h-4 w-4" />
              <span>How the school is doing</span>
            </Link>
            <Link
              href="/dashboard/results"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-colors"
            >
              <DocumentTextIcon className="h-4 w-4" />
              <span>View &amp; Print Results</span>
            </Link>
            <Link
              href="/dashboard/classes"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
            >
              <UserGroupIcon className="h-4 w-4" />
              <span>Classes</span>
            </Link>
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={isBusy}
              aria-label="Refresh school oversight"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors disabled:opacity-50"
            >
              <ArrowPathIcon className={`h-4 w-4 ${isBusy ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {!!oversight?.history?.length && (
        <PicturePart title="Results, term by term" note="Average score of every learner with a published result.">
          <TermColumns terms={oversight.history} />
        </PicturePart>
      )}

      {/* This term in numbers */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {loadingOversight && !oversight ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-border bg-card p-4 animate-pulse space-y-2.5">
              <div className="h-4 w-20 rounded bg-muted" />
              <div className="h-7 w-14 rounded bg-muted" />
              <div className="h-3 w-24 rounded bg-muted/70" />
            </div>
          ))
        ) : (
          <>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">Learners</span>
                <UserGroupIcon className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">{k?.totalStudents ?? 0}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{k?.totalClasses ?? 0} active class{k?.totalClasses === 1 ? '' : 'es'}</p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">School Avg</span>
                <TrophyIcon className="h-4 w-4 text-amber-800 dark:text-amber-400" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">
                {k?.avgScore != null ? `${k.avgScore}%` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{k?.scoredStudents ?? 0} learners graded</p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">Exams Done</span>
                <ClipboardDocumentCheckIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">{k?.examsDone ?? 0}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {k?.avgExamScore != null ? `${k.avgExamScore}% avg · ${k.studentsTested} sat` : `${k?.distinctExamsCount ?? 0} CBT paper${k?.distinctExamsCount === 1 ? '' : 's'}`}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">Classwork</span>
                <BookOpenIcon className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">{k?.workSubmitted ?? 0}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{k?.workGraded ?? 0} graded submissions</p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">Term Reports</span>
                <DocumentTextIcon className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">
                {k?.reportsPublished ?? 0}<span className="text-sm font-bold text-muted-foreground">/{k?.totalStudents ?? 0}</span>
              </p>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-violet-600 transition-all" style={{ width: `${reportPct}%` }} />
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] font-black uppercase tracking-wider">Attendance</span>
                <CheckCircleIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums text-foreground">
                {k?.attendanceRate != null ? `${k.attendanceRate}%` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{k?.measuredAttendanceCount ?? 0} measured</p>
            </div>
          </>
        )}
      </div>

      {/* Main Oversight Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Left 2 Columns: Class Oversight + Exams Done + Student Highlights */}
        <div className="xl:col-span-2 space-y-5">
          {/* Class-by-Class Oversight */}
          <section className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-border">
              <div>
                <h2 className="text-sm font-black text-foreground">Class-by-Class Oversight</h2>
                <p className="text-[11px] text-muted-foreground">Live breakdown of exams completed, classwork, reports, and average score per class.</p>
              </div>
              <Link href="/dashboard/school-overview" className="text-xs font-bold text-primary hover:underline shrink-0">
                Full Monitor →
              </Link>
            </div>

            {!oversight?.classes.length ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                {loadingOversight ? 'Loading class performance…' : 'No active classes recorded for this school yet.'}
              </div>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="divide-y divide-border sm:hidden">
                  {oversight.classes.map((cls) => (
                    <div key={cls.id || cls.name} className="p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          {cls.id ? (
                            <Link href={`/dashboard/classes/${cls.id}`} className="text-sm font-bold text-foreground hover:text-primary truncate block">
                              {cls.name}
                            </Link>
                          ) : (
                            <p className="text-sm font-bold text-foreground truncate">{cls.name}</p>
                          )}
                          <p className="text-[11px] text-muted-foreground">{cls.studentCount} learner{cls.studentCount === 1 ? '' : 's'}</p>
                        </div>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums ${scoreTone(cls.avgScore)}`}>
                          {cls.avgScore != null ? `${cls.avgScore}%` : 'Pending'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                        <div className="rounded-lg bg-muted/40 px-2 py-1 text-center">
                          <span className="font-black text-foreground">{cls.examsDone}</span>
                          <span className="block text-[9px] uppercase text-muted-foreground">Exams</span>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-2 py-1 text-center">
                          <span className="font-black text-foreground">{cls.workSubmitted}</span>
                          <span className="block text-[9px] uppercase text-muted-foreground">Work</span>
                        </div>
                        <div className="rounded-lg bg-muted/40 px-2 py-1 text-center">
                          <span className="font-black text-foreground">{cls.reportsPublished}/{cls.studentCount}</span>
                          <span className="block text-[9px] uppercase text-muted-foreground">Reports</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/20 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                        <th className="text-left px-5 py-2.5">Class</th>
                        <th className="text-center px-3 py-2.5">Learners</th>
                        <th className="text-center px-3 py-2.5">Exams Done</th>
                        <th className="text-center px-3 py-2.5">Work Done</th>
                        <th className="text-center px-3 py-2.5">Reports</th>
                        <th className="text-center px-4 py-2.5">Avg Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {oversight.classes.map((cls) => (
                        <tr key={cls.id || cls.name} className="hover:bg-muted/25 transition-colors">
                          <td className="px-5 py-3 font-bold text-foreground">
                            {cls.id ? (
                              <Link href={`/dashboard/classes/${cls.id}`} className="hover:text-primary hover:underline">
                                {cls.name}
                              </Link>
                            ) : cls.name}
                          </td>
                          <td className="px-3 py-3 text-center tabular-nums text-muted-foreground font-semibold">{cls.studentCount}</td>
                          <td className="px-3 py-3 text-center tabular-nums font-bold text-foreground">{cls.examsDone}</td>
                          <td className="px-3 py-3 text-center tabular-nums font-bold text-foreground">{cls.workSubmitted}</td>
                          <td className="px-3 py-3 text-center tabular-nums text-muted-foreground font-semibold">
                            {cls.reportsPublished}/{cls.studentCount}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-black tabular-nums ${scoreTone(cls.avgScore)}`}>
                              {cls.avgScore != null ? `${cls.avgScore}%` : 'Pending'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Recent Exams Completed */}
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-foreground">Exams &amp; CBT Assessments Completed</h2>
                <p className="text-[11px] text-muted-foreground">Live summary of exams sat by your students this term.</p>
              </div>
              <Link href="/dashboard/grades" className="text-xs font-bold text-primary hover:underline shrink-0">
                Gradebook →
              </Link>
            </div>
            {!oversight?.recentExams.length ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No completed CBT exam sessions recorded yet this term.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {oversight.recentExams.map((ex) => (
                  <div key={ex.examId} className="rounded-xl border border-border bg-background p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{ex.title}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {ex.completedCount} student{ex.completedCount === 1 ? '' : 's'} completed
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums ${scoreTone(ex.avgScore)}`}>
                      {ex.avgScore != null ? `${ex.avgScore}%` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Top Performers & Needs Attention Side-by-Side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                  <TrophyIcon className="h-4 w-4 text-amber-800 dark:text-amber-400" />
                  Top Performers
                </h2>
                <Link href="/dashboard/school-overview" className="text-[11px] font-bold text-primary hover:underline">All</Link>
              </div>
              {!oversight?.topPerformers.length ? (
                <p className="text-xs text-muted-foreground py-4 text-center">Scores will appear once exams or term reports are graded.</p>
              ) : (
                <div className="space-y-2.5">
                  {oversight.topPerformers.map((stu, idx) => (
                    <div key={stu.id} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 text-center text-xs font-black text-muted-foreground">{idx + 1}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{stu.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {stu.className}{stu.examsDone > 0 ? ` · ${stu.examsDone} exam${stu.examsDone === 1 ? '' : 's'}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums ${scoreTone(stu.avgScore)}`}>
                        {stu.avgScore != null ? `${stu.avgScore}%` : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-rose-500" />
                  Needs Attention
                </h2>
                <Link href="/dashboard/school-overview" className="text-[11px] font-bold text-primary hover:underline">Review</Link>
              </div>
              {!oversight?.needsAttention.length ? (
                <p className="text-xs text-emerald-900 dark:text-emerald-300 font-bold py-4 text-center">
                  All active learners are on track!
                </p>
              ) : (
                <div className="space-y-2.5">
                  {oversight.needsAttention.map((stu) => (
                    <div key={stu.id} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{stu.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {stu.className} · {stu.avgScore != null ? 'Score below 50%' : 'No exam/work recorded yet'}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums ${scoreTone(stu.avgScore)}`}>
                        {stu.avgScore != null ? `${stu.avgScore}%` : 'No data'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Column: Quick Links, Timetable, Recent Pulse */}
        <div className="space-y-5">
          {/* Quick Monitoring & Reports Navigation */}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-2">School Monitoring Tools</h3>
            {[
              { label: 'Full Performance Monitor & PDF', href: '/dashboard/school-overview', icon: ChartBarIcon },
              { label: 'Term Report Cards (View & Print)', href: '/dashboard/results', icon: DocumentTextIcon },
              { label: 'Executive School Reports', href: '/dashboard/school-reports', icon: ClipboardDocumentListIcon },
              { label: 'Students & Enrollment', href: '/dashboard/students', icon: UserGroupIcon },
              { label: 'Gradebook & Outcomes', href: '/dashboard/grades', icon: TrophyIcon },
              { label: 'Notification & Profile Settings', href: '/dashboard/profile', icon: CogIcon },
            ].map(({ label, href, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="flex items-center gap-2.5 rounded-xl border border-transparent hover:border-border hover:bg-muted/50 px-3 py-2 text-xs font-bold text-foreground transition-colors group"
              >
                <Icon className="h-4 w-4 text-primary shrink-0" />
                <span className="truncate flex-1">{label}</span>
                <ArrowRightIcon className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
              </Link>
            ))}
          </div>

          {/* Upcoming Schedule */}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground">Upcoming Classes</h3>
              <Link href="/dashboard/timetable" className="text-[11px] font-bold text-primary hover:underline">Full View</Link>
            </div>
            <div className="space-y-2">
              {upcomingSlots.length > 0 ? upcomingSlots.slice(0, 4).map(slot => (
                <div key={slot.id} className="p-3 bg-background border border-border rounded-xl relative overflow-hidden">
                  <div className="absolute top-0 left-0 bottom-0 w-1 bg-primary" />
                  <div className="flex justify-between items-start gap-2">
                    <p className="text-xs font-bold text-foreground truncate">{slot.subject}</p>
                    <span className="text-[10px] font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded whitespace-nowrap">{slot.start_time}</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1 truncate">
                    {slot.room ? `Room: ${slot.room}` : 'Scheduled session'}
                  </p>
                </div>
              )) : (
                <div className="text-center py-5 border border-dashed border-border rounded-xl">
                  <p className="text-[11px] text-muted-foreground font-semibold">No classes scheduled today</p>
                </div>
              )}
            </div>
          </div>

          {/* Recent Platform Activity */}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm">
            <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-3">Recent Activity</h3>
            {activities.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-5 border border-dashed border-border rounded-xl">
                No recent activity logged yet.
              </p>
            ) : (
              <div className="space-y-2">
                {activities.slice(0, 5).map((a) => (
                  <div key={a.id} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-background border border-border/60">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${a.color}`}>
                      <a.icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground truncate">{a.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{a.desc}</p>
                    </div>
                    <span className="text-[9px] font-bold text-muted-foreground whitespace-nowrap">{a.time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
