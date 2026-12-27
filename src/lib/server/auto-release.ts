import { curriculumContentHash } from '@/lib/curriculum/governance';
import { count, type ReleaseStep, type ReleaseTermRow } from '@/lib/curriculum/release-plan';
import { askOffice } from '@/lib/programmes/own-learner';
import { runAcademicQualityEngine } from '@/lib/qa/academicQualityEngine';
import { releaseCurriculum, RELEASE_SOURCE } from '@/lib/server/release-curriculum';
import { releaseOverview } from '@/lib/server/release-overview';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

/**
 * A finished course goes to schools by itself before each term.
 *
 * What a person still decides: writing it, sending a new course out the first time (that says which
 * schools begin it), and holding one back. What stops it: weeks missing, or a fault that must be put right.
 * The office has a day of notice, counted again from the start whenever somebody changes the writing.
 */
/** One record for each course, so saving one never touches another. */
const KEY = 'curriculum_auto_release:';
const DAYS_BEFORE = 21;
const NOTICE_HOURS = 20;
const FULL_TERM = 8;
const LEVELS = 'All assigned learner levels';

type Kept = { held?: boolean; hash?: string; at?: string };
type Overview = { curriculumId: string; courseTitle: string; session: string; term: number; termLabel: string; starts: string | null; running: boolean; step: ReleaseStep; note: string; rows: ReleaseTermRow[] };
export type AutoStep = 'nothing' | 'first' | 'held' | 'later' | 'mend' | 'announce' | 'wait' | 'release';

export function autoStep(input: {
  overview: Pick<Overview, 'step' | 'starts' | 'running' | 'rows' | 'term'>; releasedBefore: boolean; mustFix: number; hash: string; kept: Kept; today: string; now: number;
}): AutoStep {
  const { overview, kept } = input;
  if (overview.step !== 'release') return 'nothing';
  if (!input.releasedBefore) return 'first';
  if (kept.held) return 'held';
  if (!overview.starts) return 'nothing';
  if (!overview.running && (Date.parse(overview.starts) - Date.parse(input.today)) / 86_400_000 > DAYS_BEFORE) return 'later';
  if (input.mustFix || weeksShort(overview)) return 'mend';
  if (kept.hash !== input.hash || !kept.at) return 'announce';
  return input.now - Date.parse(kept.at) < NOTICE_HOURS * 3_600_000 ? 'wait' : 'release';
}

/** Any part still to come that was begun and not finished. A part nobody has begun is not a fault. */
function weeksShort(overview: Pick<Overview, 'rows'>): ReleaseTermRow | null {
  return overview.rows.find((row) => !row.past && row.written > 0 && row.written < Math.max(FULL_TERM, row.released)) ?? null;
}

async function readKept(db: any, id: string): Promise<Kept> {
  const { data, error } = await db.from('app_settings').select('value').eq('key', KEY + id).maybeSingle();
  if (error) throw new Error(error.message);
  // A record that cannot be read stops this course. Guessing could send out one that was held back.
  return data?.value ? JSON.parse(data.value) : {};
}
async function keep(db: any, id: string, value: Kept): Promise<void> {
  const { error } = await db.from('app_settings').upsert({ key: KEY + id, value: JSON.stringify(value), updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
}
/** Letting it go again starts a fresh day of notice. */
export const holdRelease = (db: any, id: string, held: boolean) => keep(db, id, { held });

async function lastRelease(db: any, curriculumId: string): Promise<{ audience_label: string | null; grade_key: string | null; published_by: string | null } | null> {
  const { data, error } = await db.from('academic_curriculum_releases').select('audience_label, grade_key, published_by')
    .eq('source_curriculum_id', curriculumId).eq('status', 'published').order('release_number', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ?? null;
}

async function look(db: any, found: { overview: Overview; content: unknown }, mustFix: number, now: Date) {
  const [mine, before] = await Promise.all([readKept(db, found.overview.curriculumId), lastRelease(db, found.overview.curriculumId)]);
  const hash = curriculumContentHash(found.content);
  return { hash, before, kept: mine, step: autoStep({ overview: found.overview, releasedBefore: !!before, mustFix, hash, kept: mine, today: schoolCalendarDate(now), now: now.getTime() }) };
}

const date = (iso: string | number) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });

/** What the release screen says about it. */
export async function autoReleaseState(db: any, found: { overview: Overview; content: unknown }, quality: { mustFix: unknown[] }, now = new Date()): Promise<{ held: boolean; canHold: boolean; words: string | null }> {
  const { step, kept } = await look(db, found, quality.mustFix.length, now);
  const { overview } = found;
  const words: Record<AutoStep, string | null> = {
    nothing: null,
    first: 'This course is new. Release it the first time yourself; after that it goes out by itself before each term.',
    held: 'You are holding this course back. Schools keep the copy they have.',
    later: `This goes to schools by itself, about three weeks before ${overview.termLabel}.`,
    mend: 'This goes to schools by itself once it is finished. Something still needs to be put right first.',
    announce: 'This goes to schools by itself after one full day without changes.',
    wait: `This goes to schools by itself on ${kept.at ? date(Date.parse(kept.at) + 86_400_000) : 'the next day'}, if nothing changes.`,
    release: 'This goes to schools by itself in the next daily run.',
  };
  return { held: step === 'held', canHold: !['nothing', 'first'].includes(step), words: words[step] };
}

async function releaser(db: any, last: string | null): Promise<string | null> {
  const { data, error } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).neq('is_deleted', true).order('created_at').limit(50);
  if (error) throw new Error(error.message);
  return data?.find((row: any) => row.id === last)?.id ?? data?.[0]?.id ?? null;
}

