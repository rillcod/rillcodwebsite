/**
 * The scheme of work families and schools see: what each class learns, week by week.
 * It is read from the class's own published plan, so there is one plan and one truth.
 * Teacher notes, answers and assignments stay with staff.
 */
import { brandContact } from '@/config/brand';
import { calendarHasStarted, currentTermWeek } from '@/lib/academic/delivery-calendar';

export type SchemeWeekKind = 'lesson' | 'test' | 'exam' | 'project';

export interface SchemeWeek {
  week: number;
  /** Monday-to-Friday style label, such as "1 Sep". Empty when the term has no dates. */
  starts: string;
  topic: string;
  kind: SchemeWeekKind;
  points: string[];
  goals: string[];
  taught: boolean;
}

export interface TermScheme {
  id: string;
  classId: string;
  className: string;
  schoolName: string;
  courseTitle: string;
  termLabel: string;
  /** This week's number; null before the term starts and after the last week. */
  currentWeek: number | null;
  state: 'not_started' | 'running' | 'finished' | 'undated';
  weeks: SchemeWeek[];
}

export const WEEK_KIND_LABELS: Record<SchemeWeekKind, string> = {
  lesson: 'Lesson', test: 'Test', exam: 'Examination', project: 'Project',
};

const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\n|;/) : [])
    .map((item) => text(item).replace(/^[-•*]\s*/, '')).filter(Boolean);

function kindOf(row: Record<string, unknown>): SchemeWeekKind {
  const type = text(row.type || row.syllabus_week_type).toLowerCase();
  if (/exam/.test(type)) return 'exam';
  if (/assess|test/.test(type)) return 'test';
  return /project/.test(type) ? 'project' : 'lesson';
}

export function schemeWeeks(planData: unknown, termStart: string | null, taughtWeeks: readonly number[] = []): SchemeWeek[] {
  const rows = (planData as { weeks?: unknown } | null)?.weeks;
  if (!Array.isArray(rows)) return [];
  const taught = new Set(taughtWeeks.map(Number));
  const byWeek = new Map<number, SchemeWeek>();
  rows.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const row = raw as Record<string, unknown>;
    const week = Number(row.week ?? row.week_number) || index + 1;
    const topic = text(row.topic) || text(row.title);
    if (!topic) return;
    const points = list(row.subtopics);
    const goals = list((row.lesson_plan as { objectives?: unknown } | null)?.objectives ?? row.objectives);
    const same = byWeek.get(week);
    if (same) {
      // Two sessions in one week are one line on the scheme.
      if (!same.topic.includes(topic)) same.topic += ` / ${topic}`;
      same.points = [...new Set([...same.points, ...points])];
      same.goals = [...new Set([...same.goals, ...goals])];
      return;
    }
    let starts = '';
    const day = termStart?.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (day) {
      starts = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3] + (week - 1) * 7))
        .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    }
    byWeek.set(week, { week, starts, topic, kind: kindOf(row), points, goals, taught: taught.has(week) });
  });
  return [...byWeek.values()].sort((a, b) => a.week - b.week);
}

export function schemePosition(weeks: readonly SchemeWeek[], termStart: string | null, now = new Date()): Pick<TermScheme, 'currentWeek' | 'state'> {
  if (!termStart) return { currentWeek: null, state: 'undated' };
  if (!calendarHasStarted(termStart, now)) return { currentWeek: null, state: 'not_started' };
  const week = currentTermWeek(termStart, now);
  return week > (weeks.at(-1)?.week ?? 0) ? { currentWeek: null, state: 'finished' } : { currentWeek: week, state: 'running' };
}

const esc = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One class per sheet. A week is never split across two sheets. */
export function schemeHtml(schemes: readonly TermScheme[], assetBase = ''): string {
  const sheets = schemes.map((scheme) => `<section>
<header><img src="${esc(assetBase)}/logo.png" alt=""/><div class="who"><b>${esc(scheme.schoolName || brandContact.displayName)}</b><span>In partnership with ${esc(brandContact.displayName)}</span></div>
<div class="term">${esc(scheme.termLabel)}</div></header>
<h1>Scheme of Work</h1><p class="class"><b>${esc(scheme.className)}</b> · ${esc(scheme.courseTitle)}</p>
<table><thead><tr><th class="w">Week</th><th>Topic</th><th>What we will cover</th></tr></thead><tbody>
${scheme.weeks.map((week) => `<tr class="${week.kind}"><td class="w"><b>${week.week}</b>${week.starts ? `<span>${esc(week.starts)}</span>` : ''}</td>
<td class="t"><b>${esc(week.topic)}</b>${week.kind === 'lesson' ? '' : `<span class="k">${WEEK_KIND_LABELS[week.kind]}</span>`}</td>
<td>${week.points.length ? `<ul>${week.points.map((point) => `<li>${esc(point)}</li>`).join('')}</ul>` : ''}</td></tr>`).join('\n')}
</tbody></table>
<footer>${esc(brandContact.displayName)} · ${esc(brandContact.phoneShort)} · ${esc(brandContact.web)}</footer></section>`).join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Scheme of Work</title><style>
*{box-sizing:border-box;margin:0;padding:0}@page{size:A4 portrait;margin:12mm}
body{font-family:'Segoe UI',Arial,sans-serif;font-size:10pt;line-height:1.4;color:#111827;background:#fff}
section+section{break-before:page}
header{display:flex;align-items:center;gap:12px;border-bottom:2px solid #111827;padding-bottom:8px}
header img{width:44px;height:44px;object-fit:contain}.who{flex:1}.who b{display:block;font-size:13pt;line-height:1.2}.who span{color:#374151}
.term{font-weight:700;text-align:right}
h1{font-size:17pt;margin-top:10px;line-height:1.2}.class{margin-bottom:10px}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:1px solid #6b7280;padding:5px 7px;text-align:left;vertical-align:top}th{font-weight:700;border-bottom-width:2px}
.w{width:17mm;text-align:center}.w b{font-size:12pt;display:block}.w span{white-space:nowrap;font-size:8.5pt;color:#374151}.t{width:62mm}
.k{display:table;margin-top:3px;border:1px solid #111827;padding:0 5px;font-size:8.5pt;font-weight:700}
ul{padding-left:14px}footer{margin-top:8px;font-size:8.5pt;color:#374151}
</style></head><body>${sheets}</body></html>`;
}

/** A short message version for WhatsApp. */
export function schemeMessage(scheme: TermScheme): string {
  return [
    `*Scheme of Work: ${scheme.termLabel}*`, `${scheme.className} · ${scheme.courseTitle}`, '',
    ...scheme.weeks.map((week) => `Week ${week.week}${week.starts ? ` (from ${week.starts})` : ''}: ${week.topic}${week.kind === 'lesson' ? '' : ` [${WEEK_KIND_LABELS[week.kind]}]`}`),
  ].join('\n');
}
