import { NextRequest, NextResponse } from 'next/server';
import { schemeWeeks } from '@/lib/academic/term-scheme';
import { findTerm, yearOf } from '@/lib/curriculum/week-edit';
import { levelGuide } from '@/lib/curriculum/written-term';
import { writeBookPages } from '@/lib/server/write-book-pages';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { lessonsWithoutPage, termProject } from '@/lib/workbook/lesson-guide';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Loose = Record<string, any>;

/**
 * POST { curriculum_id, year, term, week?, source? } writes the activity pages this part still needs,
 * or one week's page again. It changes the office's draft only: schools get it when a person releases it.
 */
export async function POST(req: NextRequest) {
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) return reply({ error: 'Please sign in again.' }, 401);
    const db = createAdminClient() as any;
    const { data: me } = await db.from('portal_users').select('role').eq('id', user.id).maybeSingle();
    if (me?.role !== 'admin') return reply({ error: 'Only the Academic Office can write activity pages.' }, 403);

    const body = await req.json().catch(() => ({}));
    const id = String(body.curriculum_id ?? ''), year = Number(body.year) || 1, term = Number(body.term), only = Number(body.week) || null;
    if (!id || !Number.isInteger(term)) return reply({ error: 'Choose a part of the course first.' }, 400);
    const read = () => db.from('course_curricula').select('id, content, version, updated_at, courses!course_id(title)').eq('id', id).maybeSingle();
    const { data: row, error } = await read();
    if (error) throw error;
    const part = findTerm(row?.content, year, term);
    if (!part) return reply({ error: 'That part is not written yet.' }, 404);

    const course = row.courses?.title || row.content.course_title || 'Course';
    const grade = String(row.content.metadata?.grade_level ?? '');
    const weeks = schemeWeeks({ weeks: part.weeks }, null);
    const place = { className: grade, courseTitle: course };
    const wanted = only ? weeks.filter((week) => week.week === only && week.kind === 'lesson') : lessonsWithoutPage(weeks, place);
    if (!wanted.length) return reply({ data: { written: 0, left: [], content: row.content, version: row.version } });

    // Every page title in the course, so no two lessons ask for the same thing.
    const titles = ((row.content.terms ?? []) as Loose[]).flatMap((item) => ((item.weeks ?? []) as Loose[])
      .map((week) => week.lesson_plan?.book_page?.title).filter((title): title is string => typeof title === 'string'));
    const { pages, left } = await writeBookPages(
      { course, grade, level: levelGuide(grade), project: termProject(weeks) },
      wanted.map(({ week, topic, points, goals, task }) => ({ week, topic, points, goals, task: task ?? '' })),
      titles, typeof body.source === 'string' ? body.source.slice(0, 300_000) : '',
    );
    if (!pages.size) return reply({ error: 'The AI is busy, so no activity page was written. Nothing was changed. Please try again in a few minutes.' }, 502);

    // Writing takes minutes. Put the pages in the course as it is now, so nobody's edit is lost.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: now, error: again } = await read();
      if (again) throw again;
      if (!now) return reply({ error: 'This course is no longer there.' }, 404);
      let written = 0;
      const content = { ...now.content, terms: (now.content.terms ?? []).map((item: Loose) => (yearOf(item) !== year || Number(item.term) !== term ? item : { ...item, weeks: (item.weeks ?? []).map((week: Loose) => {
        const page = pages.get(Number(week.week));
        const topic = String(week.topic || week.title || '').trim();
        if (!page || page.topic.toLowerCase() !== topic.toLowerCase()) return week;
        written += 1;
        return { ...week, lesson_plan: { ...week.lesson_plan, book_page: page } };
      }) })) };
      const version = Number(now.version || 1) + 1;
      const { data: saved, error: failed } = await db.from('course_curricula').update({ content, version, updated_at: new Date().toISOString() }).eq('id', id).eq('version', now.version).select('id');
      if (failed) throw failed;
      if (saved?.length) return reply({ data: { written, left, content, version } });
    }
    return reply({ error: 'Someone else is changing this course. Please try again.' }, 409);
  } catch (error) {
    console.error('[activity-pages]', error);
    return reply({ error: 'The activity pages could not be written. Nothing was changed. Please try again.' }, 500);
  }
}
