// @refresh reset
// Optimized Dashboard - Uses API routes and caching
'use client';

import { MyMissingDetails } from '@/components/people/LearnerDetails';
import { useAuth } from '@/contexts/auth-context';
import {
  ExclamationTriangleIcon, BuildingOfficeIcon,
  AcademicCapIcon, ChartBarIcon, CogIcon,
  UserGroupIcon, ClipboardDocumentListIcon, BookOpenIcon,
  RocketLaunchIcon, TrophyIcon, BanknotesIcon, DocumentChartBarIcon
} from '@/lib/icons';
import { useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import StudentDashboardWidget from '@/components/dashboard/StudentDashboard';
import AdminDashboard from '@/components/dashboard/AdminDashboard';
import TeacherDashboard from '@/components/dashboard/TeacherDashboard';
import SchoolDashboard from '@/components/dashboard/SchoolDashboard';
import ParentDashboard from '@/components/dashboard/ParentDashboard';
import BillingStickyNotices from '@/components/billing/BillingStickyNotices';
import DashboardLoadingScreen from '@/components/dashboard/DashboardLoadingScreen';
import { DashboardSkeleton } from '@/components/dashboard/DashboardSkeleton';
import { useDashboardData, useDashboardAutoRefresh } from '@/hooks/useDashboardData';
import InboxPreviewWidget from '@/components/dashboard/InboxPreviewWidget';
import ReportCoverageWidget from '@/components/dashboard/ReportCoverageWidget';
import { formatAcademicSession, liveAcademicSession } from '@/lib/reports/academic-period';

/* ── Quick actions by role ────────────────────────────── */
const QUICK_ACTIONS = {
  // Register Students and Grading Center were dropped from here: the teacher
  // dashboard already gives each a richer surface — three explained registration
  // methods, and grading cards carrying the actual outstanding counts. Repeating
  // them as bare tiles added a second, worse copy of both.
  teacher: [
    { name: 'Open My Classes', href: '/dashboard/classes', icon: BookOpenIcon, desc: 'Teach this week' },
    { name: 'Mark work', href: '/dashboard/grades', icon: ClipboardDocumentListIcon, desc: 'Grade what is waiting' },
    { name: 'Write reports', href: '/dashboard/reports/builder', icon: DocumentChartBarIcon, desc: 'Type scores, then publish' },
  ],
  student: [
    { name: 'Tests and exams', href: '/dashboard/cbt', icon: AcademicCapIcon, desc: 'Start or resume active exams' },
    { name: 'Continue learning', href: '/dashboard/learning', icon: RocketLaunchIcon, desc: 'Open your next lesson' },
    { name: 'My assignments', href: '/dashboard/assignments', icon: ClipboardDocumentListIcon, desc: 'Work that is due' },
    { name: 'My grades', href: '/dashboard/grades', icon: ChartBarIcon, desc: 'See your scores' },
  ],
  parent: [
    { name: 'My Children', href: '/dashboard/my-children', icon: UserGroupIcon, desc: 'View linked child profiles' },
    { name: 'Report Cards', href: '/dashboard/parent-results', icon: TrophyIcon, desc: 'View academic progress & reports' },
    { name: 'Attendance', href: '/dashboard/parent-attendance', icon: ClipboardDocumentListIcon, desc: 'Check attendance records' },
    { name: 'Invoices & Pay', href: '/dashboard/parent-invoices', icon: BanknotesIcon, desc: 'Pay school fees & view receipts' },
  ],
};

/* ── Main Component ───────────────────────────────────── */
export default function DashboardPage() {
  const { user, profile, loading: authLoading, profileLoading, refreshProfile, signOut, signingOut } = useAuth();
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [parentChildren, setParentChildren] = useState<any[]>([]);
  const [upcomingSlots, setUpcomingSlots] = useState<any[]>([]);

  // Use optimized data fetching hook
  // Learners and schools load their own page; fetching a second copy here would only slow them down.
  const loadsItself = profile?.role === 'student' || profile?.role === 'school';
  const { data, loading: dataLoading, error, refetch } = useDashboardData(!authLoading && !profileLoading && !!profile && !loadsItself);

  // Auto-refresh for teachers and admins
  const shouldAutoRefresh = profile?.role === 'teacher' || profile?.role === 'admin';
  useDashboardAutoRefresh(refetch, shouldAutoRefresh, 60_000);

  // Live clock
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  // Load parent-specific data
  useEffect(() => {
    if (profile?.role === 'parent') {
      fetch('/api/parents/portal?section=summary')
        .then(res => res.json())
        .then(data => setParentChildren(data.children ?? []))
        .catch(err => console.error('Failed to load parent data:', err));
    }
  }, [profile?.role]);

  // Load timetable slots for teachers and schools
  useEffect(() => {
    if (profile?.role === 'teacher' || profile?.role === 'school') {
      fetch('/api/dashboard/timetable')
        .then(res => res.json())
        .then(data => setUpcomingSlots(data.slots ?? []))
        .catch(err => console.error('Failed to load timetable:', err));
    }
  }, [profile?.role]);

  // ── Loading / guard screens ────────────────────────────────────

  // Auth session resolving
  if (authLoading) {
    return <DashboardLoadingScreen message="Loading your dashboard…" />;
  }

  // No user — redirect queued
  if (!user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
        <div className="flex flex-col items-center gap-4 text-center px-4">
          <div className="w-10 h-10 border-4 border-rose-500/20 border-t-rose-500 rounded-full animate-spin" />
          <p className="text-foreground font-semibold">Redirecting to login…</p>
        </div>
      </div>
    );
  }

  // Profile still fetching
  if (profileLoading) {
    return <DashboardLoadingScreen message="Setting up your workspace…" />;
  }

  // Session exists but profile could not be loaded (API error, no profile row, expired cookies).
  if (!profile) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4 mobile-page-root">
        <div className="max-w-md w-full border border-rose-500/25 bg-rose-500/5 p-6 sm:p-8 text-center space-y-4">
          <ExclamationTriangleIcon className="w-12 h-12 text-rose-600 dark:text-rose-400 mx-auto" />
          <h2 className="text-lg font-black text-foreground">We couldn&apos;t load your account</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            You still appear to be signed in, but your profile did not load. This often happens after a network hiccup,
            a server timeout, or if your session needs refreshing. Try again, or sign out and log back in.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            <button
              type="button"
              onClick={() => { void refreshProfile(); }}
              className="px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm rounded-xl transition"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => { void signOut(); }}
              disabled={signingOut}
              className="px-5 py-2.5 border border-border text-foreground font-bold text-sm rounded-xl hover:bg-muted transition disabled:opacity-60"
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Data loading - show skeleton
  if (!loadsItself && dataLoading && !data.stats) {
    return (
      <div className="space-y-4 sm:space-y-6">
        {/* Welcome Banner */}
        <WelcomeBanner profile={profile} now={now} />
        <BillingStickyNotices />
        <DashboardSkeleton />
      </div>
    );
  }

  // Error state
  if (!loadsItself && error) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <WelcomeBanner profile={profile} now={now} />
        <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-6 text-center">
          <ExclamationTriangleIcon className="w-12 h-12 text-rose-600 dark:text-rose-400 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-foreground mb-2">Failed to Load Dashboard</h3>
          <p className="text-sm text-muted-foreground mb-4">{error}</p>
          <button
            onClick={() => refetch()}
            className="px-6 py-2 bg-rose-600 hover:bg-rose-500 text-foreground font-bold rounded-xl transition-all"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const role = profile.role as 'admin' | 'teacher' | 'student' | 'school' | 'parent';
  const quickActions = (QUICK_ACTIONS as any)[role] ?? QUICK_ACTIONS.student;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Everyone but the office has a greeting inside their own page. */}
      {role === 'admin' && <WelcomeBanner profile={profile} now={now} />}
      <BillingStickyNotices />

      {/* Role-specific dashboard */}
      {role === 'admin' && (
        <AdminDashboard stats={data.stats} activities={transformActivities(data.activities)} loading={dataLoading} onRefresh={refetch} />
      )}
      {role === 'teacher' && (
        <TeacherDashboard
          profile={profile}
          stats={transformStatsForTeacher(data.stats)}
          activities={transformActivities(data.activities)}
          upcomingSlots={upcomingSlots}
          teacherActionCenter={data.stats ? {
            ungradedAssignments: data.stats.ungradedAssignments || 0,
            ungradedExams: data.stats.ungradedExams || 0,
          } : null}
          quickActions={quickActions}
          dataLoading={dataLoading}
          onRefresh={refetch}
        />
      )}
      {role === 'school' && (
        <SchoolDashboard upcomingSlots={upcomingSlots} />
      )}
      {role === 'student' && <><MyMissingDetails /><StudentDashboardWidget /></>}

      {role === 'parent' && (
        <ParentDashboard
          profile={profile}
          kids={parentChildren}
          dataLoading={dataLoading}
          onRefresh={refetch}
        />
      )}

      {/* Progress-report coverage — who still needs a report this term. A school sees its results in its own view. */}
      {role === 'teacher' && <ReportCoverageWidget />}

      {/* The office has its results and messages inside its own page. */}
      {role !== 'admin' && <InboxPreviewWidget />}
    </div>
  );
}

