import { after, NextRequest, NextResponse } from 'next/server';
import { checkExamMaterialLock } from '@/lib/cbt/exam-material-lock';
import { coachQuestion } from '@/lib/learning/coach';
import { readTeamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { decideStep } from '@/lib/teams/team-check';
import { asLines } from '@/lib/teams/talk';
import { helpQuietTeam, saidIn, talkFor } from '@/lib/teams/team-talk';
import { answersFor, currentStep, isReady, tidyAnswer, withAnswers, withHelp } from '@/lib/teams/team-work';
import { nextStep, readProgress, type TeamProgress } from '@/lib/teams/teams';
import { addIdea, boardFor, chooseIdea, likeIdea, mateKey, notForBoard, replyTo, sendReport, teamNews, type Mate } from '@/lib/teams/ideas';
import { changeProgress, classLessons, inTerm, stillHere } from '@/lib/teams/term-teams';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const allowed = async (key: string, max: number) => { try { await checkCustomRateLimit({ key, max, window: 600 }); return true; } catch { return false; } };

/**
 * { step, answers } — what the team wrote for the step it is on.
 * { step, help, tried? } — they are stuck on one question. What they tried gets one question back; without AI they keep our own clue.
 * { step, finished: true } — the team says it is done: the system checks it and opens the next step when it is sure.
 * { step, who, board: 'look' | 'idea' | 'like' | 'reply' | 'choose' | 'report' } — the ideas they share. `who` is the name they tapped.
 * { who, talk: 'look' | 'say', since?, words? } — the live talk, while their teacher has it open.
 * The signed link is the key; it can open no other team.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const id = readTeamLink((await params).token);
    if (!id) return reply({ error: 'This link is not right. Ask your teacher for a new one.' }, 404);
    const body = await req.json().catch(() => ({}));
    // A whole class behind one school connection saves together. A page that only looks again does not count.
    if (body.board !== 'look' && body.talk !== 'look' && !(await allowed(`my-team:${getClientIp(req)}`, 400))) return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429);
    const db = createAdminClient() as any;
    const step = String(body.step ?? '');

    if (typeof body.board === 'string' || typeof body.talk === 'string') {
      const { data: team, error } = await db.from('project_groups').select('name, class_id, progress, project_group_members(student_id, joined_at, portal_users!project_group_members_student_id_fkey(full_name, is_active, is_deleted))').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!team) return reply({ error: 'This team is not there any more. Ask your teacher for a new link.' }, 404);
      const mates: Mate[] = team.project_group_members.filter(stillHere).map((one: any) => ({ id: one.student_id, name: one.portal_users?.full_name ?? null }));
      const who = mates.find((one) => mateKey(one.id) === body.who)?.id;
      if (!who) return reply({ error: 'Tap your name first.' }, 400);
      if (body.talk) {
        const { talk } = (team.class_id && (await talkFor(db, team.class_id))) || { talk: null };
        if (body.talk === 'say') {
          if (talk?.state !== 'open') return reply({ error: talk?.state === 'away' ? 'Your teacher has stepped away. You can type again when they are back.' : 'The live talk has ended. Put your best idea in “Our ideas”.' }, 400);
          if (!(await allowed(`team-say:${id}:${who}`, 80))) return reply({ error: 'That is a lot of messages. Give the others a turn, then try again.' }, 429);
          const words = tidyAnswer(body.words);
          const stop = notForBoard(words, 1);
          if (stop) return reply({ error: stop }, 400);
          const { error: sayError } = await db.from('team_messages').insert({ session_id: talk.id, group_id: id, student_id: who, kind: 'learner', words, shown_at: new Date().toISOString() });
          if (sayError) throw sayError;
        }
        const said = talk && talk.state !== 'planned' ? await saidIn(db, talk.id, { team: id, since: typeof body.since === 'string' && !Number.isNaN(Date.parse(body.since)) ? body.since : null }) : [];
        if (talk?.state === 'open' && body.talk === 'look') after(() => helpQuietTeam(db, { talk, team: id, progress: readProgress(team.progress), mayAsk: async () => (await allowed(`team-coach:${id}`, 10)) && allowed('team-coach:all', 300) }).catch((problem) => console.error('[team talk]', problem)));
        return reply({ data: { talk, lines: asLines(said, mates, who) } });
      }
      const stamp = { id: crypto.randomUUID().slice(0, 8), at: new Date().toISOString() };
      const change = {
        look: null,
        idea: (now: TeamProgress) => addIdea(now, step, who, body.words, stamp),
        like: (now: TeamProgress) => likeIdea(now, step, body.idea, who),
        reply: (now: TeamProgress) => replyTo(now, step, body.idea, who, body.words, stamp),
        choose: (now: TeamProgress) => chooseIdea(now, step, body.idea, who),
        report: (now: TeamProgress) => sendReport(now, step, who, body.hard, stamp.at),
      }[body.board as 'look'] as ((now: TeamProgress) => { progress?: TeamProgress; problem?: string }) | null | undefined;
      if (change === undefined) return reply({ error: 'That did not work. Open the page again.' }, 400);
      const { progress, problem } = change ? await changeProgress(db, id, change) : { progress: readProgress(team.progress), problem: undefined };
      if (!progress) return reply({ error: problem }, 400);
      return reply({ data: { ...boardFor(progress, mates, who), news: teamNews(team.name, progress, mates) } });
    }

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
