import {
  DEFAULT_YOUNG_TO_TEEN_EXIT_GRADE,
  type YoungToTeenExitGrade,
} from '@/lib/classes/programme-transition';
import type { PromotionSettings } from '@/lib/progression/promotion-settings';
import { classifyStudentSessionStatus, getSessionBoundary, type SessionBoundary } from '@/lib/academic/session-scope';
import { isTermlySchoolCalendar } from '@/lib/academic/enrollment-type';

/** The session learners are promoted into: next year's in Third Term, otherwise this one. */
export function promotionSession(live: Pick<SessionBoundary, 'periodLabel' | 'termLabel' | 'startYear'> = getSessionBoundary()): string {
  return live.termLabel === 'Third Term' && live.startYear
    ? `${live.startYear + 1}/${live.startYear + 2}`
    : live.periodLabel;
}

/**
 * Why a learner needs no promotion now, or null when they are due.
 * Without this a second run moves everybody up twice, which a class such as
 * JSS 1-3 cannot show because the learners stay in it.
 */
export function settledForPromotion(
  student: { is_active?: boolean | null; created_at?: string | null; enrollment_type?: string | null; metadata?: Record<string, any> | null },
  roster: { status?: string | null; started_at?: string | null; reinstated_at?: string | null } | null,
  live: SessionBoundary = getSessionBoundary(),
): string | null {
  const target = promotionSession(live);
  if (String(student.metadata?.promoted_session ?? '') === target) return `Already moved up for ${target}`;
  // In Third Term everybody is in place for the session that is ending, and still has to move up.
  if (target !== live.periodLabel) return null;
  if (student.enrollment_type && !isTermlySchoolCalendar(student.enrollment_type)) return null;
  return classifyStudentSessionStatus(student, roster, { boundary: live }) === 'confirmed_current'
    ? `Already placed for ${target}`
    : null;
}

export type SchoolSessionPromotionPolicy = {
  young_to_teen_exit_grade: YoungToTeenExitGrade;
};

export const DEFAULT_SCHOOL_SESSION_PROMOTION_POLICY: SchoolSessionPromotionPolicy = {
  young_to_teen_exit_grade: DEFAULT_YOUNG_TO_TEEN_EXIT_GRADE,
};

function parseExitGrade(raw: unknown): YoungToTeenExitGrade | null {
  if (raw === 'Basic 5' || raw === 'Basic 6') return raw;
  return null;
}

export function resolveSchoolSessionPromotionPolicy(
  settings: PromotionSettings,
): SchoolSessionPromotionPolicy {
  const exit =
    parseExitGrade(settings.young_to_teen_exit_grade)
    ?? DEFAULT_YOUNG_TO_TEEN_EXIT_GRADE;
  return { young_to_teen_exit_grade: exit };
}
