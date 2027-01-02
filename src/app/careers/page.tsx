import Link from 'next/link';
import { brandContact } from '@/config/brand';
import { jobSubject, readJobs } from '@/lib/careers/jobs';
import { loadRules } from '@/lib/config/platform-rules';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const applyHref = (title?: string) => `/contact?subject=${encodeURIComponent(jobSubject(title))}`;
const BUTTON = 'inline-flex min-h-12 items-center justify-center rounded-xl px-6 text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';

/** The open jobs are what the office typed in Settings, under Jobs. */
export default async function CareersPage() {
  const jobs = await loadRules(createAdminClient() as any, 'lms.ops.careers').then((rules) => readJobs(rules.open_jobs)).catch((cause) => {
    console.error('[careers]', cause);
    return null;
  });
  return (
    <main className="min-h-dvh bg-background px-4 py-10 text-foreground sm:py-14">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-bold leading-tight sm:text-4xl">Work with us</h1>
        <p className="mt-2 text-lg">We teach coding, AI and robotics to children, in schools and online.</p>
        {jobs?.length ? (
          <>
            <ul className="mt-8 space-y-4">
              {jobs.map((job) => (
                <li key={job.title} className="rounded-2xl border border-border bg-card p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6">
                  <div className="min-w-0">
                    <h2 className="break-words text-xl font-bold">{job.title}</h2>
                    {job.about && <p className="mt-1 break-words text-base">{job.about}</p>}
                  </div>
                  <Link href={applyHref(job.title)} className={`${BUTTON} mt-4 w-full shrink-0 bg-primary text-primary-foreground hover:opacity-90 sm:mt-0 sm:w-auto`}>Apply</Link>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-base">When you apply, tell us what you can teach or do, where you have worked, and when you are free. You can also send your CV to <a href={`mailto:${brandContact.email}?subject=${encodeURIComponent(jobSubject())}`} className="break-words font-semibold text-primary underline underline-offset-4">{brandContact.email}</a>.</p>
          </>
        ) : (
          <div className="mt-8 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <p className="text-base">{jobs ? 'No job is open right now. You can still tell us about yourself, and we will keep your details for when one opens.' : 'The open jobs could not be loaded. Please try again in a few minutes, or write to us.'}</p>
            <Link href={applyHref()} className={`${BUTTON} mt-4 border border-primary text-primary hover:bg-primary/5`}>Write to us</Link>
          </div>
        )}
      </div>
    </main>
  );
}
