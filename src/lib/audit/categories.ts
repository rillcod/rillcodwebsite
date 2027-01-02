/**
 * Categories for the activity trail.
 *
 * The trail was a flat stream of technical event names, and one event —
 * parent_student_linked — accounted for 95% of it, so anything that mattered
 * was impossible to find. Grouping events into the questions a school actually
 * asks makes the trail answer them: what changed in the curriculum, who moved
 * a class, which results went out, who looked up a report.
 *
 * Patterns are the glob/comma syntax /api/activity-logs already understands,
 * so this adds no new query surface.
 */

import { WATCHED, changeOf } from "./changes";

export type AuditCategory = {
  id: string;
  label: string;
  /** What question this category answers, in one line. */
  purpose: string;
  /** Glob/comma pattern passed through as eventType. */
  pattern: string;
  /** Highlighted because it carries accountability rather than volume. */
  accountable?: boolean;
};

export const AUDIT_CATEGORIES: AuditCategory[] = [
  {
    id: "curriculum",
    label: "Curriculum decisions",
    purpose: "Who certified an official edition, and which schools received it.",
    pattern: "curriculum.*",
    accountable: true,
  },
  {
    id: "classes",
    label: "Class changes",
    purpose: "Classes made or changed, and learners added to a class or taken off it.",
    pattern: "class.*,class_*,create_class,delete_class,student_direct_claimed_to_class,student_reinstated_to_class",
    accountable: true,
  },
  {
    id: "results",
    label: "Results & grading",
    purpose: "Results published, withdrawn, recalculated, batch-saved, or graded.",
    pattern: "result.published,result.withdrawn,result.recalculated,*progress_report*,override_grade,reports_*,grade_*,finalize_written_exam_grade,record_paper_cbt_scores",
    accountable: true,
  },
  {
    id: "certificates",
    label: "Certificates",
    purpose: "Certificates issued, revoked or reinstated.",
    pattern: "certificate.*,card_*",
    accountable: true,
  },
  {
    id: "checks",
    label: "Result look-ups",
    purpose: "Parents and schools checking a result or scanning a code.",
    pattern: "result_check_*",
  },
  {
    id: "students",
    label: "Students",
    purpose: "Registrations, activations, bulk enrollments, communications and deletions.",
    pattern: "student*,students.*,students_*",
  },
  {
    id: "lessons",
    label: "Lessons and work",
    purpose: "Lessons, plans, schemes, assignments and files written, changed or removed.",
    pattern: "release_teaching_package,delete_lesson_plan_keep_learner_work",
  },
  {
    id: "messages",
    label: "Messages",
    purpose: "Announcements, newsletters, class groups and feedback.",
    pattern: "queue_class_broadcast,write_to_class",
  },
  {
    id: "parents",
    label: "Parents",
    purpose: "Parent accounts linked to or unlinked from a learner.",
    pattern: "parent_student_*",
  },
  {
    id: "consent",
    label: "Consent",
    purpose: "Consent forms, matches and the portals created from them.",
    pattern: "consent_*,*consent*",
  },
  {
    id: "finance",
    label: "Finance",
    purpose: "Invoices, billing notices, statements, payments, receipts, refunds and reconciliation.",
    pattern:
      "*invoice*,*payment*,*refund*,mark_paid,*marked_paid*,*reconciliation*,*settlement*,*billing*,*instalment*,*proof*,*receipt*",
  },
  {
    id: "accounts",
    label: "Accounts and settings",
    purpose: "Account changes, partner schools, academic year and platform settings.",
    pattern:
      "delete_user,delete_school,school_*,update_platform*,academic_year_*,program.*,academic.*,reset_user_password,archive_user,update_user",
  },
];

/** The categories worth showing first: decisions, not traffic. */
export const ACCOUNTABLE_CATEGORIES = AUDIT_CATEGORIES.filter((c) => c.accountable);

/** What to ask the server for, with the lines the tables write by themselves. */
export const askFor = (c: AuditCategory) => [c.pattern, ...WATCHED.filter((t) => changeOf(`${t}.added`)?.group === c.id).map((t) => `${t}.*`)].join(",");

const MATCHERS: { id: string; test: (action: string) => boolean }[] =
  AUDIT_CATEGORIES.map((category) => {
    const parts = category.pattern.split(",").map((p) => p.trim()).filter(Boolean);
    const regexes = parts.map(
      (p) =>
        new RegExp(
          `^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
          "i"
        )
    );
    return { id: category.id, test: (action: string) => regexes.some((r) => r.test(action)) };
  });

/** Which category an event belongs to, for labelling a row in the list. */
export function categoryForAction(action: string | null | undefined): AuditCategory | null {
  if (!action) return null;
  const own = changeOf(action)?.group;
  if (own) return AUDIT_CATEGORIES.find((c) => c.id === own) ?? null;
  const hit = MATCHERS.find((m) => m.test(action));
  return hit ? AUDIT_CATEGORIES.find((c) => c.id === hit.id) ?? null : null;
}
