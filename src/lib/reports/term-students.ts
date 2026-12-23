/**
 * "Who had a result in this term, and which class were they in THEN?"
 *
 * One answer for Results & Publish, the Result Builder, Card Studio and the
 * student list. Class rows roll forward every term and learners change class,
 * so nothing here may look at where a learner sits today to decide whether a
 * past-term result exists. The term's class register says who was in which class;
 * the class typed on a report is used only for a learner the register does not have,
 * because that text is misspelt or shortened often enough to split one class in two.
 */

export type TermReport = {
  id: string;
  student_id: string;
  student_name: string | null;
  teacher_id: string | null;
  course_id: string | null;
  course_name: string | null;
  class_id: string | null;
  section_class: string | null;
  student_grade: string | null;
  school_id: string | null;
  school_name: string | null;
  school_section: string | null;
  term_id: string | null;
  report_term: string | null;
  report_period: string | null;
  report_date: string | null;
  instructor_name: string | null;
  overall_score: number | null;
  overall_grade: string | null;
  engagement_metrics: unknown;
  is_published: boolean | null;
  updated_at: string | null;
};

export type TermRosterRow = {
  student_id: string | null;
  class_id: string | null;
  term_id: string | null;
  school_id: string | null;
  /** The class's name in that term, kept even if it is renamed or deleted later. */
  class_name?: string | null;
  status?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
};

export type TermClassRow = { id: string; name: string | null; school_id: string | null; teacher_id?: string | null };

export type TermLearner = {
  id: string;
  full_name: string | null;
  email: string | null;
  gender: string | null;
  grade: string | null;
  school_id: string | null;
  school_name: string | null;
  section_class: string | null;
  class_id: string | null;
  is_active: boolean | null;
  enrollment_type: string | null;
  profile_image_url: string | null;
};

export type TermPlacement = {
  class_id: string | null;
  class_name: string;
  grade: string;
  school_id: string | null;
  school_name: string;
  /** Where the class came from: the term's class register, or the text on the report. */
  source: 'report' | 'roster';
};

export type TermStudent = TermLearner & {
  /** The class, grade and school this learner had in the chosen term. */
  placement: TermPlacement;
  /** Main report first. Empty when the learner was in class but has no report. */
  reports: TermReport[];
  /** Name of today's class, only when it is not the class they had in that term. */
  moved_to: string | null;
};

/** "Franej GRA · Basic 4 - 6" and "Franej Gra · Basic 4-6" are the same class. */
export function classNameKey(name: string | null | undefined): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

export function sameClassName(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = classNameKey(a);
  return key !== '' && key === classNameKey(b);
}

