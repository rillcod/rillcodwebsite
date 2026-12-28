import { stillWithUs } from '@/lib/academic/standing';
import { countsAsAttended, isExcluded } from '@/lib/attendance/policy';
import { learnersInTerm } from '@/lib/school/in-term';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { activeProgressReportComponentKeys, progressReportScoreComponents } from '@/lib/reports/score';
import { ALL_TIME, byTerm, fairChange, periodChoices, termsIn, schoolHeadline, termHistory, termKey, termToShow, type Marks, type PartKey, type PublishedResult, type Activity, type SchoolLearner, type SchoolPictureData } from './picture';

type Report = PublishedResult & {
  id: string; student_name: string | null; section_class: string | null; theory_score: unknown; practical_score: unknown; attendance_score: unknown;
  participation_score: unknown; engagement_metrics: unknown; key_strengths: string | null; areas_for_growth: string | null;
};

/** The scored parts of a learner's reports in one term; two courses give their average. */
function partsOf(reports: readonly Report[]): SchoolLearner['parts'] {
  const all = new Map<PartKey, number[]>();
  for (const r of reports) {
    const values = progressReportScoreComponents(r);
    for (const key of activeProgressReportComponentKeys(r)) all.set(key, [...(all.get(key) ?? []), values[key]]);
  }
  return Object.fromEntries([...all].map(([key, v]) => [key, Math.round(v.reduce((a, b) => a + b, 0) / v.length)]));
}
const words = (reports: readonly Report[], field: 'key_strengths' | 'areas_for_growth') => [...new Set(reports.map((r) => r[field]?.trim()).filter(Boolean))].join('\n\n');

type Term = { id: string; term_label: string; academic_year: string; term_number: number; is_current: boolean };
const keyOf = (t: Term) => termKey({ report_term: t.term_label, report_period: t.academic_year });
const labelOf = (t: Term) => `${t.term_label} ${t.academic_year}`;

async function read<T>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return data ?? [];
}

