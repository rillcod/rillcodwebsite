/** Plain words for what the tables write down by themselves. The list must match the one in the database. */
const THING: Record<string, { one: string; many: string; group: string }> = {
  attendance: { one: 'attendance mark', many: 'attendance marks', group: 'classes' },
  class_sessions: { one: 'class day', many: 'class days', group: 'classes' },
  classes: { one: 'class', many: 'classes', group: 'classes' },
  timetables: { one: 'timetable', many: 'timetables', group: 'classes' },
  timetable_slots: { one: 'class time', many: 'class times', group: 'classes' },
  class_term_rosters: { one: 'place on a class register', many: 'places on a class register', group: 'classes' },
  live_sessions: { one: 'live class', many: 'live classes', group: 'classes' },
  live_session_series: { one: 'weekly live class', many: 'weekly live classes', group: 'classes' },
  project_groups: { one: 'team', many: 'teams', group: 'classes' },
  portal_users: { one: 'account', many: 'accounts', group: 'students' },
  students: { one: 'learner record', many: 'learner records', group: 'students' },
  enrollments: { one: 'programme enrolment', many: 'programme enrolments', group: 'students' },
  student_transfer_requests: { one: 'move request', many: 'move requests', group: 'students' },
  prospective_students: { one: 'registration', many: 'registrations', group: 'students' },
  parent_student_links: { one: 'parent and child link', many: 'parent and child links', group: 'parents' },
  customer_contact_book: { one: 'contact', many: 'contacts', group: 'parents' },
  consent_forms: { one: 'parent form', many: 'parent forms', group: 'consent' },
  form_leads: { one: 'form reply', many: 'form replies', group: 'consent' },
  courses: { one: 'course', many: 'courses', group: 'lessons' },
  course_curricula: { one: 'scheme of work', many: 'schemes of work', group: 'lessons' },
  lesson_plans: { one: 'lesson plan', many: 'lesson plans', group: 'lessons' },
  lessons: { one: 'lesson', many: 'lessons', group: 'lessons' },
  lesson_materials: { one: 'lesson file', many: 'lesson files', group: 'lessons' },
  content_library: { one: 'library item', many: 'library items', group: 'lessons' },
  flashcard_decks: { one: 'set of flash cards', many: 'sets of flash cards', group: 'lessons' },
  assignments: { one: 'assignment', many: 'assignments', group: 'lessons' },
  showcase_items: { one: 'showcase post', many: 'showcase posts', group: 'lessons' },
  files: { one: 'file', many: 'files', group: 'lessons' },
  assignment_submissions: { one: 'mark on handed-in work', many: 'marks on handed-in work', group: 'results' },
  cbt_exams: { one: 'exam', many: 'exams', group: 'results' },
  cbt_questions: { one: 'exam question', many: 'exam questions', group: 'results' },
  student_progress_reports: { one: 'result', many: 'results', group: 'results' },
  certificates: { one: 'certificate', many: 'certificates', group: 'certificates' },
  announcements: { one: 'announcement', many: 'announcements', group: 'messages' },
  newsletters: { one: 'newsletter', many: 'newsletters', group: 'messages' },
  whatsapp_groups: { one: 'WhatsApp group', many: 'WhatsApp groups', group: 'messages' },
  feedback: { one: 'feedback message', many: 'feedback messages', group: 'messages' },
  invoices: { one: 'invoice', many: 'invoices', group: 'finance' },
  payment_transactions: { one: 'payment', many: 'payments', group: 'finance' },
  receipts: { one: 'receipt', many: 'receipts', group: 'finance' },
  billing_cycles: { one: 'billing period', many: 'billing periods', group: 'finance' },
  instalment_plans: { one: 'payment plan', many: 'payment plans', group: 'finance' },
  subscriptions: { one: 'subscription', many: 'subscriptions', group: 'finance' },
  schools: { one: 'school', many: 'schools', group: 'accounts' },
  teacher_schools: { one: 'teacher’s school', many: 'teachers’ schools', group: 'accounts' },
  partnership_agreements: { one: 'school agreement', many: 'school agreements', group: 'accounts' },
  academic_terms: { one: 'term', many: 'terms', group: 'accounts' },
  programs: { one: 'programme', many: 'programmes', group: 'accounts' },
  special_program_pages: { one: 'special programme page', many: 'special programme pages', group: 'accounts' },
  app_settings: { one: 'setting', many: 'settings', group: 'accounts' },
  system_settings: { one: 'setting', many: 'settings', group: 'accounts' },
};
export const WATCHED = Object.keys(THING);
const DID: Record<string, string> = { added: 'Added', changed: 'Changed', removed: 'Removed' };

/** Is this a line a table wrote down by itself? */
export function changeOf(action: string | null | undefined): { table: string; did: string; group: string } | null {
  const [table, did] = String(action ?? '').split('.');
  return THING[table] && DID[did] ? { table, did, group: THING[table].group } : null;
}

const FIELD: Record<string, string> = {
  is_active: 'on or off', is_deleted: 'deleted or not', class_id: 'class', school_id: 'school', teacher_id: 'teacher', program_id: 'programme', course_id: 'course', term_id: 'term',
  primary_teacher_id: 'teacher', current_course_id: 'course', plan_data: 'the plan', content: 'the writing', content_layout: 'the writing', document_html: 'the document', full_name: 'name',
  value: 'the setting', setting_value: 'the setting', class_arm: 'class arm', rillcod_quota_percent: 'Rillcod’s share', student_count: 'number of children the school gave',
  graded_by: 'who marked it', host_id: 'teacher', matched_student_id: 'the child it belongs to', matched_school_id: 'school', is_published: 'shown to the public',
};
const fieldWord = (f: string) => FIELD[f] ?? f.replace(/_/g, ' ');
const ID_FIELD = /(_id|_by)$/;

export function sayChange(action: string, values?: Record<string, unknown> | null): string | null {
  const c = changeOf(action);
  if (!c) return null;
  const n = Number(values?.rows) || 1;
  return `${DID[c.did]} ${n === 1 ? `${/^[aeiou]/i.test(THING[c.table].one) ? 'an' : 'a'} ${THING[c.table].one}` : `${n.toLocaleString()} ${THING[c.table].many}`}`;
}

const show = (v: unknown) => (v === null || v === undefined || v === '' ? 'empty' : v === true ? 'yes' : v === false ? 'no' : String(v));
/** What was there before and what is there now. Ids mean nothing to a reader, so only the name of the field is given. */
export function sayFields(values?: Record<string, unknown> | null, was?: Record<string, unknown> | null): string | null {
  const fields = Array.isArray(values?.fields) ? values.fields.map(String) : [], names = Array.isArray(values?.names) ? values.names.map(String).filter(Boolean) : [];
  const parts = [...new Set(fields.map((f) => (was && f in was && !ID_FIELD.test(f) && values?.[f] !== '(not shown)' && was[f] !== '(not shown)' ? `${fieldWord(f)}: ${show(was[f])} → ${show(values?.[f])}` : fieldWord(f))))];
  const n = Number(values?.rows) || 1, left = n - names.length;
  return [names.length ? `${names.join(', ')}${left > 0 ? ` and ${left} more` : ''}` : '', parts.join(', ')].filter(Boolean).join('. ') || null;
}
