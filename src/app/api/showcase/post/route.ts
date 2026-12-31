import { NextRequest, NextResponse } from 'next/server';
import { brandContact } from '@/config/brand';
import { isId } from '@/lib/academic/own-plan';
import { clipIn, isFilmKey, isSiteKey, sitePath } from '@/lib/lab/site';
import { termName } from '@/lib/lab/work';
import { r2SignedUrl } from '@/lib/r2/client';
import { classOf, signedIn } from '@/lib/server/showcase-access';
import { articleIntro } from '@/lib/newsletters/article';
import { articlePost, resultsPost, workPost, type Post, type Work } from '@/lib/showcase/posts';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Result = { term_id: string | null; school_id: string | null; student_id: string | null; overall_score: number | null; course_name: string | null; schools: { name: string } | null };

/**
 * Words and pictures for a post. Only the office may ask, and nothing here is sent anywhere.
 * GET ?item=<id> — about work that is already online, so its parents were asked.
 * GET ?item=<id>&photo=1 — the photo itself, to put in the post.
 * GET ?article=<id> — about an article that is on the website.
 * GET ?results=1 — about the newest term with published results: all schools together, then each school.
 */
export async function GET(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    if (me.role !== 'admin') return reply({ error: 'Only the office can make posts.' }, 403);
    const db = createAdminClient() as any;
    const asked = req.nextUrl.searchParams;
    if (asked.get('results')) return reply({ data: { posts: await results(db) } });

    const about = asked.get('article');
    if (about) {
      if (!isId(about)) return reply({ error: 'Choose the article first.' }, 400);
      const { data, error } = await db.from('newsletters').select('title, content, web_slug, web_at').eq('id', about).maybeSingle();
      if (error) throw error;
      if (!data?.web_at) return reply({ error: 'Put the article on the website first, so the link in the post opens.' }, 409);
      return reply({ data: { post: articlePost(data.title, articleIntro(data.content, 280), `${brandContact.siteUrl}/articles/${data.web_slug}`) } });
    }

    const id = asked.get('item');
    if (!isId(id)) return reply({ error: 'Choose the work first.' }, 400);
    const { data: item, error } = await db.from('showcase_items').select('id, title, description, file_url, item_type, is_published, school_id, class_id, schools(name), portal_users!showcase_items_student_id_fkey(full_name, class_id)').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!item) return reply({ error: 'This work could not be found.' }, 404);
    if (!item.is_published) return reply({ error: 'Put it online first. That is where you confirm that the parents agreed.' }, 409);
    const clip = clipIn(item.file_url);
    if (asked.get('photo')) return clip?.kind === 'image' ? await photo(db, clip.id) : reply({ error: 'There is no photo.' }, 404);

    const kind: Work['kind'] | null = isFilmKey(item.file_url) ? 'film' : isSiteKey(item.file_url) ? 'site' : clip ? (clip.kind === 'image' ? 'photo' : 'video') : null;
    if (!kind) return reply({ error: 'This work has nothing to show.' }, 400);
    const room = classOf(item);
    const people: string[] = item.portal_users?.full_name ? [item.portal_users.full_name] : [];
    if (room) {
      const { data, error: peopleError } = await allRows<any>(db.from('portal_users').select('full_name').eq('class_id', room).eq('role', 'student'));
      if (peopleError) throw peopleError;
      for (const one of data ?? []) if (one.full_name) people.push(one.full_name);
    }
    const link = kind === 'film' ? item.file_url : `${brandContact.siteUrl}${kind === 'site' ? sitePath(item.id) : '/student-projects#made'}`;
    return reply({ data: { post: workPost({ kind, title: item.title ?? '', about: item.description ?? '', school: item.schools?.name ?? '', link }, people), photo: kind === 'photo', video: kind === 'video' } });
  } catch (error) {
    console.error('[showcase post]', error);
    return reply({ error: 'The post could not be made. Please try again.' }, 500);
  }
}

/** Sent through here, because a phone may not put a picture from another site into a post. */
async function photo(db: any, mediaId: string) {
  const { data, error } = await db.from('school_gallery_media').select('r2_key').eq('id', mediaId).maybeSingle();
  if (error) throw error;
  const file = data?.r2_key ? await fetch(await r2SignedUrl(data.r2_key, 60), { cache: 'no-store', signal: AbortSignal.timeout(20_000) }) : null;
  if (!file?.ok) return reply({ error: 'The photo could not be opened.' }, 404);
  return new NextResponse(file.body, { headers: { 'Content-Type': file.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}

async function results(db: any): Promise<Array<{ id: string; name: string; post: Post }>> {
  const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
  const { data: terms, error } = await db.from('academic_terms').select('id, term_label, academic_year, start_date').lte('start_date', today).order('start_date', { ascending: false }).limit(3);
  if (error) throw error;
  for (const term of terms ?? []) {
    const { data, error: rowsError } = await allRows<any>(db.from('student_progress_reports').select('id, term_id, school_id, student_id, overall_score, course_name, schools(name)').eq('is_published', true).eq('term_id', term.id));
    if (rowsError) throw rowsError;
    const rows = (data ?? []) as Result[];
    const about = (some: Result[], school: string | null) => {
      // A learner with two courses is one learner, counted by their best result.
      const best = new Map<string, number>();
      const courses = new Map<string, number>();
      for (const row of some) {
        if (!row.student_id) continue;
        best.set(row.student_id, Math.max(best.get(row.student_id) ?? 0, Number(row.overall_score) || 0));
        if (row.course_name) courses.set(row.course_name, (courses.get(row.course_name) ?? 0) + 1);
      }
      return resultsPost({
        school, term: termName(term), learners: best.size, strong: [...best.values()].filter((score) => score >= 70).length,
        schools: new Set(some.map((row) => row.school_id).filter(Boolean)).size,
        // A course one or two learners did would point at them.
        courses: [...courses].filter(([, count]) => count >= 5).sort((a, b) => b[1] - a[1]).map(([name]) => name),
      });
    };
    const all = about(rows, null);
    if (!all) continue;
    const groups = new Map<string, { name: string; rows: Result[] }>();
    for (const row of rows) if (row.school_id && row.schools?.name) { if (!groups.has(row.school_id)) groups.set(row.school_id, { name: row.schools.name, rows: [] }); groups.get(row.school_id)!.rows.push(row); }
    const each = [...groups].map(([id, group]) => ({ id, name: group.name, post: about(group.rows, group.name) })).filter((one): one is { id: string; name: string; post: Post } => !!one.post).sort((a, b) => a.name.localeCompare(b.name));
    return [{ id: 'all', name: 'All schools together', post: all }, ...each];
  }
  return [];
}
