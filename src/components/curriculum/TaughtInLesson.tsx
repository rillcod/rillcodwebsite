'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { savePart, type Scheme } from '@/components/curriculum/TermSchemeView';
import { LessonGuide } from '@/components/curriculum/LessonGuide';
import { WeekStrip } from '@/components/classes/WeekStrip';
import { TeamTicks } from '@/components/teams/TeamTicks';
import { lessonToRecord, nextLesson, schemeCoverage } from '@/lib/academic/term-scheme';
import { buildSchemeHref } from '@/lib/curriculum/href';

interface ClassTopics { scheme: Scheme | null; schoolId: string | null; loading: boolean; failed: boolean; reload: () => void }

/** This class's own scheme for the term its register belongs to. */
export function useClassTopics(classId: string, termId: string | null | undefined, on: boolean): ClassTopics {
  const [state, setState] = useState<{ key: string; scheme: Scheme | null; schoolId: string | null; failed: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  const key = on && classId && termId ? `${classId}:${termId}` : '';
  useEffect(() => {
    if (!key) return;
    let current = true;
    void (async () => {
      const [id, term] = key.split(':');
      try {
        const res = await fetch(`/api/curricula/term-scheme?${new URLSearchParams({ class_id: id, term })}`, { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        // Never offer last term's topics for a lesson held in this one.
        const scheme = json.data.term === term ? (json.data.schemes as Scheme[]).find((item) => item.staff) ?? null : null;
        if (current) setState({ key, scheme, schoolId: json.data.schoolId ?? null, failed: false });
      } catch {
        if (current) setState({ key, scheme: null, schoolId: null, failed: true });
      }
    })();
    return () => { current = false; };
  }, [key, again]);
  const mine = state?.key === key ? state : null;
  return {
    scheme: mine?.scheme ?? null, schoolId: mine?.schoolId ?? null, loading: !!key && !mine, failed: !!mine?.failed,
    reload: useCallback(() => setAgain((n) => n + 1), []),
  };
}

const BUTTON = 'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl px-4 text-sm font-semibold disabled:opacity-50';

/** Asked right after the register is saved, so the scheme is ticked where the lesson is recorded. */
export function TaughtInLesson({ topics, classId, sessionId, askedWeek }: { topics: ClassTopics; classId: string; sessionId: string; /** The week of the class plan this register was opened from. */ askedWeek?: number | null }) {
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [finished, setFinished] = useState('');
  useEffect(() => { setPicked(''); setProblem(null); setFinished(''); }, [sessionId]);
  const { scheme } = topics;
  if (topics.loading) return null;
  if (topics.failed) {
    return (
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-5 text-sm">
        <p>The topics for this class could not be loaded.</p>
        <button type="button" onClick={topics.reload} className={`${BUTTON} border border-border bg-card`}>Try again</button>
      </div>
    );
  }
  if (!scheme?.staff) return null;

  const { held, sessions } = scheme.staff;
  const periods = scheme.staff.periods ?? 1;
  const { recorded, week, project } = lessonToRecord(scheme, held, sessions, sessionId, periods);
  const projectOf = (n: number) => `${scheme.id}:${n}:project`;
  // The week whose project time is still open. A class that meets twice does it in the second period.
  const projectWeek = project ? week : null;
  const owed = (scheme.carriedIn ?? []).filter((item) => !item.taught);
  const choices: Array<{ value: string; planId: string; week: number; text: string; project?: boolean }> = [
    ...(projectWeek === null ? [] : [{ value: projectOf(projectWeek), planId: scheme.id, week: projectWeek, project: true, text: `Project time for week ${projectWeek}: ${scheme.weeks.find((item) => item.week === projectWeek)?.topic ?? ''}` }]),
    ...owed.map((item) => ({ value: `${item.planId}:${item.week}`, planId: item.planId, week: item.week, text: `${item.topic} (from ${item.from})` })),
    ...scheme.weeks.filter((item) => !item.carried).map((item) => ({
      value: `${scheme.id}:${item.week}`, planId: scheme.id, week: item.week, text: `Week ${item.week}: ${item.topic}${item.taught ? ' (taught)' : ''}`,
    })),
  ];
  const asked = askedWeek && scheme.weeks.some((item) => item.week === askedWeek && !item.taught) ? `${scheme.id}:${askedWeek}` : '';
  const first = asked || (projectWeek !== null ? projectOf(projectWeek) : owed.length ? `${owed[0].planId}:${owed[0].week}` : week === null ? '' : `${scheme.id}:${week}`);
  const choice = choices.find((item) => item.value === (picked || first));
  const lesson = choice?.planId !== scheme.id ? 1 : choice.project ? nextLesson(held, choice.week, periods) : nextLesson(held, choice.week, sessions);
  const shown = choice?.planId === scheme.id ? scheme.weeks.find((item) => item.week === choice.week) : undefined;
  const topicOf = (n: number) => scheme.weeks.find((item) => item.week === n)?.topic ?? '';
  const next = schemeCoverage(scheme).next;

  const save = async (planId: string, weekNumber: number, session: number, taught: boolean) => {
    setBusy(true);
    const failed = await savePart(classId, { planId, week: weekNumber, session, taught, classSessionId: taught ? sessionId : null });
    setBusy(false);
    setProblem(failed);
    if (!failed) { setPicked(''); topics.reload(); }
  };
  const record = async () => {
    if (!choice) return;
    if (choice.planId === scheme.id) { await save(scheme.id, choice.week, lesson, true); return; }
    // A topic from last term is finished in one go, however many lessons it had.
    setBusy(true);
    let failed: string | null = null;
    for (let part = 1; part <= sessions && !failed; part += 1) {
      failed = await savePart(classId, { planId: choice.planId, week: choice.week, session: part, taught: true, classSessionId: sessionId });
    }
    setBusy(false);
    setProblem(failed);
    if (!failed) { setPicked(''); setFinished(choice.text); topics.reload(); }
  };

  return (
    <section aria-label="What was taught" className={`space-y-3 border-b border-border p-5 text-sm ${recorded ? 'bg-emerald-500/10' : 'bg-sky-500/10'}`}>
      {recorded ? (
        <>
          <p className="break-words leading-6"><strong>{sessions === 1 && recorded.session > 1 ? 'Project time in this lesson:' : 'Taught in this lesson:'}</strong> week {recorded.week}, {topicOf(recorded.week)}{sessions > 1 ? ` (lesson ${recorded.session} of ${sessions})` : ''}.</p>
          {projectWeek !== null
            ? <p className="break-words leading-6">Next period: learners work on the project for week {projectWeek}.</p>
            : next && <p className="break-words leading-6">Next lesson: {next.topic}.</p>}
          <button type="button" disabled={busy} onClick={() => void save(scheme.id, recorded.week, recorded.session, false)} className="min-h-11 font-semibold text-primary disabled:opacity-50">That is not right</button>
          <WeekStrip kind="plan" id={scheme.id} at={{ week: recorded.week, session: recorded.session }} />
          <TeamTicks classId={classId} planId={scheme.id} week={recorded.week} />
        </>
      ) : choices.length > 0 && (
        <>
          {finished && <p role="status" className="break-words leading-6"><strong>Marked as taught:</strong> {finished}.</p>}
          <label className="block font-semibold">{finished ? 'Did you teach anything else in this lesson?' : 'What did the class do in this lesson?'}
            <select value={choice?.value ?? ''} onChange={(event) => setPicked(event.target.value)}
              className="mt-2 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground sm:text-sm">
              {!choice && <option value="">Choose a topic</option>}
              {choices.map((item) => <option key={item.value} value={item.value}>{item.text}</option>)}
            </select>
          </label>
          {shown && <LessonGuide key={shown.week} week={shown} scheme={scheme} />}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || !choice} onClick={() => void record()} className={`${BUTTON} bg-primary text-primary-foreground`}>
              {busy ? 'Saving…' : choice?.project ? 'Yes, project time' : 'Mark as taught'}
            </button>
            {choice?.planId === scheme.id && sessions > 1 && <span>Lesson {lesson} of {sessions} for this topic</span>}
            <Link href={buildSchemeHref({ schoolId: topics.schoolId, classId, planId: scheme.id })} className="flex min-h-11 items-center font-semibold text-primary">See the scheme of work</Link>
          </div>
        </>
      )}
      {problem && <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">{problem}</p>}
    </section>
  );
}
