/**
 * Pure school-by-school term readiness aggregation for the Admin Results hub.
 *
 * Keeps end-of-term oversight to a single glance: which partner schools are
 * 100% published, which have drafts waiting to publish, and which teachers
 * still have pending learners.
 */

export interface SchoolReadinessRow {
  schoolName: string;
  schoolId: string | null;
  teachers: string[];
  totalStudents: number;
  published: number;
  drafts: number;
  pending: number;
  completionPct: number;
}

export interface TermReadinessSummary {
  schools: SchoolReadinessRow[];
  totals: {
    schoolCount: number;
    schoolsComplete: number;
    totalStudents: number;
    published: number;
    drafts: number;
    pending: number;
    completionPct: number;
  };
}

export function buildSchoolTermReadiness<
  TStudent extends { id: string; school_id?: string | null },
  TReport extends { is_published?: boolean | null; school_id?: string | null },
>(input: {
  students: TStudent[];
  reportsMap: Record<string, TReport | undefined>;
  resolveSchoolName: (student: TStudent) => string;
  resolveTeacherName?: (student: TStudent) => string | null;
}): TermReadinessSummary {
  const buckets = new Map<
    string,
    {
      schoolName: string;
      schoolId: string | null;
      teacherSet: Set<string>;
      totalStudents: number;
      published: number;
      drafts: number;
      pending: number;
    }
  >();

  for (const stu of input.students) {
    const rawName = String(input.resolveSchoolName(stu) || '').trim() || 'Direct / Unassigned';
    const report = input.reportsMap[stu.id];
    const key = rawName.toLowerCase();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        schoolName: rawName,
        schoolId: stu.school_id ?? report?.school_id ?? null,
        teacherSet: new Set<string>(),
        totalStudents: 0,
        published: 0,
        drafts: 0,
        pending: 0,
      };
      buckets.set(key, bucket);
    }
    if (!bucket.schoolId && (stu.school_id || report?.school_id)) {
      bucket.schoolId = stu.school_id ?? report?.school_id ?? null;
    }
    const teacherName = input.resolveTeacherName?.(stu)?.trim();
    if (teacherName) bucket.teacherSet.add(teacherName);

    bucket.totalStudents += 1;
    if (report?.is_published === true) {
      bucket.published += 1;
    } else if (report) {
      bucket.drafts += 1;
    } else {
      bucket.pending += 1;
    }
  }

  const schools: SchoolReadinessRow[] = Array.from(buckets.values())
    .map((b) => ({
      schoolName: b.schoolName,
      schoolId: b.schoolId,
      teachers: Array.from(b.teacherSet).sort((a, c) => a.localeCompare(c)),
      totalStudents: b.totalStudents,
      published: b.published,
      drafts: b.drafts,
      pending: b.pending,
      completionPct: b.totalStudents > 0 ? Math.round((b.published / b.totalStudents) * 100) : 0,
    }))
    // Schools with drafts waiting or unfinished reports bubble to the top; 100% done sits below.
    .sort((a, b) => {
      const aDone = a.completionPct === 100 ? 1 : 0;
      const bDone = b.completionPct === 100 ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      if (b.drafts !== a.drafts) return b.drafts - a.drafts;
      if (a.completionPct !== b.completionPct) return a.completionPct - b.completionPct;
      return a.schoolName.localeCompare(b.schoolName);
    });

  const totalStudents = schools.reduce((s, r) => s + r.totalStudents, 0);
  const published = schools.reduce((s, r) => s + r.published, 0);
  const drafts = schools.reduce((s, r) => s + r.drafts, 0);
  const pending = schools.reduce((s, r) => s + r.pending, 0);
  const schoolsComplete = schools.filter((r) => r.totalStudents > 0 && r.published === r.totalStudents).length;

  return {
    schools,
    totals: {
      schoolCount: schools.length,
      schoolsComplete,
      totalStudents,
      published,
      drafts,
      pending,
      completionPct: totalStudents > 0 ? Math.round((published / totalStudents) * 100) : 0,
    },
  };
}
