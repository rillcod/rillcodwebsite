import type { SupabaseClient } from '@supabase/supabase-js';
import { OFFICE_DAYS, USUAL_OFFICE } from '@/config/office';
import { DEFAULT_PROMOTION_RULES } from '@/lib/progression/promotion-intelligence';

/**
 * Every rule an administrator can change on the Settings page.
 *
 * The page, the saving route and the code that obeys the rule all read this one list, so
 * a rule cannot be shown without existing, and its usual value cannot differ between them.
 * Add a rule here only together with the code that obeys it (platform-rules.test.ts checks).
 */
type RuleBase = { label: string; help?: string };
export type Rule = RuleBase & (
  | { kind: 'switch'; usual: boolean }
  | { kind: 'number'; usual: number; min: number; max: number }
  | { kind: 'time'; usual: string }
  | { kind: 'text'; usual: string; /** Typed on several lines. */ lines?: boolean }
  | { kind: 'choice'; usual: string; options: ReadonlyArray<readonly [value: string, label: string]> }
);

export const PLATFORM_RULES = {
  'lms.ops.communication': {
    title: 'Messages',
    about: 'What may be sent, when, and how much.',
    rules: {
      allow_email_notifications: { kind: 'switch', usual: true, label: 'Automatic emails', help: 'Reminders, invitations and updates. Codes, receipts, logins and results always go.' },
      allow_whatsapp_notifications: { kind: 'switch', usual: true, label: 'Automatic WhatsApp messages' },
      quiet_hours_start: { kind: 'time', usual: '21:00', label: 'Stop reminders at' },
      quiet_hours_end: { kind: 'time', usual: '06:00', label: 'Start reminders at', help: 'Daily reminders wait for this time, then go out by themselves.' },
      whatsapp_primary_mode: { kind: 'switch', usual: true, label: 'Use WhatsApp first' },
      allow_inapp_fallback: { kind: 'switch', usual: true, label: 'Learners and parents can write in the app' },
      student_dm_daily_limit: { kind: 'number', usual: 12, min: 1, max: 200, label: 'Messages a learner can send in a day' },
      parent_dm_daily_limit: { kind: 'number', usual: 20, min: 1, max: 200, label: 'Messages a parent can send in a day' },
      cooldown_seconds_between_messages: { kind: 'number', usual: 20, min: 0, max: 3600, label: 'Seconds to wait between messages' },
      blocked_keywords_enabled: { kind: 'switch', usual: true, label: 'Stop messages with blocked words' },
      blocked_keywords_list: { kind: 'text', usual: 'abuse,insult,threat,spam', label: 'Blocked words', help: 'Put a comma between them.' },
      auto_escalate_after_reports: { kind: 'number', usual: 3, min: 1, max: 50, label: 'Reports before an admin is told' },
      require_staff_assignment_for_external_wa: { kind: 'switch', usual: false, label: 'Give an outside WhatsApp chat to a staff member before replying' },
    },
  },
  'lms.ops.registration': {
    title: 'Registration and fees',
    about: 'What families can join on the website, and what it costs at school. Online classes and special programmes keep their own times and fees on the Special programmes page.',
    rules: {
      school_term_fee: { kind: 'number', usual: 20_000, min: 500, max: 1_000_000, label: 'Partner school, one term (₦)' },
      school_holiday_open: { kind: 'switch', usual: true, label: 'Partner school holiday classes are open' },
      school_holiday_fee: { kind: 'number', usual: 30_000, min: 500, max: 1_000_000, label: 'Partner school, one holiday (₦)' },
      part_payment_percent: { kind: 'number', usual: 50, min: 10, max: 90, label: 'Paid first when a family pays in parts (%)', help: 'Only for programmes that allow paying in parts.' },
    },
  },
  'lms.ops.online': {
    title: 'Online classes',
    about: 'The recording holds the teacher’s screen and voice only. No learner is seen or heard in it.',
    rules: {
      record_classes: { kind: 'switch', usual: true, label: 'Record every online class by itself', help: 'It starts when the first learner comes in. The teacher can stop it. A learner who missed the class can watch it.' },
      recording_keep_days: { kind: 'number', usual: 60, min: 7, max: 180, label: 'Days a recording is kept', help: 'Then it is deleted for good, so our free storage never fills up. A change is for new recordings.' },
    },
  },
  'lms.ops.office': {
    title: 'Our office',
    about: 'Shown on the website, in emails and on every paper. Papers already sent keep the address they were sent with.',
    rules: {
      office_street: { kind: 'text', usual: USUAL_OFFICE.office_street, label: 'Street' },
      office_city: { kind: 'text', usual: USUAL_OFFICE.office_city, label: 'Town, state and country', help: 'Put a comma between them.' },
      office_days: { kind: 'choice', usual: USUAL_OFFICE.office_days, options: OFFICE_DAYS, label: 'Open on' },
      office_opens: { kind: 'time', usual: USUAL_OFFICE.office_opens, label: 'Opens at' },
      office_closes: { kind: 'time', usual: USUAL_OFFICE.office_closes, label: 'Closes at' },
      google_review_link: { kind: 'text', usual: '', label: 'Google review link', help: 'In your Google Business Profile, press “Ask for reviews” and copy the link here. Parents then see it. Leave it empty to hide it.' },
    },
  },
  'lms.ops.careers': {
    title: 'Jobs',
    about: 'Shown on the Careers page of the website. Applications come to Help requests, and to your email.',
    rules: {
      open_jobs: { kind: 'text', lines: true, usual: '', label: 'Open jobs', help: 'One job on each line: the name, a colon, then what the person does. Leave it empty when no job is open.' },
    },
  },
  'lms.ops.social': {
    title: 'Our social media',
    about: 'Shown on the website. Type your name on each one, such as @rillcod, or paste the whole address. Leave one empty to hide it.',
    rules: {
      social_tiktok: { kind: 'text', usual: '@rillcodtech', label: 'TikTok' },
      social_x: { kind: 'text', usual: '@rillcod_', label: 'X (Twitter)' },
      social_instagram: { kind: 'text', usual: '@rillcod', label: 'Instagram' },
      social_threads: { kind: 'text', usual: '@rillcod', label: 'Threads' },
      social_facebook: { kind: 'text', usual: '@rillcodd', label: 'Facebook' },
      social_youtube: { kind: 'text', usual: '@rillcodtech', label: 'YouTube' },
      social_linkedin: { kind: 'text', usual: '@rillcod', label: 'LinkedIn' },
    },
  },
  'lms.ops.approvals': {
    title: 'Who can publish',
    about: 'When a switch is on, teachers prepare the work and an admin publishes it.',
    rules: {
      report_publish_needs_approval: { kind: 'switch', usual: false, label: 'Results are published by an admin only' },
      lesson_publish_needs_approval: { kind: 'switch', usual: false, label: 'Class plans are published by an admin only' },
    },
  },
  'lms.ops.alerts': {
    title: 'Learners who need help',
    about: 'A daily list for each teacher, in term time only.',
    rules: {
      notify_teacher_on_risk: { kind: 'switch', usual: false, label: 'Tell teachers in the app' },
      email_teacher_on_risk: { kind: 'switch', usual: false, label: 'Email it to them too' },
    },
  },
  'lms.ops.promotion': {
    title: 'Moving up to the next class',
    about: 'What a learner needs. A school can set its own under Session promotion.',
    rules: {
      min_attendance_pct: { kind: 'number', usual: DEFAULT_PROMOTION_RULES.min_attendance_pct, min: 0, max: 100, label: 'Lowest attendance (%)' },
      min_assessment_avg_pct: { kind: 'number', usual: DEFAULT_PROMOTION_RULES.min_assessment_avg_pct, min: 0, max: 100, label: 'Lowest average mark (%)' },
      allow_conditional_promotion: { kind: 'switch', usual: DEFAULT_PROMOTION_RULES.allow_conditional_promotion, label: 'Allow moving up on trial' },
      conditional_promotion_min_pct: { kind: 'number', usual: DEFAULT_PROMOTION_RULES.conditional_promotion_min_pct, min: 0, max: 100, label: 'Lowest average mark on trial (%)' },
      young_to_teen_exit_grade: { kind: 'choice', usual: 'Basic 6', options: [['Basic 5', 'Basic 5'], ['Basic 6', 'Basic 6']], label: 'Last class before Teen Developers' },
    },
  },
  'lms.ops.ai': {
    title: 'AI pictures',
    about: 'Our own picture makers are always tried first.',
    rules: {
      free_picture_fallback: { kind: 'switch', usual: true, label: 'Use the free public picture maker when ours are busy', help: 'The picture’s description is sent to Pollinations.ai.' },
    },
  },
  'lms.ops.permissions': {
    title: 'Class records',
    about: 'When a learner’s profile and class list do not agree.',
    rules: {
      accountability_auto_fix_class_mismatch: { kind: 'switch', usual: false, label: 'Correct the profile from the class list' },
    },
  },
  'lms.ops.integrity': {
    title: 'Protection from misuse',
    about: 'Slows down anyone sending too many changes at once.',
    rules: {
      api_mutation_rate_limit_enabled: { kind: 'switch', usual: true, label: 'Limit how fast changes are sent' },
      api_mutation_requests_per_window: { kind: 'number', usual: 180, min: 30, max: 5000, label: 'Changes allowed in each period' },
      api_mutation_window_seconds: { kind: 'number', usual: 60, min: 10, max: 3600, label: 'Length of each period (seconds)' },
      api_origin_guard_mode: { kind: 'choice', usual: 'observe', options: [['observe', 'Watch only'], ['enforce', 'Stop them'], ['off', 'Off']], label: 'Changes sent from other websites' },
      api_additional_allowed_origins: { kind: 'text', usual: '', label: 'Other websites that are allowed', help: 'Put a comma between them.' },
    },
  },
} as const satisfies Record<string, { title: string; about: string; rules: Record<string, Rule> }>;

