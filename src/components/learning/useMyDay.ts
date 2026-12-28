'use client';

import { useCallback, useEffect, useState } from 'react';
import { filterByAssignmentSession, resolveAssignmentTermId } from '@/lib/assignments/session';
import { withTimeoutOrThrow } from '@/lib/async-timeout';
import { loadLearnerClassWeek, nextLessonInClassOrder, type LearnerClassWeek } from '@/lib/learning/lesson-plan-scope';
import { whatNow, type Task } from '@/lib/learning/today';
import { createClient } from '@/lib/supabase/client';
import type { MyTeam } from '@/components/projects/MyProjects';

export type MyExam = { id: string; title: string; duration_minutes: number | null; start_date: string | null; session_status: string | null; session_score: number | null };
export type Material = { id: string; title: string; lessonId: string; lessonTitle: string; examTitle: string | null };
export type MyMark = { id: string; title: string; percent: number };
export type MyDay = {
  tasks: Task[]; pack: LearnerClassWeek; done: Set<string>; team: MyTeam | null; cards: number; exams: MyExam[];
  materials: Material[]; lock: { locked: boolean; examTitle?: string }; marks: MyMark[]; handedIn: { sent: number; all: number };
};

const get = async (url: string) => { const res = await fetch(url, { cache: 'no-store' }); const json = await res.json().catch(() => ({})); if (!res.ok) throw new Error(url); return json; };

/** Everything a learner's own pages need, read once. The lesson and the assignments must load; the rest says so when it did not. */
export function useMyDay(id: string | undefined, classId: string | null) {
  const [day, setDay] = useState<MyDay | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'problem'>('loading');
  const [partly, setPartly] = useState(false);
  const [again, setAgain] = useState(0);
  const retry = useCallback(() => setAgain((n) => n + 1), []);

  useEffect(() => {
    if (!id) return;
    let live = true;
    setState('loading');
    void (async () => {
      const db = createClient() as any;
      let missed = false;
      const maybe = async <T,>(work: PromiseLike<T>, empty: T): Promise<T> => { try { return await withTimeoutOrThrow(Promise.resolve(work), 'late', 20_000); } catch { missed = true; return empty; } };
      const rows = async (query: PromiseLike<{ data: any[] | null; error: unknown }>) => { const { data, error } = await query; if (error) throw error; return data ?? []; };
      try {
        const [pack, done, set, exams, sittings, extra, groups, cards, graded, term] = await withTimeoutOrThrow(Promise.all([
          loadLearnerClassWeek(db, classId),
          rows(db.from('lesson_progress').select('lesson_id').eq('portal_user_id', id).eq('status', 'completed')),
          get('/api/assignments'),
          maybe(get('/api/cbt/exams'), { data: [] }), maybe(get('/api/cbt/sessions'), { data: [] }),
          maybe(get('/api/learning/priority-materials'), { materials: [], examLock: { locked: false } }),
          maybe(get('/api/project-groups'), { groups: [] }), maybe(get('/api/flashcards/stats'), { data: { due_today: 0 } }),
          maybe(rows(db.from('assignment_submissions').select('id, grade, assignments(title, max_points, term_id)').eq('portal_user_id', id).eq('status', 'graded').not('grade', 'is', null).order('submitted_at', { ascending: false }).limit(12)), []),
          maybe(resolveAssignmentTermId(db, {}), null),
        ]), 'late', 30_000);
        if (!live) return;
        const sat = new Map<string, any>();
        for (const one of sittings.data ?? []) if (one?.exam_id && !sat.has(one.exam_id)) sat.set(one.exam_id, one);
        const mine: MyExam[] = (exams.data ?? []).filter((exam: any) => exam?.is_active !== false && (!exam.end_date || Date.parse(exam.end_date) >= Date.now() || sat.has(exam.id)))
          .map((exam: any) => ({ id: exam.id, title: exam.title || 'Exam', duration_minutes: exam.duration_minutes ?? null, start_date: exam.start_date ?? null, session_status: sat.get(exam.id)?.status ?? null, session_score: typeof sat.get(exam.id)?.score === 'number' ? sat.get(exam.id).score : null }));
        const finished = new Set<string>(done.map((one: any) => one.lesson_id).filter(Boolean));
        const works = (set.data ?? []).filter((one: any) => one.is_active !== false);
        const team: MyTeam | null = groups.groups?.[0] ?? null;
        const due = Number(cards.data?.due_today ?? 0);
        setDay({
          pack, done: finished, team, cards: due, exams: mine, materials: extra.materials ?? [], lock: extra.examLock ?? { locked: false },
          tasks: whatNow({ exams: mine, lesson: nextLessonInClassOrder(pack.thisWeekLessons, finished), works, team, cards: due }, Date.now()),
          marks: filterByAssignmentSession(graded as any[], term).slice(0, 4).map((one: any) => ({ id: one.id, title: one.assignments?.title ?? 'My work', percent: Math.min(100, Math.round((Number(one.grade) / (Number(one.assignments?.max_points) || 100)) * 100)) })),
          handedIn: { all: works.length, sent: works.filter((one: any) => !['missing', 'draft', 'pending'].includes(one.assignment_submissions?.[0]?.status ?? 'missing')).length },
        });
        setPartly(missed); setState('ready');
      } catch (error) {
        console.error('[my day]', error);
        if (live) setState('problem');
      }
    })();
    return () => { live = false; };
  }, [id, classId, again]);
  return { day, state, partly, retry };
}
