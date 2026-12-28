import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { phoneKey } from '@/lib/students/learner-match';
import { shortClass } from '@/lib/timetable/class-times';

/** Custom class lists: choose the columns, who is on it, the order, then print or save. */
export type ListStudent = {
  id: string; full_name: string; email?: string | null; grade?: string | null; gender?: string | null;
  date_of_birth?: string | null; parent_name?: string | null; parent_phone?: string | null; parent_email?: string | null;
  school_name?: string | null; class_name?: string | null; session_status?: string | null;
  /** The card code when the screen already has it. Null for someone who has none. */
  rc?: string | null;
  /** Student, Parent, Teacher. Left out on a list of learners only. */
  kind?: string | null; programme?: string | null; contact?: string | null; family?: string | null; status?: string | null; registered?: string | null; batch?: string | null; source?: string | null;
  /** Their report in the term being looked at. Left out when the screen does not know. */
  result?: 'Published' | 'Draft' | 'None';
};

/** One word for a learner's reports in a term. One published course is enough to be published. */
export function resultWord(published: number | boolean | null | undefined, drafts: number | boolean | null | undefined): 'Published' | 'Draft' | 'None' {
  return Number(published) > 0 ? 'Published' : Number(drafts) > 0 ? 'Draft' : 'None';
}

/** On paper the class is JSS 1 or Basic 4. The teaching group they sit in is the section. */
export const LIST_COLUMNS = {
  name: 'Name', grade: 'Class', class: 'Section', gender: 'Gender', dob: 'Date of birth',
  parent: 'Parent name', phone: 'Parent phone', parent_email: 'Parent email', rc: 'RC number', login: 'Login email', school: 'School', result: 'Result',
  kind: 'Type', programme: 'Programme', contact: 'Phone or email', family: 'Family', status: 'Status', registered: 'Registered', source: 'Came from', batch: 'Registration list',
} as const;
export type ListColumn = keyof typeof LIST_COLUMNS;
/** Columns only some screens know. They are offered where there is something to show. */
const EXTRA_COLUMNS: readonly ListColumn[] = ['result', 'kind', 'programme', 'contact', 'family', 'status', 'registered', 'source', 'batch'];
export const classColumns = (withResult: boolean): ListColumn[] =>
  (Object.keys(LIST_COLUMNS) as ListColumn[]).filter((c) => !EXTRA_COLUMNS.includes(c) || (withResult && c === 'result'));

export type ListConfig = {
  title: string;
  columns: ListColumn[];
  /** Empty columns to write in by hand. */
  blanks: string[];
  who: 'everyone' | 'this_session' | 'with_phone' | 'no_phone' | 'has_result' | 'published' | 'draft' | 'no_result';
  grade: string;
  /** 'screen' keeps the order the list was given in. */
  sort: 'name' | 'grade' | 'class' | 'screen';
  group: 'none' | 'class' | 'grade' | 'school';
  paper: 'auto' | 'portrait' | 'landscape';
  /** Empty numbered lines at the end, for names added by hand. */
  spareRows: number;
  /** Places to sign at the end. */
  signatures: boolean;
};

const base: ListConfig = {
  title: 'Class list', columns: ['name', 'grade'], blanks: [], who: 'this_session', grade: '',
  sort: 'name', group: 'class', paper: 'auto', spareRows: 0, signatures: false,
};

