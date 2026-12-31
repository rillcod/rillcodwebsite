import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { logAudit } from '@/lib/audit/log';
import { getParentLinkScope, getParentsForStudentPortalId } from '@/lib/parents/links';
import { renderPdfToBuffer } from '@/lib/pdfmake-server';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import type { Me } from '@/lib/server/showcase-access';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { certificateSvg, properName, schoolSection, SHOWS, standing, whenDone, type Paper, type Pictures, type Shows, type Standing } from './certificate';

const COLUMNS = `id, portal_user_id, certificate_number, verification_code, issued_date, completion_status, progress_report_id, eligibility_snapshot, metadata, created_at,
  portal_users!certificates_portal_user_id_fkey(full_name, email, school_id, school_name), courses(title, programs(name)), student_progress_reports!certificates_progress_report_id_fkey(class_id, term_id, school_id, teacher_id)`;
type Row = Record<string, any>;
/** Given to the family and not taken back. */
const live = (query: any) => query.neq('completion_status', 'revoked').eq('metadata->>is_published', 'true');

const SHOWS_KEY = 'certificate_shows';
/** The office's choice for every certificate. It is one choice, so the screen, the print and the PDF always agree. */
export async function whatShows(db: any): Promise<Shows> {
  const { data, error } = await db.from('app_settings').select('value').eq('key', SHOWS_KEY).maybeSingle();
  if (error) throw error;
  if (!data) return SHOWS;
  const on = String(data.value).split(',');
  const pick = (kind: keyof Shows) => ({ grade: on.includes(`${kind}_grade`), section: on.includes(`${kind}_section`) });
  return { school: pick('school'), special: pick('special') };
}
export async function saveShows(db: any, actor: string, shows: Shows): Promise<Shows> {
  const value = (['school', 'special'] as const).flatMap((kind) => (['grade', 'section'] as const).filter((key) => shows[kind][key]).map((key) => `${kind}_${key}`)).join(',') || 'none';
  const { error } = await db.from('app_settings').upsert({ key: SHOWS_KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw error;
  await logAudit(db, { action: 'certificate.shows', actorId: actor, resourceType: 'app_settings', resourceId: SHOWS_KEY, newValue: value } as any).catch((cause: unknown) => console.error('[certificates] audit', cause));
  return shows;
}

function toPaper(row: Row, shows: Shows): Paper {
  const said = (row.eligibility_snapshot ?? {}) as Row;
  const show = said.special ? shows.special : shows.school;
  const school = said.school ?? row.portal_users?.school_name ?? null;
  return {
    id: row.id, code: row.verification_code, number: row.certificate_number, date: row.issued_date,
    name: row.portal_users?.full_name ?? 'Learner', course: row.courses?.title ?? 'Course', programme: row.courses?.programs?.name ?? null,
    part: Number(said.course_part) || null, when: whenDone(said),
    // Our own online group is not a school, so it is not named as one.
    school: /^online school$/i.test(String(school ?? '').trim()) ? null : school, grade: show.grade ? said.grade ?? null : null, section: show.section ? schoolSection(said.grade) : null, project: said.project ?? null,
  };
}

/** The certificates of one learner, or of a parent's children. */
export async function familyPapers(db: any, me: Me): Promise<Paper[]> {
  const learners = me.role === 'student' ? [me.id] : (await getParentLinkScope(db, me)).studentUserIds;
  if (!learners.length) return [];
  const { data, error } = await live(db.from('certificates').select(COLUMNS)).in('portal_user_id', learners).order('issued_date', { ascending: false });
  if (error) throw error;
  const shows = await whatShows(db);
  return data.map((row: Row) => toPaper(row, shows));
}

type Seen = (one: { class_id: string | null; school_id: string | null; teacher_id: string | null }) => boolean;
async function seenBy(db: any, me: Me): Promise<Seen> {
  if (me.role === 'admin') return () => true;
  if (me.role === 'school') return (one) => !!me.school_id && one.school_id === me.school_id;
  if (me.role !== 'teacher') return () => false;
  const { classIds } = await getTeacherClassScope(db, me.id, me.school_id);
  return (one) => one.teacher_id === me.id || (!!one.class_id && classIds.includes(one.class_id));
}

export type Learner = { reportId: string; name: string; score: number | null; standing: Standing };
export type ClassPapers = { key: string; className: string; school: string; schoolId: string | null; course: string; learners: Learner[]; given: Paper[] };
export type TermPapers = { terms: { id: string; name: string }[]; term: string | null; classes: ClassPapers[]; older: Paper[]; shows: Shows };

/** One ended term: who earned a certificate in each class, and who has it already. */
export async function termPapers(db: any, me: Me, asked: string | null): Promise<TermPapers> {
  const today = new Date().toISOString().slice(0, 10);
  const { data: ended, error } = await db.from('academic_terms').select('id, term_label, academic_year, end_date').lte('end_date', today).order('end_date', { ascending: false }).limit(12);
  if (error) throw error;
  const terms = ended.map((one: Row) => ({ id: one.id, name: `${one.term_label}, ${one.academic_year}` }));
  const term = terms.find((one: { id: string }) => one.id === asked)?.id ?? terms[0]?.id ?? null;
  const [sees, shows] = await Promise.all([seenBy(db, me), whatShows(db)]);
  const old = await live(db.from('certificates').select(COLUMNS)).is('progress_report_id', null).order('issued_date', { ascending: false });
  if (old.error) throw old.error;
  const older = old.data.filter((row: Row) => sees({ class_id: null, teacher_id: null, school_id: row.portal_users?.school_id ?? null })).map((row: Row) => toPaper(row, shows));
  if (!term) return { terms, term, classes: [], older, shows };

  const wanted = 'id, student_id, class_id, school_id, teacher_id, course_id, section_class, school_name, overall_score, is_published, student_name, portal_users!student_progress_reports_student_id_fkey(full_name, is_deleted), courses(title), schools(name)';
  const [reports, loose] = await Promise.all([
    allRows<any>(db.from('student_progress_reports').select(wanted).eq('term_id', term).not('course_id', 'is', null).order('id')),
    // A special programme may sit outside every school term. It is listed with the term that ended last before it did.
    allRows<any>(db.from('student_progress_reports').select(`${wanted}, academic_offerings!inner(ends_on)`).is('term_id', null).in('academic_offerings.enrollment_type', ['special', 'in_person']).lte('academic_offerings.ends_on', today).not('course_id', 'is', null).order('id')),
  ]);
  if (reports.error) throw reports.error;
  if (loose.error) throw loose.error;
  const home = (day: string) => (ended.find((one: Row) => one.end_date <= day) ?? ended.at(-1))?.id;
  const mine = [...reports.data, ...loose.data.filter((row: Row) => home(row.academic_offerings.ends_on) === term)].filter((row: Row) => sees(row as any) && row.portal_users && !row.portal_users.is_deleted);
  const papers = await fetchRowsByIds<Row>(mine.map((row: Row) => row.id), (ids) => live(db.from('certificates').select(COLUMNS)).in('progress_report_id', ids), 150);
  if (papers.error) throw papers.error;
  const given = new Map<string, Paper>(papers.data.map((row) => [row.progress_report_id, toPaper(row, shows)]));

  const classes = new Map<string, ClassPapers>();
  for (const row of mine) {
    const paper = given.get(row.id);
    // A school sees what its learners were given. What is still being decided stays with us.
    if (me.role === 'school' && !paper) continue;
    const className = String(row.section_class ?? '').split(' · ').at(-1) || 'Class not named';
    const key = `${row.class_id ?? className}:${row.course_id}`;
    const room: ClassPapers = classes.get(key) ?? { key, className, school: row.schools?.name ?? row.school_name ?? '', schoolId: row.school_id, course: row.courses?.title ?? '', learners: [], given: [] };
    if (paper) room.given.push(paper);
    else room.learners.push({ reportId: row.id, name: properName(row.portal_users.full_name ?? row.student_name ?? ''), score: row.overall_score, standing: standing(row as any) });
    classes.set(key, room);
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  for (const room of classes.values()) { room.learners.sort(byName); room.given.sort(byName); }
  return { terms, term, classes: [...classes.values()].sort((a, b) => a.school.localeCompare(b.school) || a.className.localeCompare(b.className, 'en', { numeric: true })), older, shows };
}

/** The office gives certificates. The database checks each result again, so a stale screen can never give a wrong one. */
export async function approve(db: any, actor: string, reports: string[], request?: Request) {
  const { data, error } = await db.rpc('approve_certificates', { p_reports: reports, p_actor: actor });
  if (error) throw error;
  const rows = data as { report_id: string; certificate_id: string | null; problem: string | null }[];
  const given = rows.filter((row) => row.certificate_id).length;
  if (given) await logAudit(db, { action: 'certificate.issued', actorId: actor, resourceType: 'certificate', resourceId: rows.find((row) => row.certificate_id)!.certificate_id!, newValue: `${given} certificates given`, newValues: { reports }, request: request as any }).catch((cause: unknown) => console.error('[certificates] audit', cause));
  return { given, problems: rows.filter((row) => row.problem).map((row) => ({ reportId: row.report_id, problem: row.problem! })) };
}

/** A certificate this person may open, or null. */
export async function openPaper(db: any, me: Me, id: string): Promise<Paper | null> {
  const { data: row, error } = await live(db.from('certificates').select(COLUMNS)).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const shows = await whatShows(db);
  if (me.role === 'student') return row.portal_user_id === me.id ? toPaper(row, shows) : null;
  if (me.role === 'parent') return (await getParentLinkScope(db, me)).studentUserIds.includes(row.portal_user_id) ? toPaper(row, shows) : null;
  const report = row.student_progress_reports;
  return (await seenBy(db, me))({ class_id: report?.class_id ?? null, teacher_id: report?.teacher_id ?? null, school_id: report?.school_id ?? row.portal_users?.school_id ?? null }) ? toPaper(row, shows) : null;
}

let pictures: Promise<Pictures> | null = null;
const inline = async (file: string, width: number) => `data:image/png;base64,${(await sharp(await readFile(path.join(process.cwd(), 'public', 'images', file))).resize({ width }).png().toBuffer()).toString('base64')}`;
/** Drawn afresh each time, so a corrected name is right on the next copy. */
export async function certificatePdf(paper: Paper): Promise<Buffer> {
  pictures ??= Promise.all([inline('logo.png', 240), inline('signature.png', 420)]).then(([logo, signature]) => ({ logo, signature }));
  const ready = await pictures.catch((cause) => { pictures = null; throw cause; });
  return renderPdfToBuffer({ pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [0, 0, 0, 0], info: { title: `Certificate ${properName(paper.name)}` }, content: [{ svg: certificateSvg(paper, ready), width: 841.8 }], defaultStyle: { font: 'Roboto' } } as any);
}

/** Tells each family once, soon after the office gives a certificate. */
export async function tellFamilies(db: any): Promise<{ processed: number; failed: number }> {
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data, error } = await live(db.from('certificates').select(COLUMNS)).is('metadata->>told_at', null).not('progress_report_id', 'is', null).gte('created_at', since).order('created_at').limit(40);
  if (error) throw error;
  const { notificationsService } = await import('@/services/notifications.service');
  const link = `${(process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '')}/dashboard/certificates`;
  const safe = (text: string) => text.replace(/[&<>]/g, (letter) => `&#${letter.charCodeAt(0)};`);
  let processed = 0, failed = 0;
  for (const row of data as Row[]) {
    try {
      // Marked first: a family told late is better than a family told twice.
      const { data: marked, error: markError } = await db.from('certificates').update({ metadata: { ...row.metadata, told_at: new Date().toISOString() } }).eq('id', row.id).is('metadata->>told_at', null).select('id');
      if (markError) throw markError;
      if (!marked?.length) continue;
      const name = properName(row.portal_users?.full_name ?? 'Your child'), course = row.courses?.title ?? 'the course';
      await notificationsService.logNotification(row.portal_user_id, 'You earned a certificate!', `You finished ${course}. Open it, print it and show your family.`, 'success');
      for (const parent of await getParentsForStudentPortalId(db, row.portal_user_id)) {
        await notificationsService.logNotification(parent.id, `${name} earned a certificate`, `It is for ${course}. You can see it and print it.`, 'success');
        if (parent.email) await notificationsService.sendCategorisedEmail({
          userId: parent.id, to: parent.email, subject: `The certificate of ${name} is ready`, category: 'report_published', eventType: 'certificate_generated_parent', referenceId: row.id,
          html: `<p>Hello ${safe(parent.full_name || 'Parent')},</p><p><b>${safe(name)}</b> has finished <b>${safe(course)}</b> and earned a certificate.</p><p>You can see it, print it or save it on your phone.</p><p><a href="${link}">See the certificate</a></p>`,
        });
      }
      processed += 1;
    } catch (cause) { failed += 1; console.error('[certificates] family not told', row.id, cause); }
  }
  return { processed, failed };
}
