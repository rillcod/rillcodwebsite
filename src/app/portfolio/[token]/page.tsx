import type { Metadata } from 'next';
import Link from 'next/link';
import { isId } from '@/lib/academic/own-plan';
import { firstName, madeBy, withoutSurname, type Made } from '@/lib/portfolio/made';
import { createAdminClient } from '@/lib/supabase/admin';

/*
 * Never cached, so a link a parent stops, or one past its day, closes at once.
 * Never listed by search engines: a parent gives the link to the people they choose.
 */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'A learner’s work', robots: { index: false, follow: false }, referrer: 'no-referrer' };

async function find(token: string): Promise<{ name: string; made: Made[] } | null> {
  if (!isId(token)) return null;
  const db = createAdminClient();
  const { data: share, error } = await db.from('portfolio_shares').select('student_id, expires_at').eq('token', token).maybeSingle();
  if (error) throw error;
  if (!share || new Date(share.expires_at) <= new Date()) return null;
  const { data: child, error: childError } = await db.from('portal_users').select('full_name, is_deleted').eq('id', share.student_id).maybeSingle();
  if (childError) throw childError;
  if (!child || child.is_deleted) return null;
  // A visitor sees a first name and the work. No surname, school, class or marks.
  const made = (await madeBy(db, share.student_id)).map((one) => ({ ...one, title: withoutSurname(one.title, child.full_name), about: one.about && withoutSurname(one.about, child.full_name) }));
  return { name: firstName(child.full_name), made };
}

export default async function SharedWorkPage({ params }: { params: Promise<{ token: string }> }) {
  const found = await find((await params).token);
  if (!found) {
    return (
      <main className="public-page-root flex min-h-[70vh] items-center justify-center bg-background px-4 text-foreground">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold">This link is closed</h1>
          <p className="mt-2 text-base text-muted-foreground">The parent stopped sharing, or the time is up. Ask the family for a new link.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="public-page-root overflow-x-clip bg-background text-foreground">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-10">
        <header>
          <h1 className="break-words text-3xl font-bold sm:text-4xl">What {found.name} has made</h1>
          <p className="mt-2 text-base text-muted-foreground">Learning to code with Rillcod. Shared by {found.name}’s parent.</p>
        </header>
        {!found.made.length ? <p className="text-base">Nothing here yet.</p> : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {found.made.map((one) => (
              <li key={one.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                {one.picture && <img src={one.picture} alt="" className="h-44 w-full object-cover" />}
                <div className="p-4">
                  <h2 className="break-words text-lg font-bold">{one.title}</h2>
                  <p className="text-sm text-muted-foreground">{one.kind}, {new Date(one.day).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}</p>
                  {one.about && <p className="mt-2 break-words text-base">{one.about}</p>}
                  {one.link && <a href={one.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary">Open it</a>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-border pt-6 text-sm text-muted-foreground">Want this for your child? <Link href="/" className="font-semibold text-primary">See what we teach</Link></p>
      </div>
    </main>
  );
}