export type RuleSection = keyof typeof PLATFORM_RULES;
export const RULE_SECTIONS = Object.keys(PLATFORM_RULES) as RuleSection[];

type ValueOf<R> = R extends { kind: 'switch' } ? boolean : R extends { kind: 'number' } ? number : string;
export type RuleValues<S extends RuleSection> = { -readonly [K in keyof (typeof PLATFORM_RULES)[S]['rules']]: ValueOf<(typeof PLATFORM_RULES)[S]['rules'][K]> };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Null when the value is fine, or a plain sentence saying what to correct. */
export function ruleProblem(rule: Rule, value: unknown): string | null {
  switch (rule.kind) {
    case 'switch': return typeof value === 'boolean' ? null : `${rule.label}: choose on or off.`;
    case 'number': return typeof value === 'number' && Number.isInteger(value) && value >= rule.min && value <= rule.max
      ? null : `${rule.label}: enter a whole number from ${rule.min} to ${rule.max}.`;
    case 'time': return typeof value === 'string' && TIME.test(value) ? null : `${rule.label}: enter a time.`;
    case 'choice': return rule.options.some(([option]) => option === value) ? null : `${rule.label}: choose one from the list.`;
    case 'text': return typeof value === 'string' && value.length <= 2000 ? null : `${rule.label}: this is too long.`;
  }
}

