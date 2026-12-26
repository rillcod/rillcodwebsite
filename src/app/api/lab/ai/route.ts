import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { CF_CODE_MODELS, cloudflareGenerateText, cloudflareIsSafe } from '@/lib/ai/cloudflare-ai';
import { parseGrade } from '@/lib/classes/naming';
import { ALL_ASKS_A_DAY, ASKS_A_DAY, CHANGE_LIMIT, codeIn, isBuildLanguage, markAnswers, privateWords, promptFor, questionsFor, sameCode, unsafeCode, type BuildLanguage } from '@/lib/lab/build-with-ai';
import { classLevel, playLevel } from '@/lib/practice/steps';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { checkCustomRateLimit } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Me = { id: string; staff: boolean; admin: boolean; closed: string | null };
type Build = { id: string; language: BuildLanguage; ask: string; code: string; understood_at: string | null };
const text = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
/** Midnight in Nigeria, so a new day of asks starts when the learner's day does. */
const today = () => new Date(`${new Date(Date.now() + 3_600_000).toISOString().slice(0, 10)}T00:00:00+01:00`).toISOString();

async function whoAsks(db: any): Promise<Me | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data: me, error } = await db.from('portal_users').select('id, role, grade, section_class, class_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (!me?.is_active || me.is_deleted || !['admin', 'teacher', 'student'].includes(me.role)) return null;
  if (me.role !== 'student') return { id: me.id, staff: true, admin: me.role === 'admin', closed: null };
  let older = [me.grade, me.section_class].some((grade) => parseGrade(grade) && playLevel(grade) === 'older');
  if (!older && ![me.grade, me.section_class].some((grade) => parseGrade(grade)) && me.class_id) {
    const { data: group } = await db.from('classes').select('name').eq('id', me.class_id).maybeSingle();
    older = classLevel(group?.name ?? '').level === 'older';
  }
  return { id: me.id, staff: false, admin: false, closed: older ? null : 'Building with AI opens in JSS 1. Your teacher can do it with your class.' };
}

const view = (build: Build) => ({ id: build.id, language: build.language, ask: build.ask, code: build.code, questions: questionsFor(build.code, build.language, build.id) });
const lastBuild = async (db: any, me: Me, language: BuildLanguage): Promise<Build | null> => {
  const { data, error } = await db.from('ai_builds').select('id, language, ask, code, understood_at').eq('user_id', me.id).eq('language', language).order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
};
const askedToday = async (db: any, id?: string): Promise<number> => {
  let query = db.from('ai_builds').select('id', { count: 'exact', head: true }).gte('created_at', today());
  if (id) query = query.eq('user_id', id);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
};

/** What a teacher's learners asked for lately, and what they said about the code. */
async function recentFor(db: any, me: Me) {
  let query = db.from('ai_builds').select('id, ask, language, words, checked, understood_at, created_at, portal_users!ai_builds_user_id_fkey!inner(full_name, role, class_id)').eq('portal_users.role', 'student');
  if (!me.admin) {
    const { data: groups, error } = await db.from('classes').select('id').eq('teacher_id', me.id);
    if (error) throw error;
    if (!groups?.length) return [];
    query = query.in('portal_users.class_id', groups.map((group: { id: string }) => group.id));
  }
  const { data, error } = await query.order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return (data ?? []).map((row: any) => ({ id: row.id, name: row.portal_users?.full_name ?? 'Learner', ask: row.ask, language: row.language, words: row.words, checked: row.checked, understood: Boolean(row.understood_at), at: row.created_at }));
}

/** GET ?language=html — can this person ask, how many asks are left, and any code still to be read. */
export async function GET(req: NextRequest) {
  try {
    const language = req.nextUrl.searchParams.get('language');
    if (!isBuildLanguage(language)) return reply({ error: 'Choose Python, JavaScript, HTML or Robotics first.' }, 400);
    const db = createAdminClient() as any;
    const me = await whoAsks(db);
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const { closed } = me;
    const [asked, last, recent] = await Promise.all([askedToday(db, me.id), closed ? null : lastBuild(db, me, language), me.staff ? recentFor(db, me) : []]);
    return reply({ data: { staff: me.staff, closed, left: me.staff ? null : Math.max(0, ASKS_A_DAY - asked), waiting: last && !last.understood_at && !me.staff ? view(last) : null, recent } });
  } catch (error) {
    console.error('[build with ai]', error);
    return reply({ error: 'That did not load. Please try again.' }, 500);
  }
}

