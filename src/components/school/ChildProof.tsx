'use client';

import Link from 'next/link';
import { BarList } from '@/components/charts/BarList';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { count, PART_NAMES } from '@/lib/school/answers';
import { helpReason, type PartKey, type SchoolLearner } from '@/lib/school/picture';

const ORDER: PartKey[] = ['theory', 'assessment', 'practical', 'classwork', 'assignments', 'attendance'];

/** One learner: the score, what it is made of, and what the teacher wrote. */
export function ChildProof({ learner, term, onClose }: { learner: SchoolLearner; term: string; onClose: () => void }) {
  const why = helpReason(learner);
  const parts = ORDER.filter((key) => learner.parts[key] != null);
  const [, name, year] = term.match(/^(.*?)\s*(\d{4}\/\d{4})$/) ?? ['', term, ''];
  const work = [learner.exams > 0 && count(learner.exams, 'online exam'), learner.works > 0 && count(learner.works, 'piece of work', 'pieces of work')].filter(Boolean).join(' and ');
  return (
    <Sheet title={learner.name} note={`${learner.className}, ${term}`} onClose={onClose}
      foot={learner.score != null && <Link href={`/dashboard/results?${new URLSearchParams({ student: learner.id, term: name, ...(year && { year }) })}`} className={MAIN_BUTTON}>Open the report card</Link>}>
      {learner.score == null ? <p className="text-base font-semibold">No result for this term yet.</p> : (
        <p className="flex items-baseline gap-3"><span className="text-5xl font-bold tabular-nums">{learner.score}%</span>
          {learner.before != null && <span className="text-base">{learner.score === learner.before ? 'the same as the term before' : `${learner.score > learner.before ? 'up' : 'down'} from ${learner.before}% the term before`}</span>}</p>
      )}
      {why && learner.score != null && learner.score >= 50 && <p className="text-base font-semibold">{why}</p>}
      {parts.length > 0 && <BarList label="What the score is made of" rows={parts.map((key) => ({ key, label: PART_NAMES[key], value: learner.parts[key]!, of: 100, says: `${learner.parts[key]}%` }))} />}
      {learner.attendance && <p className="text-base">Came to {learner.attendance.came} of {count(learner.attendance.marked, 'lesson')}.</p>}
      {work && <p className="text-base">Did {work} this term.</p>}
      {learner.good && <div><h3 className="text-base font-bold">What the teacher saw</h3><p className="mt-1 whitespace-pre-line break-words text-base leading-relaxed">{learner.good}</p></div>}
      {learner.next && <div><h3 className="text-base font-bold">What to work on</h3><p className="mt-1 whitespace-pre-line break-words text-base leading-relaxed">{learner.next}</p></div>}
    </Sheet>
  );
}
