'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import { useAuth } from '@/contexts/auth-context';
import {
  AcademicCapIcon,
  ArrowRightIcon,
  ArrowPathIcon,
  BookOpenIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon,
  DocumentChartBarIcon,
  DocumentTextIcon,
  MagnifyingGlassIcon,
  PlusIcon,
} from '@/lib/icons';
import TeacherQuickMaterialsCard from '@/components/dashboard/TeacherQuickMaterialsCard';

interface DashStats { label: string; value: string | number; icon: any; gradient: string; href?: string }
interface Activity { id: string; title: string; desc: string; time: string; icon: any; color: string }
interface QuickAction { name: string; href: string; icon: any; desc: string }
interface Slot { id: string; start_time: string; subject: string; room: string | null; school_name?: string }

interface TeacherClassCard {
  id: string;
  name: string;
  current_students: number | null;
  confirmed_students: number;
  unconfirmed_students: number;
  max_students: number | null;
  qa_grade_key: string | null;
  school_id: string | null;
  school_name: string | null;
  program_id: string | null;
  current_course_id: string | null;
}

interface RecentExamItem {
  id: string;
  title: string;
  kind: 'cbt' | 'written';
  status?: string | null;
  href: string;
}

interface TeacherDashboardProps {
  profile: { full_name: string | null; email: string };
  stats: DashStats[];
  activities: Activity[];
  upcomingSlots: Slot[];
  teacherActionCenter: { ungradedAssignments: number; ungradedExams: number } | null;
  quickActions: QuickAction[];
  dataLoading: boolean;
  onRefresh: () => void;
}

