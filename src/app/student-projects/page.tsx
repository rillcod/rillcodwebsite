import type { Metadata } from 'next';
import Link from 'next/link';
import { FilmWall } from '@/components/showcase/Films';
import StudentProjects from '@/components/showcase/StudentProjects';
import { onlineFilms, onlineMoments, onlineSites } from '@/lib/lab/online-sites';
import { sitePath } from '@/lib/lab/site';

export const revalidate = 300;
export const metadata: Metadata = {
  title: 'Student Projects',
  description: 'Short dramas, websites, robots and programs made by learners at Rillcod Technologies partner schools in Benin City and across Nigeria.',
  alternates: { canonical: 'https://www.rillcod.com/student-projects' },
};

/** What learners really made comes first. The part is left out until a teacher puts the first one online. */
export default async function StudentProjectsPage() {
  const [films, sites, moments] = await Promise.all([onlineFilms(), onlineSites(), onlineMoments()]);
  const made = films.length + sites.length + moments.length > 0 && (
    <section id="made" className="scroll-mt-20 bg-background py-12 md:py-16">
      <div className="container mx-auto max-w-6xl space-y-10 px-4 md:px-6">
        <div>
          <h2 className="text-3xl font-bold text-foreground">Made by our learners</h2>
          <p className="mt-2 text-lg text-foreground">They wrote it, built it and put it here. Press one to see it.</p>
        </div>
        {films.length > 0 && <div><h3 className="mb-4 text-xl font-bold text-foreground">Short dramas and films</h3><FilmWall films={films} /></div>}
        {moments.length > 0 && <div><h3 className="mb-4 text-xl font-bold text-foreground">In our classes</h3><FilmWall films={moments} /></div>}
        {sites.length > 0 && (
          <div>
            <h3 className="mb-4 text-xl font-bold text-foreground">Websites</h3>
            <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {sites.map((site) => (
                <li key={site.id}><Link href={sitePath(site.id)} className="flex h-full min-h-32 flex-col justify-between rounded-2xl border border-border bg-card p-6 hover:border-primary"><span className="break-words text-lg font-bold text-foreground">{site.title}</span><span className="mt-3 text-sm text-muted-foreground">{site.schools?.name}<span className="block font-semibold text-primary">Open website</span></span></Link></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
  return <StudentProjects made={made} />;
}