export const LIST_PRESETS: Array<{ id: string; label: string; config: ListConfig }> = [
  { id: 'rc', label: 'Class list', config: { ...base, columns: ['name', 'grade', 'rc'] } },
  { id: 'contacts', label: 'Parent phone list', config: { ...base, title: 'Parent phone list', columns: ['name', 'grade', 'parent', 'phone'] } },
  { id: 'attendance', label: 'Attendance', config: { ...base, title: 'Attendance list', blanks: ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4', 'Wk 5', 'Wk 6', 'Wk 7', 'Wk 8', 'Wk 9', 'Wk 10'], paper: 'landscape' } },
  { id: 'sign', label: 'Sign-in', config: { ...base, title: 'Sign-in list', blanks: ['Time', 'Signature'] } },
  { id: 'pass', label: 'Pass-around paper', config: { ...base, title: 'Please check your details', columns: ['name', 'grade'], blanks: ['Correct name (if wrong)', 'Parent name', 'Parent phone'], spareRows: 8, paper: 'landscape' } },
  { id: 'missing', label: 'No parent phone yet', config: { ...base, title: 'Parent phone needed', who: 'no_phone', blanks: ['Parent name', 'Parent phone'] } },
];

/** Starting point when a screen hands over the names it is showing. */
export const NAMES_ON_SCREEN: ListConfig = { ...base, title: 'Student list', columns: ['name', 'grade', 'class', 'result'], who: 'everyone' };

/** Columns these learners really have something for, so no empty column is offered. */
export function columnsWithData(students: readonly ListStudent[]): ListColumn[] {
  return (Object.keys(LIST_COLUMNS) as ListColumn[]).filter((c) => c === 'name' || students.some((s) => listCell(s, c) !== ''));
}

/** Reads a saved layout safely: an old or half-written one still opens. */
export function normalizeListConfig(raw: unknown): ListConfig {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Partial<ListConfig>;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(v as T) ? (v as T) : fallback);
  const columns = [...new Set((Array.isArray(c.columns) ? c.columns : []).filter((k): k is ListColumn => k in LIST_COLUMNS))];
  return {
    title: String(c.title ?? base.title).slice(0, 120),
    columns: columns.length ? columns : base.columns,
    blanks: (Array.isArray(c.blanks) ? c.blanks : []).map((b) => String(b).slice(0, 40)).slice(0, 20),
    who: pick(c.who, ['everyone', 'this_session', 'with_phone', 'no_phone', 'has_result', 'published', 'draft', 'no_result'], base.who),
    grade: String(c.grade ?? ''),
    sort: pick(c.sort, ['name', 'grade', 'class', 'screen'], base.sort),
    group: pick(c.group, ['none', 'class', 'grade', 'school'], base.group),
    paper: pick(c.paper, ['auto', 'portrait', 'landscape'], base.paper),
    spareRows: Math.max(0, Math.min(60, Math.trunc(Number(c.spareRows)) || 0)),
    signatures: c.signatures === true,
  };
}

export function displayPhone(raw: string | null | undefined): string {
  const ten = phoneKey(raw);
  if (!ten) return String(raw ?? '').trim();
  const digits = String(raw).replace(/\D/g, '');
  // Only Nigerian numbers are rewritten to the 0803 form; others stay as typed.
  return digits.length <= 11 || digits.startsWith('234') ? `0${ten.slice(0, 3)} ${ten.slice(3, 6)} ${ten.slice(6)}` : String(raw).trim();
}

export function listCell(s: ListStudent, column: ListColumn): string {
  switch (column) {
    case 'name': return s.full_name ?? '';
    case 'grade': return s.grade ?? '';
    case 'class': return s.class_name ?? '';
    case 'gender': return s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1).toLowerCase() : '';
    case 'dob': return s.date_of_birth ? s.date_of_birth.slice(0, 10).split('-').reverse().join('/') : '';
    case 'parent': return s.parent_name ?? '';
    case 'phone': return displayPhone(s.parent_phone);
    case 'parent_email': return s.parent_email ?? '';
    case 'rc': return s.rc === undefined ? formatAccessCardCodeDisplay(accessCardCodeForStudent(s.id)) : s.rc ?? '';
    case 'login': return s.email ?? '';
    case 'school': return s.school_name ?? '';
    case 'result': return s.result ?? '';
    case 'kind': case 'programme': case 'contact': case 'family': case 'status': case 'registered': case 'source': case 'batch': return s[column] ?? '';
  }
}

type TermRow = {
  id: string; full_name: string; email?: string | null; grade?: string | null; gender?: string | null; date_of_birth?: string | null;
  parent_name?: string | null; parent_phone?: string | null; parent_email?: string | null;
  class_then?: string | null; status?: string; has_report?: boolean; report_published?: boolean;
};
/** One earlier term's list, ready to print: the class they were in THEN. Those who left before the end are kept apart. */
export function pastTermStudents(rows: readonly TermRow[], className: string, schoolName?: string | null): ListStudent[] {
  return rows.map((s) => ({
    id: s.id, full_name: s.full_name, email: s.email, grade: s.grade, gender: s.gender, date_of_birth: s.date_of_birth,
    parent_name: s.parent_name, parent_phone: s.parent_phone, parent_email: s.parent_email,
    class_name: s.class_then || className, school_name: schoolName ?? '',
    session_status: s.status === 'withdrawn' ? 'left_that_term' : null,
    result: resultWord(s.report_published, s.has_report && !s.report_published),
  }));
}

/** Adds what a screen did not know. What the screen shows is never changed. */
export function fillIn(people: readonly ListStudent[], details: ReadonlyMap<string, Partial<ListStudent>>): ListStudent[] {
  return people.map((person) => {
    const known = details.get(person.id);
    if (!known) return person;
    const filled: Record<string, unknown> = { ...person };
    for (const [key, value] of Object.entries(known)) if (filled[key] == null || filled[key] === '') filled[key] = value;
    return filled as unknown as ListStudent;
  });
}

