export type ReportGradingBucket =
  | 'theory'
  | 'assessment'
  | 'classwork'
  | 'assignments'
  | 'practical';

export interface AssignmentTypeAlignment {
  days: number;
  maxPoints: number;
  multiStep: boolean;
  reportBucket: ReportGradingBucket;
  reportBucketLabel: string;
  parentNote: string;
}

const ASSIGNMENT_DEFAULTS: Record<string, AssignmentTypeAlignment> = {
  classwork: {
    days: 1,
    maxPoints: 20,
    multiStep: false,
    reportBucket: 'classwork',
    reportBucketLabel: 'Classwork (In-Class Practice)',
    parentNote: 'Feeds Classwork on the term report card',
  },
  homework: {
    days: 7,
    maxPoints: 20,
    multiStep: false,
    reportBucket: 'assignments',
    reportBucketLabel: 'Assignments (Take-Home Work)',
    parentNote: 'Feeds Assignments on the term report card',
  },
  project: {
    days: 14,
    maxPoints: 100,
    multiStep: true,
    reportBucket: 'practical',
    reportBucketLabel: 'Practical / Projects',
    parentNote: 'Feeds Practical / Projects on the term report card',
  },
  coding: {
    days: 7,
    maxPoints: 50,
    multiStep: true,
    reportBucket: 'practical',
    reportBucketLabel: 'Practical / Projects',
    parentNote: 'Feeds Practical / Projects on the term report card',
  },
  quiz: {
    days: 3,
    maxPoints: 20,
    multiStep: false,
    reportBucket: 'assessment',
    reportBucketLabel: 'Test / CA (Continuous Assessment)',
    parentNote: 'Feeds Test / CA on the term report card',
  },
  exam: {
    days: 7,
    maxPoints: 60,
    multiStep: false,
    reportBucket: 'theory',
    reportBucketLabel: 'Examination',
    parentNote: 'Feeds Examination on the term report card',
  },
  presentation: {
    days: 7,
    maxPoints: 50,
    multiStep: true,
    reportBucket: 'practical',
    reportBucketLabel: 'Practical / Projects',
    parentNote: 'Feeds Practical / Projects on the term report card',
  },
  essay: {
    days: 7,
    maxPoints: 50,
    multiStep: false,
    reportBucket: 'assignments',
    reportBucketLabel: 'Assignments',
    parentNote: 'Feeds Assignments on the term report card',
  },
  research: {
    days: 14,
    maxPoints: 100,
    multiStep: true,
    reportBucket: 'assignments',
    reportBucketLabel: 'Assignments',
    parentNote: 'Feeds Assignments on the term report card',
  },
  lab: {
    days: 7,
    maxPoints: 50,
    multiStep: true,
    reportBucket: 'practical',
    reportBucketLabel: 'Practical / Projects',
    parentNote: 'Feeds Practical / Projects on the term report card',
  },
  discussion: {
    days: 2,
    maxPoints: 10,
    multiStep: false,
    reportBucket: 'classwork',
    reportBucketLabel: 'Classwork (In-Class Practice)',
    parentNote: 'Feeds Classwork on the term report card',
  },
};

export function assignmentGradingAlignment(type: string): AssignmentTypeAlignment {
  return ASSIGNMENT_DEFAULTS[String(type || '').toLowerCase()] ?? ASSIGNMENT_DEFAULTS.homework;
}

/**
 * Defaults for the manual "new assignment" form (from today).
 * Generated week packages use `dueDateForPlanWeek` so deadlines follow the term calendar.
 */

export function formatDatetimeLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function buildAssignmentEntrySuggestion(type: string, now = new Date()) {
  const defaults = assignmentGradingAlignment(type);
  const due = new Date(now);
  due.setDate(due.getDate() + defaults.days);
  due.setHours(18, 0, 0, 0);
  if (due.getDay() === 6) due.setDate(due.getDate() + 2);
  if (due.getDay() === 0) due.setDate(due.getDate() + 1);

  return {
    dueDate: formatDatetimeLocal(due),
    maxPoints: defaults.maxPoints,
    multiStep: defaults.multiStep,
    reportBucket: defaults.reportBucket,
    reportBucketLabel: defaults.reportBucketLabel,
    parentNote: defaults.parentNote,
  };
}