function greetingForHour(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function TeacherDashboard({
  profile,
  stats,
  activities,
  upcomingSlots,
  teacherActionCenter,
  dataLoading,
  onRefresh,
}: TeacherDashboardProps) {
  const { profile: authProfile } = useAuth();
  const [myClasses, setMyClasses] = useState<TeacherClassCard[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classSearch, setClassSearch] = useState('');
  const [examClassId, setExamClassId] = useState<string>('');
  const [recentExams, setRecentExams] = useState<RecentExamItem[]>([]);
  const [studioTab, setStudioTab] = useState<'exams' | 'materials'>('exams');
  const [showAllClasses, setShowAllClasses] = useState(false);

  const pending = (teacherActionCenter?.ungradedAssignments ?? 0) + (teacherActionCenter?.ungradedExams ?? 0);
  const firstName = (profile.full_name || 'Teacher').trim().split(/\s+/)[0];
  const studentCountStat = stats.find((s) => s.label === 'Students')?.value;

  useEffect(() => {
    const teacherId = authProfile?.id;
    if (!teacherId) {
      setClassesLoading(false);
      return;
    }
    let cancelled = false;
    const db = createClient();
    (async () => {
      try {
        const [classesRes, cbtRes, writtenRes] = await Promise.all([
          fetch('/api/classes?mine=true', { cache: 'no-store' }).then((r) => r.json().catch(() => ({ data: [] }))),
          db
            .from('cbt_exams')
            .select('id, title, is_active, created_at')
            .order('created_at', { ascending: false })
            .limit(4),
          db
            .from('exams')
            .select('id, title, is_active, created_at')
            .order('created_at', { ascending: false })
            .limit(4),
        ]);
        if (cancelled) return;
        const rawClasses = Array.isArray(classesRes?.data) ? classesRes.data : [];
        const list: TeacherClassCard[] = rawClasses
          .filter((c: any) => !isClosedClass(c) && !c.hidden)
          .map((c: any) => ({
            id: c.id,
            name: c.name,
            current_students: c.current_students ?? 0,
            confirmed_students: Number(c.confirmed_students ?? c.current_students ?? 0),
            unconfirmed_students: Number(c.unconfirmed_students ?? 0),
            max_students: c.max_students ?? null,
            qa_grade_key: c.qa_grade_key ?? null,
            school_id: c.school_id ?? null,
            school_name: Array.isArray(c.schools) ? c.schools[0]?.name ?? null : c.schools?.name ?? null,
            program_id: c.program_id ?? null,
            current_course_id: c.current_course_id ?? null,
          }));
        setMyClasses(list);
        if (list.length > 0) setExamClassId((prev) => prev || list[0].id);

        const cbtItems: RecentExamItem[] = (cbtRes.data ?? []).map((e: any) => ({
          id: e.id,
          title: e.title || 'Untitled CBT Exam',
          kind: 'cbt',
          status: e.is_active ? 'Live' : 'Draft',
          href: `/dashboard/cbt/${e.id}`,
        }));
        const writtenItems: RecentExamItem[] = (writtenRes.data ?? []).map((e: any) => ({
          id: e.id,
          title: e.title || 'Untitled Written Exam',
          kind: 'written',
          status: e.is_active ? 'Active' : 'Draft',
          href: `/dashboard/exams/${e.id}`,
        }));
        setRecentExams([...cbtItems, ...writtenItems].slice(0, 4));
      } catch {
        // Non-blocking on transient network errors
      } finally {
        if (!cancelled) setClassesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authProfile?.id]);

  const selectedExamClass = useMemo(
    () => myClasses.find((c) => c.id === examClassId) ?? null,
    [myClasses, examClassId],
  );
  const examQueryString = useMemo(() => {
    const p = new URLSearchParams();
    if (selectedExamClass?.id) p.set('class_id', selectedExamClass.id);
    if (selectedExamClass?.current_course_id) p.set('course_id', selectedExamClass.current_course_id);
    if (selectedExamClass?.program_id) p.set('program_id', selectedExamClass.program_id);
    const qs = p.toString();
    return qs ? `?${qs}` : '';
  }, [selectedExamClass]);

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return myClasses;
    return myClasses.filter((c) =>
      `${c.name} ${c.school_name ?? ''} ${c.qa_grade_key ?? ''}`.toLowerCase().includes(q),
    );
  }, [myClasses, classSearch]);

  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* 1. Executive Teacher Greeting & Daily Command Header */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
                Teacher Command
              </span>
              <span className="text-[11px] font-semibold text-muted-foreground">{todayLabel}</span>
              {pending > 0 ? (
                <Link
                  href="/dashboard/grades"
                  className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[10px] font-black text-rose-700 dark:text-rose-300"
                >
                  {pending} awaiting marking
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircleIcon className="w-3 h-3" /> All marked
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground truncate">
              {greetingForHour()}, {firstName}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{myClasses.length} active class{myClasses.length === 1 ? '' : 'es'}</span>
              {studentCountStat != null && (
                <>
                  <span>·</span>
                  <Link href="/dashboard/students" className="font-semibold text-foreground hover:text-primary transition-colors">
                    {studentCountStat} students
                  </Link>
                </>
              )}
              <span>·</span>
              <span>{upcomingSlots.length} scheduled today</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={dataLoading}
            className="inline-flex self-start sm:self-center items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-foreground bg-background hover:bg-muted border border-border rounded-xl transition-colors disabled:opacity-40 shrink-0 min-h-[38px]"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Compact 4-Metric Daily Snapshot */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Link
            href="/dashboard/classes"
            className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 hover:border-primary/40 transition-colors"
          >
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Classes</p>
            <p className="text-lg sm:text-xl font-black text-foreground tabular-nums mt-0.5">{myClasses.length}</p>
          </Link>
          <Link
            href="/dashboard/students"
            className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 hover:border-primary/40 transition-colors"
          >
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Students</p>
            <p className="text-lg sm:text-xl font-black text-foreground tabular-nums mt-0.5">
              {studentCountStat ?? myClasses.reduce((sum, c) => sum + (c.confirmed_students || c.current_students || 0), 0)}
            </p>
          </Link>
          <Link
            href="/dashboard/grades"
            className={`rounded-xl border px-3.5 py-2.5 transition-colors ${
              pending > 0
                ? 'border-rose-500/30 bg-rose-500/[0.06] hover:border-rose-500/50'
                : 'border-border bg-muted/20 hover:border-primary/40'
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Awaiting Marking</p>
            <p className={`text-lg sm:text-xl font-black tabular-nums mt-0.5 ${pending > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {pending}
            </p>
          </Link>
          <Link
            href="/dashboard/timetable"
            className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 hover:border-primary/40 transition-colors"
          >
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Classes Today</p>
            <p className="text-lg sm:text-xl font-black text-foreground tabular-nums mt-0.5">{upcomingSlots.length}</p>
          </Link>
        </div>

        {/* 4 Distinct Quick Launch Actions */}
        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <Link
            href="/dashboard/attendance"
            className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3.5 py-3 hover:border-primary/50 hover:bg-muted/40 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ClipboardDocumentCheckIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block text-xs font-black text-foreground truncate">Attendance</span>
              <span className="block text-[10px] text-muted-foreground truncate">Mark today&apos;s roll</span>
            </div>
          </Link>

          <Link
            href="/dashboard/grades"
            className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3.5 py-3 hover:border-primary/50 hover:bg-muted/40 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ClipboardDocumentListIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block text-xs font-black text-foreground truncate">
                Grade Queue {pending > 0 ? `(${pending})` : ''}
              </span>
              <span className="block text-[10px] text-muted-foreground truncate">Mark submissions</span>
            </div>
          </Link>

          <Link
            href="/dashboard/reports/builder"
            className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3.5 py-3 hover:border-primary/50 hover:bg-muted/40 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <DocumentChartBarIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block text-xs font-black text-foreground truncate">Write Reports</span>
              <span className="block text-[10px] text-muted-foreground truncate">Enter scores &amp; publish</span>
            </div>
          </Link>

          <Link
            href="/dashboard/results"
            className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3.5 py-3 hover:border-primary/50 hover:bg-muted/40 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <DocumentTextIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block text-xs font-black text-foreground truncate">Results &amp; Print</span>
              <span className="block text-[10px] text-muted-foreground truncate">Download &amp; share cards</span>
            </div>
          </Link>
        </div>

        {/* Focused Daily Priority Strip — only for actual marking queue or today's next lesson (no session-confirmation nag) */}
        {!classesLoading && (pending > 0 || upcomingSlots.length > 0) && (
          <div
            className={`mt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 ${
              pending > 0
                ? 'border-rose-500/30 bg-rose-500/[0.06]'
                : 'border-primary/25 bg-primary/[0.05]'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <CheckCircleIcon className={`h-4 w-4 shrink-0 mt-0.5 sm:mt-0 ${pending > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-primary'}`} />
              <p className="text-xs font-bold text-foreground leading-snug">
                {pending > 0
                  ? `${pending} student submission${pending === 1 ? '' : 's'} waiting for your marks.`
                  : `Today's Next Class: ${upcomingSlots[0].subject} at ${upcomingSlots[0].start_time}.`}
              </p>
            </div>
            <Link
              href={pending > 0 ? '/dashboard/grades' : '/dashboard/attendance'}
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-foreground px-3 py-1.5 text-[11px] font-black text-background hover:opacity-90 transition-opacity touch-manipulation"
            >
              <span>{pending > 0 ? 'Mark Queue →' : 'Open Attendance →'}</span>
            </Link>
          </div>
        )}
      </div>

      {/* 2. Quick Retrieval — My Active Classes */}
      <section className="space-y-3" aria-label="My active classes quick access">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Quick Class Retrieval ({myClasses.length})
            </p>
          </div>
          <div className="flex items-center gap-2">
            {myClasses.length >= 4 && (
              <div className="relative flex-1 sm:w-56">
                <MagnifyingGlassIcon className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={classSearch}
                  onChange={(e) => setClassSearch(e.target.value)}
                  placeholder="Find a class…"
                  aria-label="Filter my classes"
                  className="w-full rounded-xl border border-border bg-card pl-8 pr-3 py-1.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}
            <Link href="/dashboard/classes" className="text-xs font-bold text-primary hover:underline shrink-0">
              All Classes →
            </Link>
          </div>
        </div>

        {classesLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-2xl border border-border bg-card animate-pulse" />
            ))}
          </div>
        ) : filteredClasses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
            {myClasses.length === 0
              ? 'No active classes assigned yet. Contact an admin or open Classes to view school schedules.'
              : `No classes match "${classSearch}".`}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {(showAllClasses ? filteredClasses : filteredClasses.slice(0, 6)).map((cls) => (
                <div
                  key={cls.id}
                  className="rounded-2xl border border-border bg-card p-4 shadow-sm hover:border-primary/40 transition-colors flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/classes/${cls.id}`}
                        className="text-sm font-black text-foreground hover:text-primary transition-colors line-clamp-1"
                      >
                        {cls.name}
                      </Link>
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {cls.school_name || 'Rillcod School'}
                        {cls.qa_grade_key ? ` · ${cls.qa_grade_key}` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-black text-foreground tabular-nums shrink-0">
                      {cls.confirmed_students}{cls.max_students ? `/${cls.max_students}` : ''} learners
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                    <Link
                      href={`/dashboard/classes/${cls.id}`}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/20 transition-colors"
                    >
                      Open Class
                    </Link>
                    <Link
                      href={`/dashboard/reports/builder?class_id=${cls.id}${cls.current_course_id ? `&course_id=${cls.current_course_id}` : ''}${cls.school_id ? `&school_id=${cls.school_id}` : ''}`}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                    >
                      Write Reports
                    </Link>
                    <Link
                      href={`/dashboard/attendance?class_id=${cls.id}`}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      Attendance
                    </Link>
                    <Link
                      href={`/dashboard/cbt/new?class_id=${cls.id}${cls.current_course_id ? `&course_id=${cls.current_course_id}` : ''}`}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      New CBT
                    </Link>
                  </div>
                </div>
              ))}
            </div>
            {filteredClasses.length > 6 && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setShowAllClasses((v) => !v)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-1.5 text-xs font-bold text-foreground hover:border-primary/40 transition-colors"
                >
                  {showAllClasses ? 'Show fewer classes' : `Show all ${filteredClasses.length} classes`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Merged Exams & Study Materials Studio */}
      <section
        aria-label="Exams and Study Materials Studio"
        className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 bg-muted/30 border-b border-border flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AcademicCapIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-foreground">
                  Exams &amp; Study Materials Studio
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Pick your class once to launch CBT/Written exams or publish lesson study materials (PDF, slides, links).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/dashboard/cbt"
                className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
              >
                All CBT
              </Link>
              <Link
                href="/dashboard/exams"
                className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
              >
                Written Exams
              </Link>
            </div>
          </div>

          {/* Unified 2-tab switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStudioTab('exams')}
              aria-pressed={studioTab === 'exams'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                studioTab === 'exams'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <AcademicCapIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Quick Exams (CBT &amp; Written)</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('materials')}
              aria-pressed={studioTab === 'materials'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                studioTab === 'materials'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpenIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Study &amp; Lesson Materials</span>
            </button>
          </div>
        </div>

        {/* Shared Target Class Strip (syncs across both Exams and Materials tabs) */}
        {myClasses.length > 0 && (
          <div className="px-4 sm:px-5 pt-3.5 pb-1 space-y-1.5">
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Target Class
            </p>
            <div className="flex flex-wrap gap-1.5">
              {myClasses.slice(0, 8).map((c) => {
                const active = examClassId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setExamClassId(c.id)}
                    className={`min-h-8 rounded-lg border px-3 py-1 text-xs font-bold transition-colors touch-manipulation ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border bg-background text-foreground hover:border-primary/40'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {studioTab === 'exams' ? (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Link
                href={`/dashboard/cbt/new${examQueryString}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 hover:bg-emerald-500/15 transition-colors touch-manipulation"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlusIcon className="h-4 w-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-black text-emerald-900 dark:text-emerald-200 truncate">
                      New CBT Exam (Auto-Graded)
                    </span>
                    <span className="block text-[10px] text-emerald-800/80 dark:text-emerald-300/80 truncate">
                      {selectedExamClass ? `Pre-filled for ${selectedExamClass.name}` : 'Objective & theory online test'}
                    </span>
                  </div>
                </div>
                <ArrowRightIcon className="h-4 w-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
              </Link>

              <Link
                href={`/dashboard/exams/new${examQueryString}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-4 py-3 hover:bg-indigo-500/15 transition-colors touch-manipulation"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <DocumentTextIcon className="h-4 w-4 text-indigo-700 dark:text-indigo-300 shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-black text-indigo-900 dark:text-indigo-200 truncate">
                      New Written Exam (Printable PDF)
                    </span>
                    <span className="block text-[10px] text-indigo-800/80 dark:text-indigo-300/80 truncate">
                      {selectedExamClass ? `Pre-filled for ${selectedExamClass.name}` : 'Paper exam sheet & marking guide'}
                    </span>
                  </div>
                </div>
                <ArrowRightIcon className="h-4 w-4 text-indigo-700 dark:text-indigo-300 shrink-0" />
              </Link>
            </div>

            {recentExams.length > 0 && (
              <div className="pt-2 border-t border-border/60">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
                  Recent Exams — Quick Open &amp; Print
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {recentExams.map((ex) => (
                    <Link
                      key={`${ex.kind}-${ex.id}`}
                      href={ex.href}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 hover:border-primary/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{ex.title}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {ex.kind === 'cbt' ? 'CBT Exam' : 'Written Exam'} · {ex.status}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] font-black text-primary">Open →</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <TeacherQuickMaterialsCard
            embedded
            selectedClassId={examClassId}
            teacherClasses={myClasses.map((c) => ({
              id: c.id,
              name: c.name,
              current_course_id: c.current_course_id,
              program_id: c.program_id,
              school_name: c.school_name,
            }))}
          />
        )}
      </section>

      {/* 4. Main 2-Column Area: Pending Grading + Recent Activity (Left) | Today's Timetable (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          {/* Pending Grading Breakdown — only shown when there is work waiting to be marked */}
          {teacherActionCenter !== null && pending > 0 && (
            <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <p className="text-[10px] font-black text-primary uppercase tracking-widest">Awaiting Marking</p>
                  <h2 className="text-base font-black text-foreground mt-0.5">
                    {pending} submission{pending === 1 ? '' : 's'} to mark
                  </h2>
                </div>
                <Link href="/dashboard/grades" className="text-xs font-bold text-primary hover:underline shrink-0">
                  Open Gradebook →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Link
                  href="/dashboard/grades"
                  className={`flex items-center justify-between gap-3 p-3.5 border rounded-xl transition-colors ${
                    teacherActionCenter.ungradedAssignments > 0
                      ? 'bg-rose-500/5 border-rose-500/25 hover:border-rose-500/50'
                      : 'bg-background border-border hover:border-primary/40'
                  }`}
                >
                  <div>
                    <p className={`text-2xl font-black tabular-nums ${teacherActionCenter.ungradedAssignments > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {teacherActionCenter.ungradedAssignments}
                    </p>
                    <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider mt-0.5">Assignments</p>
                  </div>
                  <ArrowRightIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
                <Link
                  href="/dashboard/grades"
                  className={`flex items-center justify-between gap-3 p-3.5 border rounded-xl transition-colors ${
                    teacherActionCenter.ungradedExams > 0
                      ? 'bg-amber-500/5 border-amber-500/25 hover:border-amber-500/50'
                      : 'bg-background border-border hover:border-primary/40'
                  }`}
                >
                  <div>
                    <p className={`text-2xl font-black tabular-nums ${teacherActionCenter.ungradedExams > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {teacherActionCenter.ungradedExams}
                    </p>
                    <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider mt-0.5">CBT Exams</p>
                  </div>
                  <ArrowRightIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </div>
            </div>
          )}

          {/* Recent Activity */}
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-black text-foreground uppercase tracking-widest">Recent Activity</h2>
              <Link href="/dashboard/students" className="text-xs font-bold text-primary hover:underline">
                Find Students →
              </Link>
            </div>
            {dataLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 bg-muted/50 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : activities.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center border border-dashed border-border rounded-xl">
                No recent activity recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {activities.slice(0, 5).map((a) => (
                  <div key={a.id} className="flex items-center gap-3 py-2.5">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${a.color}`}>
                      <a.icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{a.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{a.desc}</p>
                    </div>
                    <span className="text-[10px] font-bold text-muted-foreground whitespace-nowrap">{a.time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: Today's Schedule + Teacher Profile Card */}
        <div className="space-y-5">
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-black text-foreground text-xs uppercase tracking-widest flex items-center gap-1.5">
                <CalendarDaysIcon className="w-4 h-4 text-primary" />
                Today&apos;s Timetable
              </h3>
              <Link href="/dashboard/timetable" className="text-[11px] font-bold text-primary hover:underline">
                Full Week →
              </Link>
            </div>
            <div className="space-y-2">
              {upcomingSlots.length > 0 ? upcomingSlots.map((slot) => (
                <div key={slot.id} className="p-3 bg-background border border-border rounded-xl relative overflow-hidden">
                  <div className="absolute top-0 left-0 bottom-0 w-1 bg-primary" />
                  <div className="flex justify-between items-start gap-2 pl-1">
                    <p className="text-xs font-bold text-foreground truncate">{slot.subject}</p>
                    <span className="text-[10px] font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded whitespace-nowrap">
                      {slot.start_time}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 truncate pl-1">
                    {slot.room || 'Classroom TBD'}
                    {slot.school_name ? ` · ${slot.school_name}` : ''}
                  </p>
                </div>
              )) : (
                <div className="text-center py-6 border border-dashed border-border rounded-xl">
                  <p className="text-xs text-muted-foreground font-semibold">No classes scheduled today</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
