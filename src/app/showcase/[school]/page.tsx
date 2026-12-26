import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { isId } from '@/lib/academic/own-plan';
import { FilmWall } from '@/components/showcase/Films';
import { onlineFilms, onlineMoments, onlineSites } from '@/lib/lab/online-sites';
import { sitePath } from '@/lib/lab/site';
import { createAdminClient } from '@/lib/supabase/admin';

export const revalidate = 300;
type Props = { params: Promise<{ school: string }> };

/** A school has a page only once its learners have something online. */
const findSchool = cache(async (id: string) => {
  if (!isId(id)) return null;
  const [{ data }, sites, films, moments] = await Promise.all([
    (createAdminClient() as any).from('schools').select('name, logo_url').eq('id', id).maybeSingle(),
    onlineSites(id),
    onlineFilms(id),
    onlineMoments(id),
  ]);
  return data && sites.length + films.length + moments.length ? { name: data.name as string, logo: data.logo_url as string | null, sites, films, moments } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const school = await findSchool((await params).school);
  return school ? { title: `Made at ${school.name}`, description: `Websites and films made by learners at ${school.name} with Rillcod Technologies.` } : { title: 'Learners’ work', robots: { index: false } };
}

export default async function SchoolShowcasePage({ params }: Props) {
  const school = await findSchool((await params).school);
  if (!school) notFound();
  return (
    <div className="min-h-screen bg-background px-4 py-12 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- a school logo can be stored on any host */}
          {school.logo && <img src={school.logo} alt="" className="mb-4 h-24 w-24 object-contain" />}
          <h1 className="break-words text-3xl font-bold text-foreground md:text-4xl">{school.name}</h1>
          <p className="mt-3 text-muted-foreground">Websites and films made by our learners, taught by <Link href="/" className="font-semibold text-primary">Rillcod Technologies</Link>.</p>
        </header>
        {school.films.length > 0 && <section className="mb-12"><h2 className="mb-4 text-2xl font-bold text-foreground">Short dramas and films</h2><FilmWall films={school.films} /></section>}
        {school.moments.length > 0 && <section className="mb-12"><h2 className="mb-4 text-2xl font-bold text-foreground">In our classes</h2><FilmWall films={school.moments} /></section>}
        {school.sites.length > 0 && <h2 className="mb-4 text-2xl font-bold text-foreground">Websites</h2>}
        <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {school.sites.map((site) => (
            <li key={site.id}><Link href={sitePath(site.id)} className="flex h-full min-h-36 flex-col justify-between rounded-2xl border border-border bg-card p-6 hover:border-primary"><h3 className="break-words text-lg font-bold text-foreground">{site.title}</h3><p className="mt-4 text-sm font-semibold text-primary">Open website</p></Link></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