// Helper component for welcome banner
function currentTermLabel(now: Date): { term: string; months: string; number: number; period: string; display: string } {
  const live = liveAcademicSession(now);
  const number = live.termLabel === 'Third Term' ? 3 : live.termLabel === 'Second Term' ? 2 : 1;
  return {
    term: live.termLabel,
    months: ['Sept – Dec', 'Jan – Apr', 'May – Aug'][number - 1],
    number,
    period: live.periodLabel,
    display: formatAcademicSession(live),
  };
}

function WelcomeBanner({ profile, now }: { profile: any; now: Date | null }) {
  const termInfo = now ? currentTermLabel(now) : null;
  const firstName = profile.full_name?.split(' ')?.[0] || 'User';

  return (
    <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-2xl border border-border bg-card px-4 py-3 sm:px-5">
      <h1 className="min-w-0 break-words text-xl font-bold text-foreground sm:text-2xl">Welcome back, {firstName}</h1>
      <p className="text-sm text-muted-foreground">
        {now ? now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : ''}{termInfo ? `. ${termInfo.display}` : ''}
      </p>
    </section>
  );
}
// Transform functions to match existing component interfaces
function transformStatsForTeacher(stats: any) {
  if (!stats) return [];
  return [
    { label: 'My Classes', value: stats.classes || 0, icon: BookOpenIcon, gradient: 'from-primary to-primary', href: '/dashboard/classes' },
    { label: stats.studentsToCheck ? `Students here. ${stats.studentsToCheck} not checked yet` : 'Students here this year', value: stats.totalStudents || 0, icon: UserGroupIcon, gradient: 'from-primary to-primary', href: '/dashboard/students' },
    { label: 'To mark', value: stats.pendingGrading || 0, icon: ClipboardDocumentListIcon, gradient: 'from-primary to-primary', href: '/dashboard/grades' },
  ];
}

function transformActivities(activities: any[]) {
  if (!activities) return [];
  return activities.map((a: any) => ({
    id: a.id,
    title: a.title,
    desc: a.description,
    time: a.time_ago,
    icon: a.icon_type === 'trophy' ? TrophyIcon : ClipboardDocumentListIcon,
    color: a.color_class === 'emerald' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-primary/20 text-primary',
  }));
}
