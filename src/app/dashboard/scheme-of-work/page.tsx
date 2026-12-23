'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import MobilePageHero from '@/components/mobile/MobilePageHero';
import { TermSchemeView } from '@/components/curriculum/TermSchemeView';
import { useAuth } from '@/contexts/auth-context';
import { CalendarDaysIcon } from '@/lib/icons';

const TAB = 'inline-flex min-h-11 items-center rounded-lg px-4 text-muted-foreground hover:text-foreground';

export default function SchemeOfWorkPage() {
  const { profile, loading } = useAuth();
  if (loading || !profile) return <p className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">Opening the scheme of work…</p>;
  return (
    <div className="mx-auto max-w-5xl space-y-5 text-foreground">
      <nav aria-label="Calendar" className="flex w-fit gap-1 rounded-xl border border-border bg-card p-1 text-sm font-semibold">
        {profile.role !== 'parent' && <Link href="/dashboard/timetable" className={TAB}>Timetable</Link>}
        <span aria-current="page" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-primary-foreground">Scheme of Work</span>
        {profile.role === 'parent' && <Link href="/dashboard/parent-path-progress" className={TAB}>Path Progress</Link>}
      </nav>
      <MobilePageHero badge="Calendar" title="Scheme of Work" icon={CalendarDaysIcon} description="What each class will learn this term, week by week." />
      <Suspense fallback={null}><TermSchemeView /></Suspense>
    </div>
  );
}
