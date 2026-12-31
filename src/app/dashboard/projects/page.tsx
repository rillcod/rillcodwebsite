'use client';

import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { ClassTeams } from '@/components/teams/ClassTeams';
import { LearnersOwnWork } from '@/components/projects/LearnersOwnWork';
import { MyProjects } from '@/components/projects/MyProjects';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';

const SIDE = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-primary';

/** Projects. A learner sees their team, this week's project and what they made. A teacher sees each class and its teams. */
export default function ProjectsPage() {
  const { profile, loading, profileLoading } = useAuth();
  const role = profile?.role;
  if (loading || profileLoading || !profile) return <p role="status" className="p-10 text-center text-muted-foreground">Opening projects…</p>;
  if (role === 'student') return <main className={`mx-auto max-w-3xl px-4 py-6 ${MOBILE_PAGE_BOTTOM}`}><MyProjects id={profile.id} /></main>;
  if (role === 'school') return <main className={`mx-auto max-w-6xl ${MOBILE_PAGE_BOTTOM}`}><h1 className="px-4 pt-6 text-2xl font-bold sm:px-6 md:px-10">Projects</h1><ClassTeams look /></main>;
  if (role !== 'admin' && role !== 'teacher') return <p className="p-10 text-center text-muted-foreground">Projects open for learners and their teachers.</p>;
  return (
    <main className={`mx-auto max-w-6xl ${MOBILE_PAGE_BOTTOM}`}>
      <header className="flex flex-col gap-4 px-4 pt-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 md:px-10">
        <h1 className="text-2xl font-bold">Projects</h1>
        <nav aria-label="More about projects" className="flex flex-wrap gap-2">
          <Link href="/dashboard/assignments?type=project" className={SIDE}>Weekly projects</Link>
          <Link href="/dashboard/grades" className={SIDE}>Mark work</Link>
          <Link href="/dashboard/projects/new" className={SIDE}>Set a project</Link>
        </nav>
      </header>
      <ClassTeams />
      <LearnersOwnWork />
    </main>
  );
}