/** The daily run. `dry` only says what it would do. */
export async function releaseReadyCourses(db: any, options: { now?: Date; dry?: boolean } = {}) {
  const now = options.now ?? new Date();
  const report = { released: [] as string[], announced: [] as string[], stopped: [] as string[], handled: new Set<string>(), steps: {} as Record<string, AutoStep> };
  const { data: courses, error } = await db.from('course_curricula').select('id, course_id').is('school_id', null);
  if (error) throw new Error(error.message);
  for (const course of courses ?? []) {
    let title = 'A course';
    try {
      const found = await releaseOverview(db, { curriculumId: course.id, today: schoolCalendarDate(now) });
      if (!found) continue;
      const { overview } = found;
      title = overview.courseTitle;
      const quality = runAcademicQualityEngine(found.content, { sourceMetadata: RELEASE_SOURCE, academicSession: overview.session, audienceLabel: LEVELS });
      const { step, hash, before } = await look(db, found, quality.mustFix.length, now);
      report.steps[overview.courseTitle] = step;
      if (['announce', 'wait', 'release', 'mend'].includes(step)) report.handled.add(course.course_id);
      if (options.dry) continue;
      const url = `/dashboard/academic/build?course=${course.course_id}&view=release`;
      const term = `${overview.termLabel} ${overview.session}`;
      if (step === 'mend') {
        const short = weeksShort(overview);
        const why = short ? `${short.label} has only ${count(short.written, 'week')} written.` : (quality.mustFix[0] ? `${quality.mustFix[0].location}: ${quality.mustFix[0].message}` : '');
        report.stopped.push(overview.courseTitle);
        await askOffice(db, { key: `auto-release-stopped:${course.id}:${term}:${short?.label ?? 'fault'}`, title: `${overview.courseTitle} is not finished`, url, message: `It cannot go to schools for ${term} yet. ${why} Once this is put right it goes out by itself.` });
      } else if (step === 'announce') {
        // The day is counted only once the office has really been told.
        const told = await askOffice(db, { key: `auto-release:${course.id}:${term}:${hash.slice(0, 16)}`, title: `${overview.courseTitle} goes to schools tomorrow`, url, message: `${overview.note} It is for ${term}. You do not need to do anything. To stop it, open this and press Hold it back.` });
        if (!told) throw new Error('the office could not be told, so the day of notice has not started');
        // Somebody may have pressed Hold while this ran. Their answer stays.
        if ((await readKept(db, course.id)).held) continue;
        await keep(db, course.id, { hash, at: now.toISOString() });
        report.announced.push(overview.courseTitle);
      } else if (step === 'release') {
        const actorId = await releaser(db, before?.published_by ?? null);
        if (!actorId) throw new Error('there is no active office account to release it');
        if ((await readKept(db, course.id)).held) continue;
        const done = await releaseCurriculum(db, {
          expectedHash: hash,
          curriculumId: course.id, academicSession: overview.session, effectiveTermNumber: overview.term, audienceLabel: before?.audience_label || LEVELS,
          gradeKey: before?.grade_key ?? '', changeSummary: `${overview.note} Released by itself after a day of notice.`, source: RELEASE_SOURCE, actorId,
        });
        if (done.status >= 400) throw new Error(done.body.error);
        report.released.push(overview.courseTitle);
        await askOffice(db, { key: `auto-released:${course.id}:${term}:${hash.slice(0, 16)}`, title: `${overview.courseTitle} is with the schools`, url, message: `${overview.note} ${done.body.data.assignment.applied_count} schools have it for ${term}. Class plans already made stay as they are.` });
      }
    } catch (cause) {
      // One course that fails is told, and never stops the others.
      console.error('[auto-release]', course.id, cause);
      report.stopped.push(title);
      if (!options.dry) await askOffice(db, {
        key: `auto-release-failed:${course.id}:${schoolCalendarDate(now).slice(0, 7)}`, title: `${title} could not be released by itself`, url: `/dashboard/academic/build?course=${course.course_id}&view=release`,
        message: `${cause instanceof Error ? cause.message : 'Something went wrong.'} It is tried again every day. You can also release it from this page.`,
      });
    }
  }
  return report;
}
