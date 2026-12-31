import 'server-only';
import { checkExamMaterialLock } from '@/lib/cbt/exam-material-lock';
import { coachQuestion } from '@/lib/learning/coach';
import { answersFor } from './team-work';
import { nextStep, type TeamProgress } from './teams';
import { helperTurn, talkOf, TEAM_TALK, type Said, type Talk } from './talk';

const ROW = 'id, status, scheduled_at, duration_minutes, host_seen_at';

/** The planned or open talk of a class. One whose time is up is closed here. */
export async function talkFor(db: any, classId: string): Promise<{ talk: Talk; seen: string | null } | null> {
  const { data, error } = await db.from('live_sessions').select(ROW).eq('class_id', classId).eq('platform', TEAM_TALK).in('status', ['scheduled', 'live']).maybeSingle();
  if (error) throw error;
  const talk = talkOf(data, Date.now());
  if (!talk) return null;
  if (talk.state !== 'over') return { talk, seen: data.host_seen_at };
  const { error: endError } = await db.from('live_sessions').update({ status: 'completed' }).eq('id', talk.id).eq('status', 'live');
  if (endError) throw endError;
  return null;
}

/** What was written in a talk, for one team or for the whole class, from a moment on. */
export async function saidIn(db: any, session: string, options: { team?: string; since?: string | null } = {}): Promise<Said[]> {
  let query = db.from('team_messages').select('id, group_id, student_id, kind, words, shown_at').eq('session_id', session).not('shown_at', 'is', null);
  if (options.team) query = query.eq('group_id', options.team);
  if (options.since) query = query.gte('shown_at', options.since);
  // The newest are the ones that matter if there are ever too many for one page.
  const { data, error } = await query.order('shown_at', { ascending: false }).limit(options.team ? 200 : 900);
  if (error) throw error;
  return (data as Said[]).reverse();
}

/** When a team goes quiet, one question to think about. Without AI they still get our own clue. */
export async function helpQuietTeam(db: any, input: { talk: Talk; team: string; progress: TeamProgress; mayAsk: () => Promise<boolean> }): Promise<void> {
  const { talk, team, progress } = input;
  const asks = answersFor(progress);
  if (!asks.length || talk.state !== 'open') return;
  const { data: lines, error } = await db.from('team_messages').select('kind, words, shown_at').eq('session_id', talk.id).eq('group_id', team).order('created_at', { ascending: true });
  if (error) throw error;
  const turn = helperTurn(lines, talk.at, Date.now());
  if (turn === null) return;
  // The first phone to arrive takes this turn. The others stop here.
  const claim = await db.from('team_messages').insert({ session_id: talk.id, group_id: team, kind: 'helper', words: '', turn }).select('id').single();
  if (claim.error) { if (claim.error.code === '23505') return; throw claim.error; }
  const ask = asks[turn % asks.length];
  const tried = lines.filter((one: Said) => one.kind === 'learner' && one.words).slice(-3).map((one: Said) => one.words).join('. ').slice(-280);
  let question: string | null = null;
  try {
    const open = tried && (await input.mayAsk()) && !(await checkExamMaterialLock(db, { userRole: 'student' })).locked;
    question = open ? await coachQuestion({ goal: nextStep(progress) ?? '', ask: ask.ask, example: ask.hint, tried }) : null;
  } catch (problem) { console.error('[team talk] helper', problem); }
  const { error: saveError } = await db.from('team_messages').update({ words: question ?? ask.think, shown_at: new Date().toISOString() }).eq('id', claim.data.id);
  if (saveError) throw saveError;
}