/** Everything a school owner is shown, for one term, from one place. The dashboard and the full page both use it. */
export async function loadSchoolPicture(db: any, schoolId: string, wanted?: string | null): Promise<Omit<SchoolPictureData, 'more'> | null> {
  const { data: school, error } = await db.from('schools').select('id, name').eq('id', schoolId).maybeSingle();
  if (error) throw error;
  if (!school) return null;
  const [everyone, classes, results, terms] = await Promise.all([
    read<any>(db.from('portal_users').select('id, full_name, class_id, section_class').eq('role', 'student').eq('school_id', schoolId).eq('is_active', true).not('is_deleted', 'is', true), 'learners'),
    read<any>(db.from('classes').select('id, name').eq('school_id', schoolId), 'classes'),
    read<Report>(db.from('student_progress_reports')
      .select('id, student_id, student_name, section_class, report_term, report_period, overall_score, theory_score, practical_score, attendance_score, participation_score, engagement_metrics, key_strengths, areas_for_growth').eq('school_id', schoolId).eq('is_published', true), 'results'),
    read<Term>(db.from('academic_terms').select('id, term_label, academic_year, term_number, is_current'), 'terms'),
  ]);

  // A child who left is not shown in this term, though earlier terms still remember them.
  const people = await stillWithUs<any>(db, everyone);

  const scores = byTerm(results);
  const all = termHistory(results, Number.MAX_SAFE_INTEGER);
  const current = terms.find((t) => t.is_current) ?? null;
  const currentKey = current ? keyOf(current) : '';
  const termByKey = new Map(terms.map((t) => [keyOf(t), t]));
  const choices = new Map(all.map((t) => [t.key, t.label]));
  if (current) choices.set(currentKey, labelOf(current));
  const periods = periodChoices([...choices].map(([k, label]) => ({ key: k, label })), all.map((t) => t.key), currentKey);
  const period = wanted && (choices.has(wanted) || periods.some((p) => p.key === wanted)) ? wanted : termToShow(all) ?? currentKey;
  const keys = termsIn(period, [...choices.keys()]);
  const many = !choices.has(period);
  /** The newest term that is shown; with several terms, the one classes are taken from. */
  const key = keys.at(-1) ?? currentKey;
  const past = !many && key !== currentKey;

  const className = new Map(classes.map((c) => [c.id, c.name as string]));
  const nowClass = (p: any) => className.get(p.class_id) ?? p.section_class?.trim() ?? '';
  const inTerm = new Map<string, { name: string; className: string }>();
  // Each term is shown with its own learners and classes. Over several terms, a learner's newest class is used.
  for (const one of keys) {
    if (one === currentKey) { for (const p of people) inTerm.set(p.id, { name: p.full_name, className: nowClass(p) }); continue; }
    const past = termByKey.get(one);
    if (past) for (const [id, l] of await learnersInTerm(db, schoolId, past.id)) inTerm.set(id, l);
    for (const r of results) if (r.student_id && termKey(r) === one && !inTerm.has(r.student_id)) inTerm.set(r.student_id, { name: r.student_name || everyone.find((p) => p.id === r.student_id)?.full_name || 'No name', className: r.section_class?.trim() || '' });
  }

  const ids = [...inTerm.keys()];
  const marks = new Map<string, Marks>(), works = new Map<string, number>(), exams = new Map<string, number>();
  const activity: Activity = { reports: 0, exams: 0, works: 0, lessons: 0, recent: [] };
  const termIds = keys.flatMap((k) => termByKey.get(k)?.id ?? []);
  if (termIds.length) {
    const ever = period === ALL_TIME;
    const by = (query: (batch: string[]) => any) => (batch: string[]) => allRows<any>(query(batch));
    const [came, handed, sat] = await Promise.all([
      fetchRowsByIds<any>(ids, by((b) => ever ? db.from('attendance').select('id, user_id, status, session_id').in('user_id', b) : db.from('attendance').select('id, user_id, status, session_id').in('term_id', termIds).in('user_id', b))),
      fetchRowsByIds<any>(ids, by((b) => ever ? db.from('assignment_submissions').select('id, portal_user_id').in('portal_user_id', b) : db.from('assignment_submissions').select('id, portal_user_id, assignments!inner(term_id)').in('assignments.term_id', termIds).in('portal_user_id', b))),
      fetchRowsByIds<any>(ids, by((b) => { const q = db.from('cbt_sessions').select('id, user_id, exam_id, score, end_time, cbt_exams!inner(title, term_id)').eq('status', 'completed').in('user_id', b); return ever ? q : q.in('cbt_exams.term_id', termIds); })),
    ]);
    const failed = came.error ?? handed.error ?? sat.error;
    if (failed) throw new Error(failed.message);
    for (const a of came.data) {
      if (!a.status || isExcluded(a.status)) continue;
      const m = marks.get(a.user_id) ?? { came: 0, marked: 0 };
      marks.set(a.user_id, { came: m.came + (countsAsAttended(a.status) ? 1 : 0), marked: m.marked + 1 });
    }
    for (const w of handed.data) works.set(w.portal_user_id, (works.get(w.portal_user_id) ?? 0) + 1);
    for (const e of sat.data) exams.set(e.user_id, (exams.get(e.user_id) ?? 0) + 1);
    activity.lessons = new Set(came.data.map((a) => a.session_id).filter(Boolean)).size;
    activity.works = handed.data.length; activity.exams = sat.data.length;
    const papers = new Map<string, { title: string; scores: number[]; sat: number; on: string | null }>();
    for (const e of sat.data) {
      const p: { title: string; scores: number[]; sat: number; on: string | null } = papers.get(e.exam_id) ?? { title: e.cbt_exams?.title || 'Exam', scores: [], sat: 0, on: null };
      p.sat++; if (e.score != null && Number.isFinite(Number(e.score))) p.scores.push(Number(e.score));
      if (e.end_time && e.end_time > (p.on ?? '')) p.on = e.end_time;
      papers.set(e.exam_id, p);
    }
    activity.recent = [...papers].map<Activity['recent'][number]>(([id, p]) => ({ id, title: p.title, sat: p.sat, on: p.on?.slice(0, 10) ?? null, average: p.scores.length ? Math.round(p.scores.reduce((a: number, b: number) => a + b, 0) / p.scores.length) : null })).sort((a, b) => (b.on ?? '').localeCompare(a.on ?? '')).slice(0, 5);
  }

  const beforeKey = many ? undefined : [...scores.keys()].filter((k) => k < key).at(-1);
  const mine = new Map<string, number>();
  for (const id of inTerm.keys()) { const got = keys.flatMap((k) => scores.get(k)?.scores.get(id) ?? []); if (got.length) mine.set(id, got.reduce((a, b) => a + b, 0) / got.length); }
  const last = beforeKey ? scores.get(beforeKey)?.scores : undefined;
  const reports = new Map<string, Report[]>();
  for (const r of results) if (r.student_id && keys.includes(termKey(r))) { reports.set(r.student_id, [...(reports.get(r.student_id) ?? []), r]); activity.reports++; }
  const round = (n: number | undefined) => (n == null ? null : Math.round(n));
  const learners: SchoolLearner[] = ids.map((id) => ({
    id, name: inTerm.get(id)!.name?.trim() || 'No name', className: inTerm.get(id)!.className || 'No class yet',
    score: round(mine.get(id)), before: round(last?.get(id)), attendance: marks.get(id) ?? null, works: works.get(id) ?? 0, exams: exams.get(id) ?? 0,
    parts: partsOf(reports.get(id) ?? []), good: words(reports.get(id) ?? [], 'key_strengths'), next: words(reports.get(id) ?? [], 'areas_for_growth'),
  })).sort((a, b) => a.name.localeCompare(b.name));

  const upTo = results.filter((r) => { const k = termKey(r); return k && k <= key && (period === ALL_TIME || !many || keys.includes(k)); });
  const history = termHistory(upTo), change = mine.size ? fairChange(upTo) : null;
  const now = { learners: people.length, classes: new Set(people.map(nowClass).filter(Boolean)).size };
  return {
    schoolId, schoolName: school.name, now,
    terms: [...choices].map(([k, label]) => ({ key: k, label })).sort((a, b) => b.key.localeCompare(a.key)),
    periods, activity,
    term: { key: period, label: choices.get(period) ?? periods.find((p) => p.key === period)?.label ?? '', current: !past && !many }, currentTerm: choices.get(currentKey) ?? '',
    waiting: past && !wanted, learners, history, change,
    headline: schoolHeadline({ ...now, history, change }),
  };
}