/** One spelling per class, sorted, for dropdowns. */
export function distinctClassNames(names: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, string>();
  for (const raw of names) {
    const key = classNameKey(raw);
    if (key && !byKey.has(key)) byKey.set(key, String(raw).trim());
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

const time = (value: string | null | undefined) => Date.parse(value ?? '') || 0;

/** Published before draft, then newest. */
export function sortTermReports<T extends { is_published?: boolean | null; updated_at?: string | null }>(reports: T[]): T[] {
  return [...reports].sort((a, b) =>
    Number(b.is_published === true) - Number(a.is_published === true) || time(b.updated_at) - time(a.updated_at));
}

/** A learner can have one course published and another still a draft: both must show. */
export function reportFlags(reports: ReadonlyArray<{ is_published?: boolean | null }>): { published: number; drafts: number } {
  const published = reports.filter((r) => r.is_published === true).length;
  return { published, drafts: reports.length - published };
}

const DAY = 86_400_000;

/** Marked by a correction as never having been in this class that term. */
export function takenOffRegister(row: TermRosterRow): boolean {
  return row.status === 'withdrawn' && !!row.ended_at && time(row.ended_at) <= time(row.started_at);
}

/**
 * Did this learner leave before the term was over? The status alone cannot say:
 * moving someone months later also marks last term's row "withdrawn". Leaving in
 * the last 30 days counts as having been there; a stay under two weeks does not.
 */
export function leftBeforeTermEnd(row: TermRosterRow, termEnd: string | null | undefined): boolean {
  if (takenOffRegister(row)) return true;
  if (row.status !== 'withdrawn' || !row.ended_at) return false;
  const ended = time(row.ended_at);
  if (termEnd && ended < time(termEnd) - 30 * DAY) return true;
  return !!row.started_at && ended - time(row.started_at) < 14 * DAY;
}

function placementOf(
  learner: TermLearner,
  reports: TermReport[],
  roster: TermRosterRow | undefined,
  classById: Map<string, TermClassRow>,
  classByName: Map<string, TermClassRow>,
): TermPlacement {
  const report = reports.find((r) => classNameKey(r.section_class)) ?? reports[0];
  const rosterClass = roster?.class_id ? classById.get(roster.class_id) : undefined;
  const registerName = String(roster?.class_name ?? rosterClass?.name ?? '').replace(/\s+/g, ' ').trim();
  if (roster && registerName) {
    return {
      class_id: rosterClass?.id ?? null,
      class_name: registerName,
      grade: String(report?.student_grade ?? '').trim() || String(learner.grade ?? ''),
      school_id: roster.school_id ?? rosterClass?.school_id ?? report?.school_id ?? learner.school_id,
      school_name: String(report?.school_name ?? '').trim() || String(learner.school_name ?? ''),
      source: 'roster',
    };
  }
  if (report) {
    const reportClass = report.class_id ? classById.get(report.class_id) : undefined;
    const className = String(report.section_class ?? '').trim() || reportClass?.name || rosterClass?.name || '';
    const schoolId = report.school_id ?? roster?.school_id ?? learner.school_id;
    const sameNameClass = sameClassName(rosterClass?.name, className)
      ? rosterClass
      : classByName.get(`${schoolId ?? ''}|${classNameKey(className)}`);
    return {
      // Never today's class: a wrong link is worse than no link.
      class_id: report.class_id ?? sameNameClass?.id ?? null,
      class_name: className,
      grade: String(report.student_grade ?? '').trim() || String(learner.grade ?? ''),
      school_id: schoolId ?? null,
      school_name: String(report.school_name ?? '').trim() || String(learner.school_name ?? ''),
      source: 'report',
    };
  }
  return {
    class_id: roster?.class_id ?? null,
    class_name: rosterClass?.name ?? '',
    grade: String(learner.grade ?? ''),
    school_id: roster?.school_id ?? learner.school_id,
    school_name: String(learner.school_name ?? ''),
    source: 'roster',
  };
}

export function buildTermStudents(input: {
  learners: TermLearner[];
  reports: TermReport[];
  rosters?: TermRosterRow[];
  classes: TermClassRow[];
  /** Last day of the term; lets early leavers be told from later moves. */
  termEnd?: string | null;
}): TermStudent[] {
  const classById = new Map(input.classes.map((c) => [c.id, c]));
  const classByName = new Map<string, TermClassRow>();
  for (const c of input.classes) {
    const key = `${c.school_id ?? ''}|${classNameKey(c.name)}`;
    if (!classByName.has(key)) classByName.set(key, c);
  }
  const reportsBy = new Map<string, TermReport[]>();
  for (const r of input.reports) {
    if (!r.student_id) continue;
    reportsBy.set(r.student_id, [...(reportsBy.get(r.student_id) ?? []), r]);
  }
  const rosterBy = new Map<string, TermRosterRow>();
  const early: TermRosterRow[] = [];
  for (const r of input.rosters ?? []) {
    if (!r.student_id || !(r.class_id || r.class_name) || takenOffRegister(r)) continue;
    if (leftBeforeTermEnd(r, input.termEnd)) { early.push(r); continue; }
    if (!rosterBy.has(r.student_id)) rosterBy.set(r.student_id, r);
  }
  // Someone who left early is listed only if they had a report before leaving.
  for (const r of early) {
    if (!rosterBy.has(r.student_id!) && reportsBy.has(r.student_id!)) rosterBy.set(r.student_id!, r);
  }

  const out: TermStudent[] = [];
  for (const learner of input.learners) {
    const reports = sortTermReports(reportsBy.get(learner.id) ?? []);
    const roster = rosterBy.get(learner.id);
    if (reports.length === 0 && !roster) continue;
    const placement = placementOf(learner, reports, roster, classById, classByName);
    const today = (learner.class_id ? classById.get(learner.class_id)?.name : null) ?? learner.section_class ?? '';
    const moved = classNameKey(today) !== '' && classNameKey(placement.class_name) !== '' && !sameClassName(today, placement.class_name);
    out.push({ ...learner, placement, reports, moved_to: moved ? today : null });
  }
  return out.sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
}

export type TermViewer = {
  role: string;
  id: string;
  schoolIds: string[];
  classIds: string[];
  /** Teacher class privacy is off: the teacher may see everyone in their schools. */
  wholeSchool?: boolean;
};

/** May this member of staff see the learner in this term? */
export function canSeeTermStudent(viewer: TermViewer, student: TermStudent): boolean {
  if (viewer.role === 'admin') return true;
  const inSchool = (id: string | null | undefined) => !!id && viewer.schoolIds.includes(id);
  const inClass = (id: string | null | undefined) => !!id && viewer.classIds.includes(id);
  if (viewer.role === 'school') return inSchool(student.placement.school_id) || inSchool(student.school_id);
  if (viewer.role !== 'teacher') return false;
  if (student.reports.some((r) => r.teacher_id === viewer.id)) return true;
  if (inClass(student.class_id) || inClass(student.placement.class_id)) return true;
  return viewer.wholeSchool === true && (inSchool(student.placement.school_id) || inSchool(student.school_id));
}

/** Class list for a term with how many are published, draft and still to do. */
export function termClassSummary(students: TermStudent[]) {
  const byKey = new Map<string, {
    key: string; name: string; school_id: string | null; school_name: string; class_id: string | null;
    students: number; published: number; drafts: number; course_id: string | null; course_name: string | null;
  }>();
  for (const s of students) {
    const nameKey = classNameKey(s.placement.class_name);
    if (!nameKey) continue;
    const key = `${s.placement.school_id ?? ''}|${nameKey}`;
    const row = byKey.get(key) ?? {
      key, name: s.placement.class_name, school_id: s.placement.school_id, school_name: s.placement.school_name,
      class_id: null, students: 0, published: 0, drafts: 0, course_id: null, course_name: null,
    };
    const flags = reportFlags(s.reports);
    row.students += 1;
    if (flags.published > 0) row.published += 1;
    if (flags.drafts > 0) row.drafts += 1;
    row.class_id ??= s.placement.class_id;
    const withCourse = s.reports.find((r) => r.course_id || r.course_name);
    if (withCourse && !row.course_id && !row.course_name) {
      row.course_id = withCourse.course_id;
      row.course_name = withCourse.course_name;
    }
    byKey.set(key, row);
  }
  return [...byKey.values()].sort((a, b) =>
    a.school_name.localeCompare(b.school_name) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Browser helper. Throws on failure so a failed load is never shown as an empty term. */
export async function fetchTermStudents(
  session: { term: string; period: string },
  opts?: { includeRoster?: boolean; signal?: AbortSignal },
): Promise<TermStudent[]> {
  const params = new URLSearchParams({ term: session.term, period: session.period });
  if (opts?.includeRoster) params.set('include_roster', '1');
  const res = await fetch(`/api/reports/term-students?${params}`, { cache: 'no-store', signal: opts?.signal });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(json.students)) {
    throw new Error(json.error || 'The results for this term could not be loaded. Please try again.');
  }
  return json.students as TermStudent[];
}