/** The school is written once at the top, so it is not said again in every section's name. */
export function withoutSchoolInSection(students: readonly ListStudent[]): ListStudent[] {
  const first = new Set(students.map((s) => (s.class_name?.includes(' · ') ? s.class_name.split(' · ')[0] : '')).filter(Boolean));
  return first.size === 1 ? students.map((s) => ({ ...s, class_name: s.class_name ? shortClass(s.class_name) : s.class_name })) : [...students];
}

/** A list saved before the headings were corrected opens with the right ones. */
export const withRightHeadings = (html: string) => html.replaceAll('<th class="c-class">Class</th>', '<th class="c-class">Section</th>').replaceAll('<th class="c-grade">Grade</th>', '<th class="c-grade">Class</th>');

export type ListGroup = { label: string; rows: ListStudent[] };
const cmp = (a?: string | null, b?: string | null) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

export function buildListGroups(students: readonly ListStudent[], config: ListConfig): ListGroup[] {
  const seen = new Set<string>();
  const rows = students.filter((s) => {
    const key = `${s.id}|${s.class_name ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (config.grade && (s.grade ?? '') !== config.grade) return false;
    if (config.who === 'this_session') return s.session_status !== 'carryover_unconfirmed' && s.session_status !== 'left_that_term';
    if (config.who === 'with_phone') return Boolean(phoneKey(s.parent_phone));
    if (config.who === 'no_phone') return !phoneKey(s.parent_phone);
    if (config.who === 'has_result') return s.result === 'Published' || s.result === 'Draft';
    if (config.who === 'published') return s.result === 'Published';
    if (config.who === 'draft') return s.result === 'Draft';
    if (config.who === 'no_result') return s.result === 'None';
    return true;
  });
  if (config.sort !== 'screen') rows.sort((a, b) =>
    (config.sort === 'grade' ? cmp(a.grade, b.grade) : config.sort === 'class' ? cmp(a.class_name, b.class_name) : 0) || cmp(a.full_name, b.full_name));
  if (config.group === 'none') return rows.length ? [{ label: '', rows }] : [];
  const groups = new Map<string, ListStudent[]>();
  for (const s of rows) {
    const label = (config.group === 'class' ? s.class_name : config.group === 'school' ? s.school_name : s.grade) || (config.group === 'class' ? 'No section' : config.group === 'school' ? 'No school' : 'No class written');
    groups.set(label, [...(groups.get(label) ?? []), s]);
  }
  return [...groups].map(([label, r]) => ({ label, rows: r })).sort((a, b) => cmp(a.label, b.label));
}

/** Room each column needs, in characters. Decides the paper when it is left on automatic. */
const WIDTH: Record<ListColumn, number> = { name: 24, grade: 8, class: 20, gender: 7, dob: 11, parent: 20, phone: 14, parent_email: 24, rc: 12, login: 24, school: 20, result: 10, kind: 9, programme: 18, contact: 22, family: 22, status: 10, registered: 11, source: 14, batch: 22 };
export function listIsLandscape(config: ListConfig): boolean {
  if (config.paper !== 'auto') return config.paper === 'landscape';
  return config.columns.reduce((n, c) => n + WIDTH[c], 0) + config.blanks.reduce((n, b) => n + Math.max(10, b.length), 0) > 92;
}

/** Short columns keep to their own room, so the names get the rest. */
export const NARROW: ReadonlyArray<readonly [ListColumn, number]> = [['grade', 24], ['gender', 19], ['dob', 25], ['phone', 33], ['rc', 33], ['result', 24], ['registered', 25]];

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function classListHtml(groups: readonly ListGroup[], config: ListConfig, info: {
  /** Written in bold under the heading. */
  school?: string;
  subtitle: string; origin: string; printedOn: string;
}): string {
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  // A list with parents or teachers on it does not call everyone a learner.
  const mixed = groups.some((g) => g.rows.some((s) => s.kind && s.kind !== 'Student'));
  const word = mixed ? (total === 1 ? 'person' : 'people') : total === 1 ? 'learner' : 'learners';
  const count = (gender: string) => groups.reduce((n, g) => n + g.rows.filter((s) => String(s.gender ?? '').toLowerCase() === gender).length, 0);
  const girlsAndBoys = config.columns.includes('gender') && !mixed ? `<br>${count('male')} boys, ${count('female')} girls` : '';
  const sign = config.signatures ? '<footer><p>Prepared by</p><p>Authorised signature</p><p>Date</p></footer>' : '';
  const span = 1 + config.columns.length + config.blanks.length;
  const head = `<tr><th class="n">No</th>${config.columns.map((c) => `<th class="c-${c}">${LIST_COLUMNS[c]}</th>`).join('')}${config.blanks.map((b) => `<th class="b">${esc(b) || '&nbsp;'}</th>`).join('')}</tr>`;
  const spare = (from: number) => Array.from({ length: config.spareRows }, (_, i) =>
    `<tr class="spare"><td class="n">${from + i + 1}</td>${'<td></td>'.repeat(span - 1)}</tr>`).join('');
  const body = groups.map((g, gi) => {
    const label = g.label && groups.length > 1 ? `<tr class="g"><td colspan="${span}">${esc(g.label)}<span>, ${g.rows.length} ${mixed ? (g.rows.length === 1 ? 'person' : 'people') : g.rows.length === 1 ? 'learner' : 'learners'}</span></td></tr>` : '';
    return label + g.rows.map((s, i) => `<tr><td class="n">${i + 1}</td>${config.columns.map((c) =>
      `<td class="c-${c}">${esc(listCell(s, c))}</td>`).join('')}${'<td class="b"></td>'.repeat(config.blanks.length)}</tr>`).join('')
      + (gi === groups.length - 1 ? spare(g.rows.length) : '');
  }).join('') || spare(0);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc([config.title, info.school, info.subtitle].filter(Boolean).join(' - '))}</title><style>
@page{size:A4 ${listIsLandscape(config) ? 'landscape' : 'portrait'};margin:10mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:#111827;font:10.5pt/1.3 Arial,Helvetica,sans-serif}
header{display:flex;align-items:center;gap:10px;border-bottom:3px solid #1a3a8f;padding-bottom:7px;margin-bottom:8px}
header img{width:40px;height:40px;object-fit:contain}h1{font-size:15pt;margin:0}header p{margin:2px 0 0;font-size:10pt;color:#374151}header .school{font-size:11pt;font-weight:700;color:#111827}
header aside{margin-left:auto;text-align:right;font-size:9.5pt;color:#374151;white-space:nowrap}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:1px solid #9ca3af;padding:5px 6px;text-align:left;vertical-align:middle;overflow-wrap:anywhere}
th{background:#1a3a8f;color:#fff;border-color:#1a3a8f;font-size:9.5pt}tbody tr:nth-child(even) td{background:#f8f9fb}.n{width:30px;text-align:center}td.n{color:#4b5563}
.c-name{font-weight:700;min-width:36mm}${NARROW.map(([c, mm]) => `.c-${c}{width:${mm}mm}`).join('')}.c-phone,.c-rc,.c-registered,.c-dob,.c-grade,.c-gender{white-space:nowrap;overflow-wrap:normal}
.b{min-width:9mm}.spare td{height:27px}.g{break-after:avoid}tbody .g td{background:#e5e7eb;font-weight:700}.g span{font-weight:400;color:#374151}
footer{display:flex;gap:24px;margin-top:22mm;break-inside:avoid}footer p{flex:1;margin:0;border-top:1px solid #111827;padding-top:4px;font-size:10pt}
@media screen{body{padding:10mm}}
</style></head><body><header><img src="${esc(info.origin)}/images/logo.png" alt="" onerror="this.style.display='none'"><div><h1>${esc(config.title)}</h1>${info.school ? `<p class="school">${esc(info.school)}</p>` : ''}<p>${esc(info.subtitle)}</p></div><aside>${total} ${word}${girlsAndBoys}<br>${esc(info.printedOn)}</aside></header><table><thead>${head}</thead><tbody>${body}</tbody></table>${sign}</body></html>`;
}

/** Opens in Excel with phone numbers and RC codes kept as text. */
export function classListCsv(groups: readonly ListGroup[], config: ListConfig): string {
  const cell = (v: string) => {
    // A name starting with = + - @ would run as a formula when opened.
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const rows = [['No', ...config.columns.map((c) => LIST_COLUMNS[c]), ...config.blanks]];
  let n = 0;
  for (const g of groups) for (const s of g.rows) rows.push([String(n += 1), ...config.columns.map((c) => listCell(s, c)), ...config.blanks.map(() => '')]);
  return `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`;
}

/** Same list, same term = same place in the bank, so saving twice keeps one copy. */
export function listKey(title: string, scope = ''): string {
  return `${title} ${scope}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160) || 'list';
}