/** POST { step: 'ask', language, make, who, must, change?, code? } or { step: 'read', id, answers, words, checked } */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const db = createAdminClient() as any;
    const me = await whoAsks(db);
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    if (body.step === 'read') return await read(db, me, body);
    if (body.step === 'ask') return await ask(db, me, body);
    return reply({ error: 'Choose what to do first.' }, 400);
  } catch (error) {
    console.error('[build with ai]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}

async function read(db: any, me: Me, body: any) {
  if (!isId(body.id)) return reply({ error: 'Ask AI for something first.' }, 400);
  const { data: build, error } = await db.from('ai_builds').select('id, language, ask, code, understood_at').eq('id', body.id).eq('user_id', me.id).maybeSingle();
  if (error) throw error;
  if (!build) return reply({ error: 'Ask AI for something first.' }, 404);
  const marks = markAnswers(build.code, build.language, build.id, Array.isArray(body.answers) ? body.answers : []);
  if (body.words === undefined) return reply({ data: { marks } });
  const words = text(body.words, 400), checked = text(body.checked, 400);
  if (!marks.every(Boolean)) return reply({ error: 'Answer the questions about the code first.' }, 400);
  if (words.split(' ').length < 5) return reply({ error: 'Say a little more about what the code does.' }, 400);
  if (checked.split(' ').length < 3) return reply({ error: 'Say what you tried and what you found.' }, 400);
  const problem = privateWords(`${words} ${checked}`);
  if (problem) return reply({ error: problem }, 400);
  const { error: saveError } = await db.from('ai_builds').update({ words, checked, understood_at: build.understood_at ?? new Date().toISOString() }).eq('id', build.id);
  if (saveError) throw saveError;
  return reply({ data: { marks, code: build.code } });
}

async function ask(db: any, me: Me, body: any) {
  if (me.closed) return reply({ error: me.closed }, 403);
  const language = body.language;
  if (!isBuildLanguage(language)) return reply({ error: 'Choose Python, JavaScript, HTML or Robotics first.' }, 400);
  const make = text(body.make, 300), who = text(body.who, 100), must = text(body.must, 400);
  if (make.split(' ').length < 3) return reply({ error: 'Say a little more about what you want.' }, 400);
  if (body.change !== true && (!who || !must)) return reply({ error: 'Say who it is for and what it must do.' }, 400);
  const before = body.change === true && typeof body.code === 'string' ? body.code.trim() : '';
  if (before.length > CHANGE_LIMIT) return reply({ error: 'This code is too long for AI to change. Ask for a small new part instead.' }, 400);
  const wanted = body.change === true ? make : `Make: ${make}\nFor: ${who}\nIt must: ${must}`;
  const problem = privateWords(`${wanted}\n${before}`);
  if (problem) return reply({ error: problem }, 400);

  const [mine, everyone, last] = await Promise.all([askedToday(db, me.id), askedToday(db), lastBuild(db, me, language)]);
  if (!me.staff) {
    if (mine >= ASKS_A_DAY) return reply({ error: `You have used your ${ASKS_A_DAY} asks for today. Improve what you have by hand.` }, 429);
    if (before && last && sameCode(before, last.code)) return reply({ error: 'Change one thing by yourself first. Then AI can help again.' }, 409);
  }
  if (everyone >= ALL_ASKS_A_DAY) return reply({ error: 'AI is resting for today. Please try again tomorrow.' }, 429);
  try {
    await checkCustomRateLimit({ key: `build-with-ai:${me.id}`, max: 15, window: 3600 });
  } catch {
    return reply({ error: 'Please wait a little before you ask again.' }, 429);
  }

  const safe = await cloudflareIsSafe(wanted);
  if (safe === null) return reply({ error: 'AI is not ready right now. Please try again in a few minutes.' }, 503);
  if (!safe) return reply({ error: 'AI cannot help with that one. Choose something that is right for school.' }, 400);

  const { system, user } = promptFor(language, wanted, before);
  for (const model of CF_CODE_MODELS) {
    const answer = await cloudflareGenerateText(system, user, { models: [model], maxTokens: 6000, temperature: 0.3, signal: AbortSignal.timeout(40_000) });
    const code = answer ? codeIn(answer.text, language) : '';
    // Code nobody can be asked about cannot be learned from, so the next model tries.
    if (!code || unsafeCode(code, language, before) || questionsFor(code, language, '').length < 2) continue;
    if ((await cloudflareIsSafe(wanted, code)) !== true) continue;
    const { data: build, error } = await db.from('ai_builds').insert({ user_id: me.id, language, ask: wanted, code }).select('id, language, ask, code, understood_at').single();
    if (error) throw error;
    return reply({ data: { build: view(build), left: me.staff ? null : Math.max(0, ASKS_A_DAY - mine - 1) } });
  }
  return reply({ error: 'AI could not write that. Ask for something smaller, or say it another way.' }, 502);
}
