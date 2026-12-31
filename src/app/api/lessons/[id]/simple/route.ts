import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { cloudflareGenerateText, cloudflareIsSafe } from '@/lib/ai/cloudflare-ai';
import { checkExamMaterialLock } from '@/lib/cbt/exam-material-lock';
import { lessonToRead } from '@/lib/lessons/lesson-writing';
import { batches, numbered, partsToSimplify, readReply, SIMPLE_A_DAY, SIMPLE_RULES, type SimplePart } from '@/lib/lessons/simpler';
import { r2Exists, r2SignedUrl, r2Upload } from '@/lib/r2/client';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { checkCustomRateLimit } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
// Tried side by side on real lessons on 31 Dec 2026: the first kept the most facts and reads best.
const MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct'];

async function kept(key: string): Promise<SimplePart[] | null> {
  try {
    if (!(await r2Exists(key))) return null;
    const saved = await fetch(await r2SignedUrl(key, 60), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const parts = saved.ok ? await saved.json() : null;
    return Array.isArray(parts) && parts.length ? parts : null;
  } catch (error) {
    console.warn('[simpler lesson] saved copy', (error as Error)?.message);
    return null;
  }
}

/**
 * POST { again?: true } — this lesson in simpler words. Made once and kept, so a whole class costs one
 * writing. The name of the copy comes from the lesson's words, so a changed lesson gets a new one.
 * `again` is for staff, when the simple words are not good enough.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!isId(id)) return reply({ error: 'This lesson could not be found.' }, 404);
    const mine = await createClient();
    const { data: { user } } = await mine.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    const { data: me, error: meError } = await db.from('portal_users').select('role, is_active, is_deleted').eq('id', user.id).maybeSingle();
    if (meError) throw meError;
    if (!me?.is_active || me.is_deleted) return reply({ error: 'Please sign in.' }, 401);
    const staff = me.role === 'admin' || me.role === 'teacher';
    if (!staff && (await checkExamMaterialLock(db, { userRole: me.role, lessonId: id })).locked) return reply({ error: 'This lesson is closed while an exam is open.' }, 423);

    // Read as the person who asks, so nobody reaches a lesson here that they cannot open.
    const { data: lesson, error } = await (mine as any).from('lessons').select('id, content_layout, metadata, lesson_notes').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!lesson) return reply({ error: 'This lesson could not be found.' }, 404);
    const parts = partsToSimplify(lessonToRead(lesson.content_layout, lesson.metadata), lesson.lesson_notes);
    if (!parts.length) return reply({ error: 'There are no long words to make simpler in this lesson.' }, 400);

    const key = `simple/v1/en/${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')}.json`;
    const again = staff && (await req.json().catch(() => ({}))).again === true;
    const saved = again ? null : await kept(key);
    if (saved) return reply({ data: { parts: saved, staff } });

    const day = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    try {
      await checkCustomRateLimit({ key: `simple:${user.id}:${day}`, max: staff ? 20 : 5, window: 86_400 });
      await checkCustomRateLimit({ key: `simple-all:${day}`, max: SIMPLE_A_DAY, window: 86_400 });
    } catch {
      return reply({ error: 'No more lessons can be made simpler today. Please try again tomorrow, or ask your teacher to explain it.' }, 429);
    }

    const done = new Map<number, string>();
    await Promise.all(batches(parts).map(async (batch) => {
      for (const model of MODELS) {
        const missing = batch.filter((at) => !done.has(at));
        if (!missing.length) return;
        const answer = await cloudflareGenerateText(SIMPLE_RULES, numbered(parts, missing), { models: [model], maxTokens: 3000, temperature: 0.2, signal: AbortSignal.timeout(35_000) });
        if (answer) for (const [at, words] of readReply(answer.text, parts, missing)) done.set(at, words);
      }
    }));
    const resting = () => reply({ error: 'That did not work right now. Please try again in a few minutes.' }, 503);
    if (done.size < parts.length / 2) return resting();
    // A part that could not be made simpler keeps the lesson's own words, so nothing is lost.
    const simple = parts.map((part, at) => ({ title: part.title, words: done.get(at) ?? part.words }));
    if ((await cloudflareIsSafe('Rewrite this school lesson in simple English.', simple.map((part) => part.words).join('\n').slice(0, 8000))) !== true) return resting();
    if (done.size === parts.length) await r2Upload(key, Buffer.from(JSON.stringify(simple)), 'application/json', 'private, no-store').catch((problem: unknown) => console.warn('[simpler lesson] not kept', (problem as Error)?.message));
    return reply({ data: { parts: simple, staff } });
  } catch (error) {
    console.error('[simpler lesson]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}
