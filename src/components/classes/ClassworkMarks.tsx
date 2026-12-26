'use client';

import { useMemo, useState } from 'react';
import { bookMarkError, likelyWork, markOf, OUT_OF_CHOICES, startOutOf, toBook, toRecord, type Classwork, type SavedMark } from '@/lib/assignments/classwork-marks';

const AT_ONCE = 4;
const OTHER = 'other';

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'That did not save. Please try again.');
  return json;
}

/** One piece of work, every learner, marks as they are written in the exercise book. */
export function ClassworkMarks({ classId, courseId, works, marks, learners, startWith, onSaved, onClose }: {
  classId: string;
  courseId?: string | null;
  works: Classwork[];
  marks: SavedMark[];
  learners: Array<{ id: string; full_name?: string | null }>;
  /** The work to open first. Left out, it opens the newest work already due. */
  startWith?: string;
  onSaved: () => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [workId, setWorkId] = useState(() => startWith || likelyWork(works) || OTHER);
  const [outOf, setOutOf] = useState(() => { const first = works.find((row) => row.id === workId); return first ? startOutOf(first) : 10; });
  // Work just made here, until the class list has it too.
  const [made, setMade] = useState<Classwork | null>(null);
  const [title, setTitle] = useState('');
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const work = useMemo<Classwork>(() => works.find((row) => row.id === workId) ?? (made?.id === workId ? made : { id: OTHER, title, max_points: 100 }), [works, workId, made, title]);
  const sorted = useMemo(() => [...learners].sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? '')), [learners]);
  const recorded = (learnerId: string) => toBook(markOf(marks, workId, learnerId)?.grade, outOf, work);
  const shown = (learnerId: string) => typed[learnerId] ?? recorded(learnerId);
  // A box left empty is not sent. Emptying a saved mark takes that mark away.
  const changed = sorted.filter((row) => typed[row.id] !== undefined && typed[row.id] !== recorded(row.id));
  const wrong = sorted.some((row) => bookMarkError(shown(row.id), outOf));
  const choices = [...new Set([...OUT_OF_CHOICES, outOf])].sort((a, b) => a - b);

  const choose = (id: string) => {
    if (changed.length && !window.confirm('The marks you typed are not saved. Leave them?')) return;
    const next = works.find((row) => row.id === id);
    setWorkId(id);
    setOutOf(next ? startOutOf(next) : 10);
    setTyped({});
    setError('');
    setSaved('');
  };

  async function save() {
    setError('');
    setSaved('');
    if (wrong) return setError('One mark is too high or is not a number. Look for the red box.');
    if (workId === OTHER && !title.trim()) return setError('Write what the work was, for example "Loops, page 12".');
    setBusy('Saving');
    let target = work;
    try {
      if (workId === OTHER) {
        // Kept as class work the learners already did on paper, so it is not sent out to them as new work.
        const answer = await send('/api/assignments', 'POST', {
          title: title.trim(), class_id: classId, course_id: courseId || null, assignment_type: 'homework',
          max_points: 100, is_active: false, due_date: new Date().toISOString(), metadata: { target_class_id: classId, source: 'exercise_book' },
        });
        target = { id: answer.data.id, title: answer.data.title, max_points: answer.data.max_points };
        // Remembered at once, so pressing save again never makes the work twice.
        setMade(target);
        setWorkId(target.id);
        setTitle('');
      }
    } catch (cause) {
      setBusy('');
      return setError(cause instanceof Error ? cause.message : 'The work could not be made.');
    }

    const queue = [...changed];
    const total = queue.length;
    const failed: string[] = [];
    const kept: Record<string, string> = {};
    let done = 0;
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, total) }, async () => {
      for (let learner = queue.shift(); learner; learner = queue.shift()) {
        const old = markOf(marks, target.id, learner.id);
        try {
          await send(`/api/assignments/${target.id}/grade`, 'POST', {
            student_id: learner.id, grade: toRecord(typed[learner.id], outOf, target), from_exercise_book: true,
            ...(typed[learner.id].trim() ? { status: 'graded' } : {}),
            ...(old ? { feedback: old.feedback ?? null, expected_version: old.version } : {}),
          });
        } catch {
          failed.push(learner.full_name || 'Learner');
          kept[learner.id] = typed[learner.id];
        }
        done += 1;
        setBusy(`Saving: ${done} of ${total}`);
      }
    }));
    await onSaved();
    setTyped(kept);
    setBusy('');
    if (total > failed.length) setSaved(`${total - failed.length} ${total - failed.length === 1 ? 'mark' : 'marks'} saved. They count in the results.`);
    if (failed.length) setError(`Not saved for ${failed.join(', ')}. Their marks are still here. Press save again.`);
  }

  return (
    <section aria-label="Exercise book marks" className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-bold">Exercise book marks</h3>
          <button type="button" disabled={Boolean(busy)} onClick={() => { if (!changed.length || window.confirm('The marks you typed are not saved. Close anyway?')) onClose(); }} className="min-h-11 px-2 text-sm font-semibold text-primary disabled:opacity-50">Close</button>
        </div>
        <label className="block text-sm font-semibold">Which work?
          <select value={workId} disabled={Boolean(busy)} onChange={(event) => choose(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base">
            {made && !works.some((row) => row.id === made.id) && <option value={made.id}>{made.title}</option>}
            {works.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            <option value={OTHER}>Other work in the exercise book</option>
          </select>
        </label>
        {workId === OTHER && (
          <label className="block text-sm font-semibold">What was the work?
            <input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="Loops, page 12" className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" />
          </label>
        )}
        <label className="flex items-center gap-3 text-sm font-semibold">Marked out of
          <select value={outOf} disabled={Boolean(busy) || changed.length > 0} onChange={(event) => setOutOf(Number(event.target.value))} className="min-h-11 rounded-xl border border-border bg-background px-3 text-base disabled:opacity-60">
            {choices.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">Leave a box empty if the learner was away. Type 0 only if the work was not done.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {saved && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">{saved}</p>}

      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {sorted.map((learner, index) => {
          const problem = bookMarkError(shown(learner.id), outOf);
          return (
            <li key={learner.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="break-words font-semibold">{learner.full_name || 'Learner'}</p>
                {problem && <p className="text-sm text-rose-700 dark:text-rose-300">{problem}</p>}
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                <input data-book-mark={index} aria-label={`Mark for ${learner.full_name || 'learner'}`} inputMode="decimal" enterKeyHint="next" disabled={Boolean(busy)} value={shown(learner.id)}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => { const value = event.target.value.replace(/[^\d.]/g, ''); setSaved(''); setTyped((prev) => ({ ...prev, [learner.id]: value })); }}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); document.querySelector<HTMLInputElement>(`[data-book-mark="${index + 1}"]`)?.focus(); } }}
                  className={`min-h-11 w-16 rounded-xl border bg-background text-center text-base font-bold text-foreground ${problem ? 'border-rose-500' : 'border-border'}`} />
                / {outOf}
              </label>
            </li>
          );
        })}
        {!sorted.length && <li className="px-4 py-10 text-center text-sm text-muted-foreground">Add learners to this class first.</li>}
      </ul>

      {sorted.length > 0 && (
        <div className="sticky bottom-20 z-10 rounded-2xl border border-border bg-card p-3 shadow-lg md:bottom-4">
          <button type="button" disabled={Boolean(busy) || !changed.length} onClick={() => void save()} className="min-h-12 w-full rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50">
            {busy || (changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'mark' : 'marks'}` : 'Type a mark to save')}
          </button>
        </div>
      )}
    </section>
  );
}
