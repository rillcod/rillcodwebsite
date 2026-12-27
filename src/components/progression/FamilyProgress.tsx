'use client';

import { useEffect, useState } from 'react';
import { LearningPathCard } from '@/components/progression/LearningPathCard';
import type { LearnerCourse } from '@/lib/server/learner-courses';

type Answer = { children: { full_name: string; user_id: string | null }[]; paths: LearnerCourse[] };

/** How far each course has gone, above the scheme it is counted from. For a learner, or a parent's children. */
export function FamilyProgress() {
  const [data, setData] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    void fetch('/api/progression/path-view', { cache: 'no-store' }).then(async (res) => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (live) { setData(json.data); setFailed(false); }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [again]);
  if (failed) {
    return (
      <p role="alert" className="rounded-2xl border border-border bg-card p-4 text-sm">
        The progress could not be loaded. <button type="button" onClick={() => setAgain((n) => n + 1)} className="min-h-11 font-semibold text-primary">Try again</button>
      </p>
    );
  }
  if (!data) return <div role="status" aria-label="Loading progress" className="h-40 animate-pulse rounded-2xl border border-border bg-card" />;
  if (!data.paths.length) return null;
  const name = (id: string) => (data.children.length > 1 ? data.children.find((child) => child.user_id === id)?.full_name : undefined);
  return (
    <section aria-label="Progress" className={`grid gap-3 ${data.paths.length > 1 ? 'md:grid-cols-2' : ''}`}>
      {data.paths.map((path) => <LearningPathCard key={path.id} path={path} learner={name(path.student_id)} />)}
    </section>
  );
}
