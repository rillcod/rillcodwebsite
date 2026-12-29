import { kindOf, outcomeOf, type DeliveryRow, type Outcome } from '@/lib/communication/plain-delivery';
import type { ParentContact } from '@/lib/parents/true-contact';

/** One child, told from what was saved. Nothing here is worked out or guessed; a fact nobody saved is said to be missing. */
export type StoryResult = { term: string; course: string; score: number | null; published: boolean; teacher: string | null; written: string | null; shown: string | null };
export type LearnerStory = {
  school: string | null; class: { id: string; name: string } | null; teacher: string | null; grade: string | null;
  term: string | null;
  now: { published: StoryResult | null; drafts: StoryResult[] };
  earlier: StoryResult[];
  parents: Array<{ name: string | null; phone: string | null; email: string | null }>;
  lessons: { came: number; of: number; last: string | null };
  /** What we wrote to the parent, newest first. */
  messages: Array<{ at: string; channel: string; about: string; to: string; outcome: Outcome }>;
  steps: Array<{ at: string; text: string }>;
};

type Raw = {
  person: { grade: string | null; school_name: string | null; created_at: string | null; last_login: string | null };
  home: { id: string; name: string; teacher_id: string | null } | null;
  terms: Array<{ id: string; label: string; current: boolean; start: string | null }>;
  reports: Array<{ term_id: string | null; report_term: string | null; report_period: string | null; course_name: string | null; overall_score: number | null; is_published: boolean | null; teacher_id: string | null; instructor_name: string | null; created_at: string | null; published_at: string | null }>;
  register: Array<{ term_id: string | null; class_name: string | null; status: string | null; started_at: string | null; ended_at: string | null; reinstated_at: string | null; notes: string | null; updated_by: string | null }>;
  marks: Array<{ status: string | null; term_id: string | null; date: string | null }>;
  parents: ParentContact[];
  messages?: Array<DeliveryRow & { recipient: string | null; created_at: string }>;
  names: ReadonlyMap<string, string>;
};

export function tellStory(raw: Raw): LearnerStory {
  const termOf = new Map(raw.terms.map((t) => [t.id, t])), current = raw.terms.find((t) => t.current) ?? null;
  const by = (id: string | null) => (id && raw.names.get(id)) || null;
  const labelOf = (id: string | null, written = '') => termOf.get(id ?? '')?.label || written || 'a term nobody wrote down';
  const results = raw.reports.map((r) => ({
    id: r.term_id, start: termOf.get(r.term_id ?? '')?.start ?? '',
    is: { term: labelOf(r.term_id, [r.report_term, r.report_period].filter(Boolean).join(' ')), course: r.course_name?.trim() || 'No course written', score: r.overall_score, published: !!r.is_published, teacher: by(r.teacher_id) ?? (r.instructor_name?.trim() || null), written: r.created_at, shown: r.is_published ? r.published_at : null } satisfies StoryResult,
  }));
  const now = results.filter((r) => current && (r.id === current.id || !r.id)).map((r) => r.is);
  const marks = raw.marks.filter((m) => current && m.term_id === current.id);
  const came = raw.marks.filter((m) => ['present', 'late'].includes(String(m.status)) && m.date).map((m) => m.date!).sort();
  const steps: LearnerStory['steps'] = [];
  const say = (at: string | null | undefined, text: string) => { if (at && !Number.isNaN(Date.parse(at))) steps.push({ at, text }); };
  say(raw.person.created_at, 'Account made');
  for (const row of raw.register) {
    const place = `${row.class_name || 'a class with no name'}, ${labelOf(row.term_id)}`;
    say(row.started_at, `Put in ${place}${row.notes ? ` (${row.notes})` : ''}`);
    if (row.reinstated_at && row.reinstated_at !== row.started_at) say(row.reinstated_at, `Marked as here again in ${place}${by(row.updated_by) ? ` by ${by(row.updated_by)}` : ''}`);
    if (row.status !== 'active') say(row.ended_at, `${row.status === 'withdrawn' ? 'Taken off' : 'Finished'} ${place}`);
  }
  for (const { is: r } of results) {
    say(r.written, `${r.term} result written${r.teacher ? ` for ${r.teacher}` : ''}: ${r.course}`);
    say(r.shown, `${r.term} result published`);
  }
  say(raw.person.last_login, 'Last signed in');
  return {
    school: raw.person.school_name, class: raw.home && { id: raw.home.id, name: raw.home.name }, teacher: by(raw.home?.teacher_id ?? null), grade: raw.person.grade,
    term: current?.label ?? null,
    now: { published: now.find((r) => r.published) ?? null, drafts: now.filter((r) => !r.published) },
    earlier: results.filter((r) => current && r.id && r.id !== current.id).sort((a, b) => b.start.localeCompare(a.start)).map((r) => r.is),
    parents: raw.parents.map((p) => ({ name: p.name && p.name !== 'Parent/Guardian' ? p.name : null, phone: p.phone ?? null, email: p.email ?? null })),
    lessons: { came: marks.filter((m) => ['present', 'late'].includes(String(m.status))).length, of: marks.length, last: came.at(-1) ?? null },
    messages: (raw.messages ?? []).map((m) => ({ at: m.created_at, channel: m.channel ?? '', about: kindOf(m) === 'Other message' ? m.subject || 'A message' : kindOf(m), to: m.recipient ?? '', outcome: outcomeOf(m) })).sort((a, b) => b.at.localeCompare(a.at)),
    steps: steps.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  };
}
