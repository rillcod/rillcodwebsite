import { NextRequest, NextResponse } from 'next/server';
import { checkExamMaterialLock } from '@/lib/cbt/exam-material-lock';
import { coachQuestion } from '@/lib/learning/coach';
import { readTeamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { decideStep } from '@/lib/teams/team-check';
import { answersFor, currentStep, isReady, withAnswers, withHelp } from '@/lib/teams/team-work';
import { nextStep, readProgress } from '@/lib/teams/teams';
import { changeProgress, classLessons, inTerm } from '@/lib/teams/term-teams';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const allowed = async (key: string, max: number) => { try { await checkCustomRateLimit({ key, max, window: 600 }); return true; } catch { return false; } };

/**
 * { step, answers } — what the team wrote for the step it is on.
 * { step, help, tried? } — they are stuck on one question. What they tried gets one question back; without AI they keep our own clue.
 * { step, finished: true } — the team says it is done: the system checks it and opens the next step when it is sure.
 * The signed link is the key; it can open no other team.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const id = readTeamLink((await params).token);
    if (!id) return reply({ error: 'This link is not right. Ask your teacher for a new one.' }, 404);
    // A whole class behind one school connection saves together.
    if (!(await allowed(`my-team:${getClientIp(req)}`, 400))) return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429);
    const body = await req.json().catch(() => ({}));
    const db = createAdminClient() as any;
    const step = String(body.step ?? '');

    if (typeof body.help === 'string') {
      let item: ReturnType<typeof answersFor>[number] | undefined;
      const { progress, problem } = await changeProgress(db, id, (now) => {
        item = step === currentStep(now) ? answersFor(now).find((one) => one.key === body.help) : undefined;
        return item ? { progress: withHelp(now, step, item.key) } : { problem: 'Open the page again to see the next step.' };
      });
      if (!progress || !item) return reply({ error: problem }, 400);
      const tried = typeof body.tried === 'string' ? body.tried.slice(0, 280) : '';
      // Each team, and the whole school day, has a limit, so one page cannot use up the help of everyone else.
      const open = tried && (await allowed(`team-coach:${id}`, 10)) && (await allowed('team-coach:all', 300)) && !(await checkExamMaterialLock(db, { userRole: 'student' })).locked;
      const question = open ? await coachQuestion({ goal: nextStep(progress) ?? '', ask: item.ask, example: item.hint, tried }).catch(() => null) : null;
      return reply({ data: { question } });
    }

    if (body.finished === true) {
      const { data: team, error } = await db.from('project_groups').select('class_id, term_id, progress').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!team) return reply({ error: 'This team is not there any more. Ask your teacher for a new link.' }, 404);
      const progress = readProgress(team.progress);
      // Somebody else in the team, or the teacher, was first.
      if (step !== currentStep(progress)) return reply({ data: { open: true, next: nextStep(progress) } });

      const lessons = team.class_id ? await classLessons(db, team.class_id, team.term_id).catch(() => null) : null;
      const { data: rest, error: restError } = team.class_id ? await inTerm(db.from('project_groups').select('progress').eq('class_id', team.class_id).neq('id', id), team.term_id) : { data: [], error: null };
      if (restError) throw restError;
      const others = (rest ?? []).map((one: { progress: unknown }) => one.progress);
      const day = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
      const sure = decideStep(progress, lessons, others, day);
      if (!sure.open) return reply({ data: sure });
      const saved = await changeProgress(db, id, (now) => {
        // The answers may have changed while they were being read.
        if (step !== currentStep(now)) return { progress: now };
        const again = decideStep(now, lessons, others, day);
        return again.open ? { progress: { ...now, done: [...now.done, step], auto: [...(now.auto ?? []), step], autoDay: day } } : { problem: again.say };
      });
      if (!saved.progress) return reply({ data: { open: false, say: saved.problem } });
      return reply({ data: { open: true, next: nextStep(saved.progress) } });
    }

    const { progress, problem } = await changeProgress(db, id, (now) => withAnswers(now, step, body.answers));
    if (!progress) return reply({ error: problem }, 400);
    return reply({ data: { ready: isReady(progress) } });
  } catch (error) {
    console.error('[my-team]', error);
    return reply({ error: 'That was not saved. Please try again.' }, 500);
  }
}
