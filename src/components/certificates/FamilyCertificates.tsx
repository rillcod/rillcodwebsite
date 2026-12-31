'use client';

import { useCallback, useEffect, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import { partLabel } from '@/lib/academic/course-part';
import { longDate, properName, type Paper } from '@/lib/certificates/certificate';
import { CertificatePaper, printPapers } from './CertificatePaper';

const MAIN = 'inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-primary px-5 text-base font-bold text-primary-foreground sm:flex-none';
const PLAIN = 'inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl border border-border bg-card px-5 text-base font-bold sm:flex-none';

/** What a learner earned, or what a parent's children earned. */
export function FamilyCertificates({ parent }: { parent: boolean }) {
  const [papers, setPapers] = useState<Paper[] | null>(null);
  const [problem, setProblem] = useState('');
  const load = useCallback(() => { setProblem(''); ask('/api/certificates').then((data) => setPapers(data.papers)).catch((error) => setProblem(problemOf(error))); }, []);
  useEffect(load, [load]);
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">{parent ? 'Certificates' : 'My certificates'}</h1>
      {problem && <p role="alert" className="text-lg">{problem} <button type="button" onClick={load} className="min-h-11 font-bold text-primary">Try again</button></p>}
      {!papers && !problem && <p role="status" className="py-10 text-center text-lg text-muted-foreground">Finding certificates…</p>}
      {papers?.length === 0 && (
        <section className="space-y-2 rounded-3xl border border-border bg-card p-6 text-lg">
          <h2 className="text-xl font-bold">{parent ? 'No certificate yet' : 'Your first one goes here'}</h2>
          <p>{parent ? 'Your child earns one for each part of a course they finish with 50 or more.' : 'Finish one part of your course with 50 or more. Then the office signs your certificate and it shows here.'}</p>
          <p className="text-muted-foreground">Class work, projects, tests and coming to class all count.</p>
        </section>
      )}
      {papers?.map((paper) => (
        <article key={paper.id} className="space-y-3">
          <CertificatePaper paper={paper} />
          <div>
            <h2 className="break-words text-xl font-bold">{parent ? `${properName(paper.name)}, ` : ''}{paper.course}</h2>
            <p className="text-muted-foreground">{[paper.part && partLabel(paper.part), `Given ${longDate(paper.date)}`].filter(Boolean).join('. ')}</p>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => printPapers([paper])} className={MAIN}>Print it</button><a href={`/api/certificates/${paper.id}/download`} className={PLAIN}>Save it</a></div>
        </article>
      ))}
    </div>
  );
}
