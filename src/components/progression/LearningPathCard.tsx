import { ProgressBar } from '@/components/curriculum/ProgressBar';

export type LearningPathCardItem = {
  id: string;
  course_title: string;
  program_name: string;
  term_label: string;
  part_label: string;
  weeks_taught: number;
  weeks_total: number;
  percent: number;
  last_topic: string | null;
  next_topic: string | null;
  work_marked: number;
  /** Null until the result is published. */
  result: { grade: string | null; score: number | null } | null;
};

/** How far a learner's class has gone in a course, in words a parent understands. */
export function LearningPathCard({ path, learner }: { path: LearningPathCardItem; /** Named when a parent has more than one child here. */ learner?: string }) {
  const result = path.result
    ? [path.result.grade, path.result.score != null && `${Math.round(path.result.score)}%`].filter(Boolean).join(', ') || 'Ready'
    : 'Not out yet';
  return (
    <article className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div>
        {learner && <p className="break-words text-sm font-semibold text-primary">{learner}</p>}
        <h2 className="break-words text-lg font-bold">{path.course_title}</h2>
        <p className="text-sm text-muted-foreground">{[path.part_label, path.term_label].filter(Boolean).join(' · ')}</p>
      </div>
      <p className="font-semibold">{path.weeks_total ? `${path.weeks_taught} of ${path.weeks_total} weeks taught` : 'The topics are being prepared'}</p>
      <ProgressBar percent={path.percent} label={`${path.course_title}, weeks taught`} />
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {path.last_topic && <div><dt className="text-muted-foreground">Last topic taught</dt><dd className="break-words font-semibold">{path.last_topic}</dd></div>}
        {path.next_topic && <div><dt className="text-muted-foreground">Next topic</dt><dd className="break-words font-semibold">{path.next_topic}</dd></div>}
        <div><dt className="text-muted-foreground">Work marked</dt><dd className="font-semibold">{path.work_marked || 'None yet'}</dd></div>
        <div><dt className="text-muted-foreground">Result</dt><dd className="font-semibold">{result}</dd></div>
      </dl>
    </article>
  );
}
