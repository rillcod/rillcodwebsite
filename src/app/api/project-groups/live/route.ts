import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { tidyAnswer } from '@/lib/teams/team-work';
import { openClass } from '@/lib/teams/open-class';
import { saidIn, talkFor } from '@/lib/teams/team-talk';
import { asLines, TALK_MINUTES, TEAM_TALK } from '@/lib/teams/talk';
import { inTerm, stillHere } from '@/lib/teams/term-teams';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const failed = (error: unknown) => { console.error('[team talk]', error); return reply({ error: 'That did not work. Please try again.' }, 500); };

/** GET ?class&since — the talk of this class, and what every team wrote. Without an open one, the last one can be read. Looking keeps it open. */
export async function GET(req: NextRequest) {
  try {
    const params = new URL(req.url).searchParams;
    const { problem, db, room } = await openClass(params.get('class'));
    if (problem) return problem;
    const now = await talkFor(db, room.id);
    if (now && (now.talk.state === 'open' || now.talk.state === 'away') && (!now.seen || Date.now() - Date.parse(now.seen) > 40_000)) {
      const { error } = await db.from('live_sessions').update({ host_seen_at: new Date().toISOString() }).eq('id', now.talk.id).eq('status', 'live');
      if (error) throw error;
      now.talk.state = 'open';
    }
    let shown = now && now.talk.state !== 'planned' ? now.talk.id : null;
    let last: string | null = null;
    if (!now) {
      const { data, error } = await db.from('live_sessions').select('id, scheduled_at').eq('class_id', room.id).eq('platform', TEAM_TALK).eq('status', 'completed').order('scheduled_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      shown = data?.id ?? null; last = data?.scheduled_at ?? null;
    }
    const since = params.get('since');
    const [teams, said] = await Promise.all([
      inTerm(db.from('project_groups').select('id, project_group_members(student_id, portal_users!project_group_members_student_id_fkey(full_name, is_active, is_deleted))').eq('class_id', room.id), room.term_id),
      shown ? saidIn(db, shown, { since: since && !Number.isNaN(Date.parse(since)) ? since : null }) : [],
    ]);
    if (teams.error) throw teams.error;
    return reply({ data: { talk: now?.talk ?? null, last, teams: Object.fromEntries(teams.data.map((team: any) => {
      const mates = team.project_group_members.filter(stillHere).map((one: any) => ({ id: one.student_id, name: one.portal_users?.full_name ?? null }));
      return [team.id, asLines(said.filter((one) => one.group_id === team.id), mates, null)];
    })) } });
  } catch (error) { return failed(error); }
}

/** POST { class, do: 'start' | 'plan' | 'end' | 'say' | 'remove', minutes?, at?, words?, message? } */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { problem, db, me, room } = await openClass(body.class);
    if (problem) return problem;
    const now = await talkFor(db, room.id);
    const stamp = new Date().toISOString();

    if (body.do === 'start' || body.do === 'plan') {
      if (now && now.talk.state !== 'planned') return reply({ data: { ok: true } });
      const minutes = TALK_MINUTES.find((one) => one === Number(body.minutes)) ?? now?.talk.minutes ?? 20;
      const at = body.do === 'start' ? Date.now() : Date.parse(String(body.at ?? ''));
      if (body.do === 'plan' && (Number.isNaN(at) || at < Date.now() || at > Date.now() + 60 * 86_400_000)) return reply({ error: 'Choose a day and time that is still to come, within two months.' }, 400);
      const { count, error: countError } = await inTerm(db.from('project_groups').select('id', { count: 'exact', head: true }).eq('class_id', room.id), room.term_id);
      if (countError) throw countError;
      if (!count) return reply({ error: 'Make the teams first.' }, 400);
      const session = { scheduled_at: new Date(at).toISOString(), duration_minutes: minutes, status: body.do === 'start' ? 'live' : 'scheduled', host_id: me.id, host_seen_at: body.do === 'start' ? stamp : null };
      const { error } = now
        ? await db.from('live_sessions').update(session).eq('id', now.talk.id)
        : await db.from('live_sessions').insert({ ...session, title: `Team talk: ${room.name}`, description: 'The project teams think together by typing. No video.', class_id: room.id, school_id: room.school_id, platform: TEAM_TALK, session_url: null });
      // Two taps, or two teachers, at the same moment: the first one stands.
      if (error && error.code !== '23505') throw error;
      return reply({ data: { ok: true } });
    }
    if (body.do === 'remove') {
      if (!isId(body.message)) return reply({ error: 'Choose what to remove.' }, 400);
      const { data: ours, error: oursError } = await db.from('team_messages').select('id, live_sessions!inner(class_id)').eq('id', body.message).eq('live_sessions.class_id', room.id).maybeSingle();
      if (oursError) throw oursError;
      if (!ours) return reply({ error: 'That is not there any more.' }, 404);
      const { error } = await db.from('team_messages').update({ words: '', shown_at: stamp }).eq('id', body.message);
      if (error) throw error;
      return reply({ data: { ok: true } });
    }
    if (!now) return reply({ error: 'This talk has ended.' }, 400);
    if (body.do === 'end') {
      const { error } = await db.from('live_sessions').update({ status: now.talk.state === 'planned' ? 'cancelled' : 'completed' }).eq('id', now.talk.id);
      if (error) throw error;
      return reply({ data: { ok: true } });
    }
    if (body.do === 'say') {
      const words = tidyAnswer(body.words);
      if (!words || now.talk.state === 'planned') return reply({ error: words ? 'Start the talk first.' : 'Type what you want to say.' }, 400);
      const { data: teams, error } = await inTerm(db.from('project_groups').select('id').eq('class_id', room.id), room.term_id);
      if (error) throw error;
      const { error: sayError } = await db.from('team_messages').insert(teams.map((team: { id: string }) => ({ session_id: now.talk.id, group_id: team.id, student_id: null, kind: 'teacher', words, shown_at: stamp })));
      if (sayError) throw sayError;
      return reply({ data: { ok: true } });
    }
    return reply({ error: 'Open the page again and try once more.' }, 400);
  } catch (error) { return failed(error); }
}
