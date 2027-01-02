import { brandContact } from '@/config/brand';
import { escapeHtml } from '@/lib/partnerships/signing';
import { onePage } from '@/lib/print/fit-one-page';
import { KIND_WORDS, sayTime, shortClass, WEEK, type ClassTimes } from '@/lib/timetable/class-times';

/** The timetable on paper: a page for each school, or one page for a teacher who goes to many schools. */
export function timetableHtml(classes: readonly ClassTimes[], options: { title: string; bySchool: boolean; logo: string; date: string }): string {
  const lessons = classes.flatMap((c) => c.meetings.map((m) => ({ ...m, name: options.bySchool ? shortClass(c.name) : c.name, school: c.school ?? 'Online', kind: c.kind === 'school' ? '' : KIND_WORDS[c.kind], teacher: c.teacher ?? '' })));
  const pages = options.bySchool ? [...new Set(lessons.map((l) => l.school))] : [''];
  const paper = (school: string) => {
    const mine = lessons.filter((l) => !school || l.school === school);
    const days = WEEK.filter((day) => mine.some((l) => l.day === day));
    return `<section><header><img src="${escapeHtml(options.logo)}" alt=""><div><h1>${escapeHtml(school || options.title)}</h1><p>Lesson timetable. ${escapeHtml(options.date)}</p></div></header>
${days.map((day) => `<div class="day"><h2>${day}</h2><table>${mine.filter((l) => l.day === day).sort((a, b) => a.start.localeCompare(b.start)).map((l) => `<tr><td class="time">${sayTime(l.start)} to ${sayTime(l.end)}</td><td><b>${escapeHtml(l.name)}</b></td><td>${escapeHtml([options.bySchool ? l.teacher : l.kind || l.school, l.room].filter(Boolean).join(', '))}</td></tr>`).join('')}</table></div>`).join('')}
<footer>Rillcod Technologies. ${escapeHtml(brandContact.phoneShort)}. ${escapeHtml(brandContact.email)}</footer></section>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(options.title)}</title><style>
@page{size:A4;margin:14mm}body{margin:0;font:11pt/1.4 'Segoe UI',Arial,sans-serif;color:#111827}section+section{break-before:page}
header{display:flex;gap:12px;align-items:center;border-bottom:2pt solid #1e3a8a;padding-bottom:10px;margin-bottom:14px}header img{height:44px}h1{margin:0;font-size:16pt}p{margin:2px 0 0}
.day{break-inside:avoid;margin-bottom:12px}h2{margin:0;font-size:11pt;background:#1e3a8a;color:#fff;padding:5px 10px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
table{width:100%;border-collapse:collapse}td{border:1px solid #cbd5e1;padding:6px 10px;vertical-align:top}.time{width:30%;white-space:nowrap}footer{margin-top:14px;font-size:10pt;color:#475569}
</style></head><body ${pages.length === 1 ? onePage(14, 14) : ''}>${pages.map(paper).join('')}</body></html>`;
}