const rulesOf = (section: RuleSection) => Object.entries(PLATFORM_RULES[section].rules) as Array<[string, Rule]>;

/** The saved values, with the usual one wherever nothing usable was saved. */
export function readRules<S extends RuleSection>(section: S, saved: unknown): RuleValues<S> {
  let source: unknown = saved;
  if (typeof saved === 'string') {
    try { source = JSON.parse(saved); } catch { source = null; }
  }
  const from = source && typeof source === 'object' ? source as Record<string, unknown> : {};
  return Object.fromEntries(rulesOf(section).map(([key, rule]) => [key, ruleProblem(rule, from[key]) ? rule.usual : from[key]])) as RuleValues<S>;
}

export function sectionProblem(section: RuleSection, values: Record<string, unknown>): string | null {
  for (const [key, rule] of rulesOf(section)) {
    const problem = ruleProblem(rule, values[key]);
    if (problem) return problem;
  }
  return null;
}

/** Read one section's rules. A failed read throws: the caller knows which side is safe. */
export async function loadRules<S extends RuleSection>(db: SupabaseClient<any>, section: S): Promise<RuleValues<S>> {
  const { data, error } = await db.from('app_settings').select('value').eq('key', section).maybeSingle();
  if (error) throw new Error(`The settings could not be read: ${error.message}`);
  return readRules(section, (data as { value?: unknown } | null)?.value);
}

/** Is it inside the hours when reminders must wait? Nigerian time, and the hours may cross midnight. */
export function isQuietTime(rules: { quiet_hours_start: string; quiet_hours_end: string }, now = new Date()): boolean {
  const { quiet_hours_start: start, quiet_hours_end: end } = rules;
  if (start === end) return false;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return start < end ? clock >= start && clock < end : clock >= start || clock < end;
}

/** A sentence for the teacher when publishing is kept for an admin, else null. */
export async function publishBlocked(db: SupabaseClient<any>, role: string | null | undefined, what: 'report' | 'lesson'): Promise<string | null> {
  if (role === 'admin') return null;
  const rules = await loadRules(db, 'lms.ops.approvals');
  if (what === 'report') return rules.report_publish_needs_approval ? 'An admin publishes results. Save your work and it will be waiting for them.' : null;
  return rules.lesson_publish_needs_approval ? 'An admin publishes class plans. Save your work and it will be waiting for them.' : null;
}
