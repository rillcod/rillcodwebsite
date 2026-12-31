'use client';

import Link from 'next/link';
import InboxPreviewWidget from '@/components/dashboard/InboxPreviewWidget';
import ReportCoverageWidget from '@/components/dashboard/ReportCoverageWidget';
import { SchoolMoneyCard, type InvoiceSums } from '@/components/dashboard/SchoolMoneyCard';
import TeacherQuickMaterialsCard from '@/components/dashboard/TeacherQuickMaterialsCard';
import { ArrowPathIcon } from '@/lib/icons';
import type { Attention } from '@/lib/dashboard/attention';

interface Activity { id: string; title: string; desc: string; time: string; icon: any; color: string }

const MARK = { money: 'bg-rose-700', people: 'bg-amber-700', reply: 'bg-sky-700' } as const;

/** What the office has to do, first on the page: money, then people, then answers. Each row opens where it is done. */
export function WaitingForYou({ attention }: { attention: Attention }) {
  const { waiting, unread } = attention;
  return (
    <section aria-label="Waiting for you" className={`rounded-2xl border p-3 sm:p-4 ${waiting.length || unread.length ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-600/40 bg-emerald-500/10'}`}>
      <h2 className="text-lg font-bold text-foreground">{waiting.length ? 'Waiting for you' : unread.length ? 'Some things could not be checked' : 'Nothing is waiting for you'}</h2>
      {unread.length > 0 && <p role="alert" className="mt-1 text-sm text-foreground">Not read just now: {unread.join(', ')}. Press Refresh to try again.</p>}
      {waiting.length > 0 && (
        <ul className="mt-2 grid gap-2 lg:grid-cols-2">
          {waiting.map((w) => (
            <li key={w.key}>
              <Link href={w.href} className="flex h-full min-h-16 items-center gap-3 rounded-xl border border-border bg-card p-3 hover:border-primary/50">
                <span aria-hidden className={`h-10 w-1.5 shrink-0 rounded-full ${MARK[w.kind]}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold text-foreground">{w.says}</span>
                  {w.names.length > 0 && <span className="block break-words text-sm text-muted-foreground">{w.names.slice(0, 3).join(', ')}{w.names.length > 3 ? ` and ${w.names.length - 3} more` : ''}</span>}
                </span>
                <span className="shrink-0 text-sm font-semibold text-primary">Open</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export interface OfficeStats {
  totalSchools?: number; totalPartners?: number; totalTeachers?: number; totalStudents?: number; studentsToCheck?: number;
  totalGraded?: number; gradedCbt?: number; gradedAssignments?: number;
  schoolInvoices?: InvoiceSums | null; attention?: Attention | null;
}

/** The office's first page: what is waiting, how many we are, the money, the results, then what happened. Each fact once. */
export default function AdminDashboard({ stats, activities, loading, onRefresh }: { stats: OfficeStats | null; activities: Activity[]; loading: boolean; onRefresh: () => void }) {
  const s = stats ?? {}, n = (value?: number) => (value ?? 0).toLocaleString('en-NG');
  const facts = [
    { name: 'Learners here', value: n(s.totalStudents), more: s.studentsToCheck ? `${n(s.studentsToCheck)} not checked yet` : 'This school year', href: '/dashboard/students' },
    { name: 'Schools', value: n(s.totalSchools), more: `${n(s.totalPartners)} can log in`, href: '/dashboard/schools' },
    { name: 'Teachers', value: n(s.totalTeachers), more: 'Teaching now', href: '/dashboard/teachers' },
    // Exams and homework, not report cards. Those are counted on Monitoring.
    { name: 'Marked this term', value: n(s.totalGraded), more: `${n(s.gradedCbt)} exams, ${n(s.gradedAssignments)} assignments`, href: '/dashboard/grades' },
  ];
  return (
    <div className="space-y-4 sm:space-y-5">
      {s.attention && <WaitingForYou attention={s.attention} />}

      <section aria-label="How many we are">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-foreground">How many we are</h2>
          <button type="button" onClick={onRefresh} disabled={loading} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary disabled:opacity-60">
            <ArrowPathIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{loading ? 'Checking…' : 'Refresh'}
          </button>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {facts.map((fact) => (
            <li key={fact.name}>
              <Link href={fact.href} className="block h-full rounded-2xl border border-border bg-card p-3 hover:border-primary/50 sm:p-4">
                <span className="block text-sm font-semibold text-foreground">{fact.name}</span>
                <span className="block text-2xl font-bold tabular-nums text-foreground sm:text-3xl">{stats ? fact.value : '…'}</span>
                <span className="block break-words text-sm text-muted-foreground">{stats ? fact.more : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2 lg:items-start">
        <SchoolMoneyCard invoices={s.schoolInvoices ?? null} />
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <ReportCoverageWidget />
          <InboxPreviewWidget />
          <section aria-label="What happened lately" className="rounded-2xl border border-border bg-card">
            <h2 className="border-b border-border px-4 py-3 text-base font-bold text-foreground">What happened lately</h2>
            {activities.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{loading ? 'Loading…' : 'Nothing yet.'}</p> : (
              <ul className="divide-y divide-border">
                {activities.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${a.color}`}><a.icon className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold text-foreground">{a.title}</span><span className="block break-words text-sm text-muted-foreground">{a.desc}</span></span>
                    <span className="shrink-0 text-sm text-muted-foreground">{a.time}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <TeacherQuickMaterialsCard />
    </div>
  );
}
