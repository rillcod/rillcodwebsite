/** Here this session, nobody has checked yet, or left. Every learner is in exactly one. */
export type Group = 'here' | 'check' | 'left';

export type Person = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  is_active: boolean;
  enrollment_type: string | null;
  school_id?: string | null;
  school_name: string | null;
  /** JSS 1, Basic 4. */
  grade?: string | null;
  /** The section: the teaching group they sit in. */
  class_from_roster: string | null;
  class_on_profile: string | null;
  roster_status: string | null;
  class_id: string | null;
  /** Where a learner stands this session. Staff and parents are 'here' while their account is on. */
  group: Group;
  reports_total: number;
  reports_published: number;
  reports_draft: number;
  has_parent_contact: boolean;
  has_parent_email?: boolean;
  flags: string[] | null;
  /** The school joined after this term ended, so nobody owes this child a result for it. */
  after_term?: boolean;
};

/** Counts of learners. Everything after `left` is about learners who are here. */
export type Figures = {
  here: number; check: number; left: number;
  placed: number;
  /** Result published, written but not published, not written, and not expected. The four add up to `here`. */
  published: number; waiting: number; none: number; fresh: number;
  /** This term's results for learners who are not counted as here. With the ones above, they make every result saved. */
  apart_published: number; apart_waiting: number;
  phone: number; email: number; reach: number;
  /** Null when nobody is here. */
  score: number | null;
};

export type SchoolFigures = Figures & {
  id: string; name: string; city: string | null; state: string | null; status: string | null;
  kind: 'here' | 'check' | 'empty' | 'prospect';
  classes: number; teachers: string[]; todo: string[];
};

export type ClassFigures = Figures & { id: string; name: string; open: boolean; school_id: string | null; school: string | null; teacher_id: string | null; teacher: string | null };

/** What waits in one teacher's open classes. `days` is how long since they signed in; null means never. */
export type TeacherFigures = { id: string; name: string; here: number; check: number; published: number; waiting: number; none: number; fresh: number; days: number | null; phone: string | null; /** Days since the office last reminded them; null when never. */ reminded: number | null };

export type DraftPile = { teacher: string; term: string; current: boolean; courses: string[]; results: number; /** Of these, for learners not here now. */ not_here: number; oldest_days: number | null };

/** How many learners of this session still lack each detail. */
export type LearnerRecords = { learners: number; blank: { gender: number; birthday: number; contact: number } };

/** The term, and when the saved report was counted. Learners are never counted from this saved summary. */
export type Coverage = {
  generated_at: string;
  term_context?: { term_id: string; academic_year: string; term_label: string } | null;
};

export type AccountabilityTab =
  | 'overview'
  | 'schools'
  | 'terms'
  | 'teachers'
  | 'messages'
  | 'system';

/** Plain-language labels for gap flags shown in the UI. */
export const FLAG_LABEL: Record<string, string> = {
  not_checked: 'Not checked yet this session',
  no_class: 'Not put in a class yet',
  no_report: 'No result this term',
  draft_pending: 'Result written, not published',
  no_parent_phone: 'No parent phone number',
  no_parent_email: 'No parent email',
  no_contact: 'No way to reach a parent',
  class_mismatch: 'Wrong class on their account',
  inactive: 'Account turned off',
  no_enrolment_type: 'Enrolment type not set',
  withdrawn: 'Left',
};

export const ROLE_META: Record<string, {
  label: string;
  short: string;
  description: string;
  tone: string;
  bg: string;
  border: string;
}> = {
  student: {
    label: 'Student',
    short: 'Student',
    description: 'A learner. Needs a class, progress reports, and parent contact details.',
    tone: 'text-sky-600 dark:text-sky-400',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/25',
  },
  teacher: {
    label: 'Teacher',
    short: 'Teacher',
    description: 'Teaching staff who write and send progress reports.',
    tone: 'text-violet-600 dark:text-violet-400',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/25',
  },
  parent: {
    label: 'Parent / Guardian',
    short: 'Parent',
    description: 'A parent or guardian who gets results and school messages.',
    tone: 'text-emerald-600 dark:text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/25',
  },
  admin: {
    label: 'Administrator',
    short: 'Admin',
    description: 'Someone who can see every school and fix account problems.',
    tone: 'text-amber-600 dark:text-amber-400',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/25',
  },
  school: {
    label: 'School login',
    short: 'School',
    description: 'The school’s own login for managing its students and staff.',
    tone: 'text-orange-600 dark:text-orange-400',
    bg: 'bg-orange-500/10',
    border: 'border-orange-500/25',
  },
};

export function normalizeRole(role: string | null | undefined): string {
  return (role || '(none)').trim().toLowerCase() || '(none)';
}

export function roleMeta(role: string | null | undefined) {
  const key = normalizeRole(role);
  return ROLE_META[key] ?? {
    label: key === '(none)' ? 'Unknown role' : key.charAt(0).toUpperCase() + key.slice(1),
    short: key === '(none)' ? 'Unknown' : key,
    description: 'This account type is not one of the usual roles.',
    tone: 'text-muted-foreground',
    bg: 'bg-muted',
    border: 'border-border',
  };
}

export function isStudent(p: Person) {
  return normalizeRole(p.role) === 'student';
}

export function isTeacher(p: Person) {
  return normalizeRole(p.role) === 'teacher';
}

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

export function fmtShortDate(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}
