'use client';

import { teamWorkIn } from '@/lib/teams/teams';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PracticeSheet, SENT_NOTE, useSheetPicture } from '@/components/curriculum/PracticeSheet';
import { CheckPractice, usePractice } from '@/components/practice/HomePractice';
import type { Scheme } from '@/components/curriculum/TermSchemeView';
import { lessonToRecord } from '@/lib/academic/term-scheme';
import { BEHIND_AFTER, behindMessage, joinNames, lessonsBehind, type LessonMark } from '@/lib/attendance/behind';
import { createClient } from '@/lib/supabase/client';
import { buildPracticeSheetHTML, practiceWords } from '@/lib/workbook/practice-sheet';
import { sendSheet } from '@/lib/workbook/sheet-picture';

type Learner = { id: string; full_name?: string | null };
const LOOK_BACK = 6;
const BUTTON = 'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-4 text-sm font-semibold disabled:opacity-50';
const PLAIN = `${BUTTON} border-border bg-card text-foreground hover:bg-muted`;

/**
 * One question after the register: who did not finish? The page works out the rest.
 * `sessions` are this lesson and the ones before it, newest first.
 */
export function NeedsHelp({ sessions, learners, className, scheme, registerTaken, saved }: {
  sessions: readonly string[]; learners: readonly Learner[]; className: string; scheme: Scheme | null; registerTaken: boolean;
  /** Turns true when the register is saved, so the names follow it. */
  saved: boolean;
}) {
  const key = sessions.slice(0, LOOK_BACK).join(',');
  const [state, setState] = useState<{ key: string; marks: LessonMark[] } | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async (isCurrent: () => boolean) => {
    if (!key) return;
    const { data, error } = await createClient().from('attendance')
      .select('session_id, user_id, status, needs_help').in('session_id', key.split(','));
    if (!isCurrent()) return;
    if (error) setProblem('The list of learners who need help could not be loaded.');
    else { setProblem(null); setState({ key, marks: data ?? [] }); }
  }, [key]);
  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => { current = false; };
  }, [load, registerTaken, saved]);

  const [seeing, setSeeing] = useState(false);
  const [note, setNote] = useState('');
  const marks = state?.key === key ? state.marks : null;
  const order = key.split(',');
  const today = order[0];
  const inClass = (id: string) => learners.some((item) => item.id === id);
  const name = (id: string) => learners.find((item) => item.id === id)?.full_name || 'Learner';
  const behind = marks && registerTaken
    ? [...lessonsBehind(marks, order)].filter(([id, count]) => count >= BEHIND_AFTER && inClass(id)).map(([id]) => name(id)).sort()
    : [];
  const recorded = scheme?.staff ? lessonToRecord(scheme, scheme.staff.held, scheme.staff.sessions, today).recorded : null;
  const topic = scheme?.weeks.find((week) => week.week === recorded?.week) ?? null;
  const html = useMemo(() => (scheme && topic ? buildPracticeSheetHTML(scheme, topic) : ''), [scheme, topic]);
  const { link, loading } = usePractice(topic ? scheme?.id : null, topic?.week);
  // The practice given at the lesson before this one, to look at while the class settles.
  const last = order.slice(1).map((id) => scheme?.staff?.held.find((row) => row.classSessionId === id)).find(Boolean);
  const lastTopic = scheme?.weeks.find((week) => week.week === last?.week);
  const { picture, drawing } = useSheetPicture(html, topic ? `Practice ${topic.topic}` : '');
  if (!marks) return problem ? <p role="alert" className="border-b border-border p-5 text-sm">{problem}</p> : null;

  const before = [...lessonsBehind(marks, order.slice(1)).keys()].filter(inClass);
  const present = marks.filter((mark) => mark.session_id === today && mark.user_id && inClass(mark.user_id) && ['present', 'late'].includes(mark.status ?? ''))
    .sort((a, b) => name(a.user_id!).localeCompare(name(b.user_id!)));

  const toggle = async (mark: LessonMark) => {
    const id = mark.user_id!;
    const needs = !mark.needs_help;
    setBusy(id);
    setProblem(null);
    try {
      const res = await fetch('/api/attendance/upsert', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: [{ session_id: today, user_id: id, status: mark.status, needs_help: needs }] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That could not be saved. Please try again.');
      setState((old) => old && { ...old, marks: old.marks.map((item) => (item.session_id === today && item.user_id === id ? { ...item, needs_help: needs } : item)) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Check your internet and try again.');
    } finally {
      setBusy('');
    }
  };
  const words = behindMessage({ names: behind, className, practice: topic && practiceWords(topic, link, scheme ?? undefined) });
  const send = (message: string) => void sendSheet(message, picture).then((result) => setNote(SENT_NOTE[result] ?? ''));

  if (!before.length && !registerTaken && !lastTopic) return null;
  return (
    <section aria-label="Learners who need help" className="space-y-4 border-b border-border p-5 text-sm">
      {before.length > 0 && <p className="break-words leading-6"><strong>Help first in this lesson:</strong> {joinNames(before.map(name))}. They missed the last one or did not finish.</p>}
      {scheme && lastTopic && lastTopic.week !== topic?.week && <CheckPractice planId={scheme.id} week={lastTopic.week} topic={lastTopic.topic} learners={learners} />}
      {registerTaken && present.length > 0 && (
        <fieldset>
          <legend className="font-semibold">Who did not finish the task?</legend>
          <p className="text-muted-foreground">Tap their names. If everyone finished, leave it.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {present.map((mark) => (
              <button key={mark.user_id} type="button" aria-pressed={!!mark.needs_help} disabled={busy === mark.user_id} onClick={() => void toggle(mark)}
                className={mark.needs_help ? `${BUTTON} border-amber-500 bg-amber-500/20 text-foreground` : PLAIN}>
                {mark.needs_help ? '✓ ' : ''}{name(mark.user_id!)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {registerTaken && scheme && topic && (
        <div className="space-y-2">
          <p className="font-semibold">Home practice for everyone</p>
          <p className="text-muted-foreground">Five quick questions on any phone, with no password. Homes without a phone use an exercise book.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={drawing || loading} onClick={() => send(practiceWords(topic, link, scheme, teamWorkIn(scheme.courseTitle, scheme.weeks, topic)))} className={`${BUTTON} border-transparent bg-primary text-primary-foreground`}>Send to the class</button>
            <button type="button" onClick={() => setSeeing(true)} className={PLAIN}>See it first</button>
          </div>
          {seeing && <PracticeSheet scheme={scheme} week={topic} planId={scheme.id} onClose={() => setSeeing(false)} />}
        </div>
      )}
      {note && <p role="status">{note}</p>}
      {behind.length > 0 && (
        <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="break-words leading-6"><strong>{BEHIND_AFTER} lessons behind:</strong> {joinNames(behind)}. Tell the school now. The message is ready.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={drawing || loading} onClick={() => send(words)} className={`${BUTTON} border-transparent bg-primary text-primary-foreground`}>Send to the school</button>
          </div>
          {!topic && <p className="text-muted-foreground">Mark what you taught first, so the message can say what to practise.</p>}
        </div>
      )}
      {problem && <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">{problem}</p>}
    </section>
  );
}
