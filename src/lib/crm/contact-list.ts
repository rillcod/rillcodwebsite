import type { FamilyChild } from '@/lib/crm/family-message';
import { CRM_PIPELINE_STAGE_META, normalizeCrmStage, type CrmPipelineStage } from '@/lib/crm/stages';
import { matchesPerson } from '@/lib/people/search';

export type CrmContact = {
  id: string; full_name: string; email?: string; phone?: string; phone_number?: string; role: string;
  school_name?: string; section_class?: string; source?: string; created_at?: string; pipeline_stage?: string;
  metadata?: Record<string, any>; family?: FamilyChild[];
  /** None of this family's children is in a class now. */
  past_family?: boolean;
};

/** Who a contact is, for one person and for a filter. */
export const WHO: Record<string, [one: string, many: string]> = {
  parent: ['Parent', 'Parents'], lead: ['Enquiry', 'Enquiries'], student: ['Learner', 'Learners'], school: ['School', 'Schools'],
  external: ['WhatsApp only', 'WhatsApp only'], teacher: ['Teacher', 'Teachers'], admin: ['Office', 'Office'],
};
export const whoIs = (role: string) => WHO[role]?.[0] ?? role;

export const SOURCES: Record<string, string> = {
  consent_form: 'A form', form_capture: 'The website', dropped_payment: 'An unfinished payment', portal_registration: 'Registration',
  school_partnership: 'A school request', whatsapp: 'WhatsApp', manual: 'Added by the office', manual_crm: 'Added by the office',
  portal: 'Their account', portal_signup: 'Their account', mobile_application: 'The phone app', contact_book: 'Contacts',
};

export const phoneOf = (c: CrmContact) => c.phone || c.phone_number || '';
/** As people here write it: 0803, not +234803. */
export const phoneShown = (c: CrmContact) => phoneOf(c).replace(/^\+?234(?=\d{10}$)/, '0');
export const isQuiet = (c: CrmContact) => c.metadata?.quiet === true;
export const isLate = (task: { due_at: string | null; status: string }, now = Date.now()) => !!task.due_at && task.status !== 'completed' && new Date(task.due_at).getTime() < now;

/** Learners sign in with an @rillcod.com name that has no inbox. */
export function realEmail(c: { email?: string }): boolean {
  const email = String(c.email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !(email.endsWith('@rillcod.com') && email !== 'support@rillcod.com');
}
export const canWrite = (c: CrmContact) => !isQuiet(c) && Boolean(realEmail(c) || phoneOf(c));

/** A learner or a school is not a new enquiry just because nobody has marked them, so they show no step. */
export function stepOf(c: CrmContact): CrmPipelineStage | null {
  const stage = normalizeCrmStage(c.pipeline_stage);
  return stage === 'prospect' && !['parent', 'lead', 'external'].includes(c.role) ? null : stage;
}
/** The step beside one person's name. */
export const stepOfOne = (stage: CrmPipelineStage) => (stage === 'churned' ? 'Past family' : stepWord(stage).label);
export const stepWord = (stage: CrmPipelineStage) => CRM_PIPELINE_STAGE_META.find((row) => row.value === stage)!;

export type ContactFilters = { search: string; step: string; who: string; school: string; order: string };
export const NO_FILTERS: ContactFilters = { search: '', step: 'all', who: 'all', school: 'all', order: 'name' };
export const NO_SCHOOL = 'No school';
export const schoolOf = (c: CrmContact) => c.school_name?.trim() || NO_SCHOOL;

const ORDER: Record<string, (a: CrmContact, b: CrmContact) => number> = {
  name: (a, b) => a.full_name.localeCompare(b.full_name),
  newest: (a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
  school: (a, b) => Number(schoolOf(a) === NO_SCHOOL) - Number(schoolOf(b) === NO_SCHOOL) || schoolOf(a).localeCompare(schoolOf(b))
    || (a.section_class ?? '').localeCompare(b.section_class ?? '') || a.full_name.localeCompare(b.full_name),
};

/** The list, and how many are at each step before one step is picked. */
export function findContacts(all: readonly CrmContact[], f: ContactFilters) {
  const found = all.filter((c) => (f.who === 'all' || c.role === f.who) && (f.school === 'all' || schoolOf(c) === f.school)
    && (!f.search.trim() || matchesPerson([c.full_name, c.email, phoneOf(c), phoneShown(c), c.school_name, c.section_class, ...(c.family ?? []).map((child) => child.name)], f.search.trim())));
  const steps: Record<string, number> = {};
  for (const c of found) { const step = stepOf(c); if (step) steps[step] = (steps[step] ?? 0) + 1; }
  const rows = (f.step === 'all' ? found : found.filter((c) => stepOf(c) === f.step)).sort(ORDER[f.order] ?? ORDER.name);
  return { rows, steps, total: found.length };
}

const line = (c: CrmContact) => {
  const step = stepOf(c);
  return [c.full_name, whoIs(c.role), (c.family ?? []).map((child) => child.name).join(', '), phoneShown(c), realEmail(c) ? c.email! : '', c.school_name ?? '', step ? stepOfOne(step) : ''];
};
export const LIST_HEAD = ['Name', 'Who', 'Children', 'Phone', 'Email', 'School', 'Step'];
export const listRows = (rows: readonly CrmContact[]) => rows.map(line);

/** A cell that starts like a sum is kept as words. */
const cell = (value: string) => `"${(/^[=+\-@]/.test(value) && !/^\+\d+$/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
export const listCsv = (rows: readonly CrmContact[]) => `\uFEFF${[LIST_HEAD, ...listRows(rows)].map((row) => row.map(cell).join(',')).join('\r\n')}`;

/** What a note in the history is, in plain words. */
export const NOTE_KINDS = [['note', 'Note'], ['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['meeting', 'Visit or meeting']] as const;
const STORY: Record<string, string> = {
  ...Object.fromEntries(NOTE_KINDS), form_submission: 'Filled a form', enrollment: 'Joined', match_approved: 'Child matched', task_followup: 'Follow-up', message: 'Message',
};
export const storyWord = (type: string) => STORY[type] ?? (type.startsWith('email_') ? 'Automatic email' : type.startsWith('whatsapp_') ? 'WhatsApp follow-up' : type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
