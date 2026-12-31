'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PlaygroundHome, type FromLesson, type Saved, type Waiting } from '@/components/lab/PlaygroundHome';
import { Workspace, type Open, type Task } from '@/components/lab/Workspace';
import { useLearnerClass } from '@/components/learning/ClassSwitch';
import { useAuth } from '@/contexts/auth-context';
import { matchesAssignmentSession, resolveAssignmentTermId } from '@/lib/assignments/session';
import { learnerSubmissionState } from '@/lib/assignments/learner-state';
import { STARTER_CODE } from '@/lib/lab/starter-code';
import { codeHandedIn, codeIn, isPlayLanguage, languageName, type PlayLanguage, type Term } from '@/lib/lab/work';
import { loadLearnerClassWeek } from '@/lib/learning/lesson-plan-scope';
import { kidLook } from '@/lib/learning/today';
import { createClient } from '@/lib/supabase/client';

const LESSON = 'id, title, curriculum_week_number, content_layout, lesson_notes';
const asLesson = (row: any): FromLesson => ({ lessonId: row.id, title: row.title, week: row.curriculum_week_number ?? null, pieces: codeIn(row) });
const fresh = (language: PlayLanguage, more: Partial<Open> = {}): Open => {
  const code = more.code ?? STARTER_CODE[language];
  return { key: crypto.randomUUID(), id: null, language, title: `My ${languageName(language)}`, xml: null, lessonId: null, assignmentId: null, owner: null, ...more, code, start: code };
};
const opened = (work: Saved & { learner?: string | null }): Open => ({
  key: work.id, id: work.id, language: isPlayLanguage(work.language) ? work.language : 'python', title: work.title, code: work.code ?? '', xml: work.blocks_xml, start: STARTER_CODE[work.language] ?? '',
  lessonId: work.lesson_id, assignmentId: work.assignment_id, owner: work.learner ?? null,
});
async function get(url: string) {
  const res = await fetch(url, { cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'This did not open. Please try again.');
  return json.data;
}

/** One place to make things: begins from the week's lesson, saves by itself, and keeps work by term. */
export default function PlaygroundPage() {
  const { profile, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [assignmentId, lessonId, projectId, asked] = ['assignmentId', 'lessonId', 'project', 'lang'].map((name) => params.get(name));
  const userId = profile?.id, role = profile?.role;
  const staff = role === 'admin' || role === 'teacher';
  const { classId } = useLearnerClass(profile?.class_id);

  const [terms, setTerms] = useState<Term[]>([]);
  const [mine, setMine] = useState<Saved[] | null>(null);
  const [lessons, setLessons] = useState<FromLesson[]>([]);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [problem, setProblem] = useState(false);
  const [chosen, setChosen] = useState<PlayLanguage | null>(isPlayLanguage(asked) ? asked : asked === 'blockly' ? 'python' : null);
  const [open, setOpen] = useState<Open | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const [opening, setOpening] = useState<string | null>(assignmentId || lessonId || projectId ? 'Opening…' : null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let here = true;
    const db = createClient() as any;
    setProblem(false);
    get('/api/lab/projects').then((rows) => { if (here) setMine(rows ?? []); }).catch(() => { if (here) setProblem(true); });
    void db.from('academic_terms').select('id, term_label, academic_year, start_date, end_date').order('start_date').then(({ data }: any) => { if (here) setTerms(data ?? []); });
    return () => { here = false; };
  }, [userId, again]);

  useEffect(() => {
    if (!userId || role !== 'student') return;
    let here = true;
    const db = createClient() as any;
    void (async () => {
      const week = await loadLearnerClassWeek(db, classId);
      const ids = week.thisWeekLessons.map((lesson: any) => lesson.id);
      if (ids.length) {
        const { data } = await db.from('lessons').select(LESSON).in('id', ids);
        if (here) setLessons((data ?? []).map(asLesson));
      } else if (here) setLessons([]);
    })().catch(() => {});
    void (async () => {
      const [term, set] = await Promise.all([resolveAssignmentTermId(db, { classId: classId ?? null }), get('/api/assignments')]);
      const rows = (set ?? []).filter((one: any) => one.assignment_type === 'coding' && one.is_active !== false && matchesAssignmentSession(one.term_id, term, true))
        .filter((one: any) => { const sent = (one.assignment_submissions ?? []).find((row: any) => row.portal_user_id === userId); return sent?.status === 'returned_for_revision' || !['review', 'complete'].includes(learnerSubmissionState(sent?.status)); });
      if (here) setWaiting(rows.slice(0, 6).map((one: any) => ({ id: one.id, title: one.title, due: one.due_date })));
    })().catch(() => {});
    return () => { here = false; };
  }, [userId, role, classId]);

  // A link that names a piece of work, a lesson or home practice opens it at once.
  useEffect(() => {
    if (!userId || (!assignmentId && !lessonId && !projectId)) return;
    let here = true;
    setOpening('Opening…');
    void (async () => {
      let next: Open | null = null, job: Task | null = null;
      if (projectId) next = opened(await get(`/api/lab/projects/${projectId}`));
      else if (assignmentId) {
        const [data, saved] = await Promise.all([get(staff ? `/api/assignments/${assignmentId}` : `/api/assignments/${assignmentId}/student`), get('/api/lab/projects').catch(() => [])]);
        if (!data) throw new Error('This home practice did not open. Please try again.');
        const sent = staff ? null : (data.assignment_submissions ?? []).find((row: any) => !row.portal_user_id || row.portal_user_id === userId) ?? null;
        job = { ...data, work: sent };
        const before = (saved ?? []).find((work: Saved) => work.assignment_id === assignmentId);
        next = before ? opened(before) : fresh('python', { title: data.title, assignmentId, code: codeHandedIn(sent?.submission_text) ?? data.starter_code ?? undefined });
      } else {
        const { data } = await (createClient() as any).from('lessons').select(LESSON).eq('id', lessonId).maybeSingle();
        if (!data) throw new Error('This lesson did not open. Please try again.');
        const lesson = asLesson(data), first = lesson.pieces[0];
        if (first) next = fresh(first.language, { title: lesson.title, lessonId, code: first.code });
        setLessons((old) => (old.some((one) => one.lessonId === lesson.lessonId) ? old : [lesson, ...old]));
      }
      if (here) { setTask(job); setOpen(next); setOpening(null); }
    })().catch((error) => { if (here) setOpening(error instanceof Error ? error.message : 'This did not open. Please try again.'); });
    return () => { here = false; };
  }, [userId, staff, assignmentId, lessonId, projectId]);

  const home = useCallback(() => {
    setOpen(null); setTask(null); setOpening(null);
    if (assignmentId || lessonId || projectId) router.replace('/dashboard/playground');
  }, [router, assignmentId, lessonId, projectId]);
  const onSaved = useCallback((work: Saved) => setMine((old) => [work, ...(old ?? []).filter((one) => one.id !== work.id)]), []);
  const onDeleted = useCallback((id: string) => { setMine((old) => (old ?? []).filter((one) => one.id !== id)); home(); }, [home]);

  const frame = 'flex min-h-0 flex-1 flex-col bg-background text-foreground';
  if (loading || !profile) return <div className={frame}><p role="status" className="m-auto text-muted-foreground">Opening the Playground…</p></div>;
  if (opening) return <div className={frame}><div className="m-auto space-y-3 p-6 text-center"><p role="status">{opening}</p>{opening !== 'Opening…' && <button type="button" onClick={home} className="min-h-11 font-semibold text-primary">Go to the Playground</button>}</div></div>;
  if (open) return <div className={frame}><Workspace key={open.key} open={open} task={task} staff={staff} onLeave={home} onSaved={onSaved} onDeleted={onDeleted} /></div>;
  const lastLanguage = mine?.length ? mine[0].language : null;
  const pick = chosen ?? lessons.flatMap((lesson) => lesson.pieces)[0]?.language ?? (isPlayLanguage(lastLanguage) ? lastLanguage : kidLook(profile.grade_level) ? 'scratch' : 'python');
  return (
    <div className={frame}>
      <PlaygroundHome today={new Date(Date.now() + 3_600_000).toISOString()} terms={terms} lessons={lessons} waiting={waiting} mine={mine} staff={staff} pick={pick} onPick={setChosen}
        onOpen={(work) => setOpen(opened(work))} onNew={({ language, ...more }) => setOpen(fresh(language, more))} problem={problem} onRetry={() => setAgain((n) => n + 1)} />
    </div>
  );
}
