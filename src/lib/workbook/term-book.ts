/**
 * The activity book for one class and one term, made from the class's own scheme of work.
 *
 * It uses the same sheets and the same two-ink rule as the year book in `workbook-html.ts`.
 * The year book is planned from a level's yearly focus; this one has a page for each topic
 * the class will really be taught, so the page a learner opens is this week's lesson.
 */
import { brandContact } from '@/config/brand';
import { WEEK_KIND_LABELS, type SchemeWeek, type TermScheme } from '@/lib/academic/term-scheme';
import { PRINT_COST } from './plan';
import { colourPage, doneBox, drawBox, esc, monoPage, ruledLines, STYLES, twoColumnGrid } from './workbook-html';

type BookWeek = Pick<SchemeWeek, 'topic' | 'kind' | 'points' | 'goals' | 'starts' | 'task'> & { label: string };

/** Topics moved to next term are left out; topics brought in from last term come first. */
export function bookWeeks(scheme: TermScheme): BookWeek[] {
  return [
    ...(scheme.carriedIn ?? []).filter((item) => !item.taught).map((item) => ({
      topic: item.topic, kind: 'lesson' as const, points: [], goals: [], starts: '', label: `From ${item.from}`,
    })),
    ...scheme.weeks.filter((week) => !week.carried).map((week) => ({ ...week, label: `Week ${week.week}` })),
  ];
}

/** Pages, and what one copy costs in ink and paper. Binding is extra: it has not been quoted. */
export function termBookCost(scheme: TermScheme): { pages: number; perCopy: number } {
  const inside = bookWeeks(scheme).length + 2;
  return { pages: inside + 1, perCopy: PRINT_COST.colour + inside * PRINT_COST.mono };
}

const bullets = (items: string[], most: number) =>
  `<ul class="tb-list">${items.slice(0, most).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`;

const step = (number: number, title: string, words: string) =>
  `<div class="m-step"><span class="m-step-n">${number}</span><div><b>${title}</b><p>${esc(words)}</p></div></div>`;

function weekPage(week: BookWeek, index: number, foot: string): string {
  const eyebrow = [week.label, week.starts, week.kind === 'lesson' ? '' : WEEK_KIND_LABELS[week.kind]].filter(Boolean).join(' · ');
  const aims = week.goals.length ? week.goals : week.points;
  const page = (body: string) => monoPage(week.topic, eyebrow, body + doneBox(), foot);

  // Many terms end with a project in the examination week.
  const project = week.kind === 'project' || (week.kind === 'exam' && /\bproject\b/i.test(week.topic));
  if (!project && (week.kind === 'test' || week.kind === 'exam')) {
    return page(`${week.points.length ? `<div class="m-panel"><b>Get ready for these</b>${bullets(week.points, 6)}</div>` : ''}
      ${twoColumnGrid('I know this well', 'I will practise this')}
      <div class="m-panel"><b>My teacher’s advice</b>${ruledLines(3)}</div>`);
  }
  if (project) {
    return page(`${week.task ? step(1, 'Make it', week.task) : aims.length ? `<div class="m-panel"><b>What to make</b>${bullets(aims, 4)}</div>` : ''}
      ${drawBox('My plan, or a drawing of what I made')}
      <div class="m-panel"><b>The hardest part, and how I solved it</b>${ruledLines(4)}</div>`);
  }
  // The space to write changes from week to week, so ten pages do not feel like one page ten times.
  const [ask, space] = [
    ['Draw what you made. Label two parts.', drawBox('Draw here')],
    ['Write the steps you took, in order: 1, 2, 3.', ruledLines(7)],
    ['What went wrong? How did you fix it?', twoColumnGrid('What went wrong', 'How I fixed it')],
  ][index % 3];
  return page(`${aims.length ? `<div class="m-panel"><b>By the end I can</b>${bullets(aims, 3)}</div>` : ''}
    ${step(1, 'Do it', week.task || 'Follow your teacher, then make it again on your own.')}
    ${step(2, 'Show what you did', ask)}
    ${space}`);
}

export function buildTermBookHTML(scheme: TermScheme): string {
  const weeks = bookWeeks(scheme);
  const foot = `${scheme.courseTitle} · ${scheme.termLabel}`;
  const cover = colourPage(`<div class="cov">
      <div class="cov-top"><div class="cov-brand">${esc(brandContact.displayName)}</div><div class="cov-year">${esc(scheme.termLabel)}</div></div>
      <div class="cov-mid">
        <h1 class="cov-title">${esc(scheme.courseTitle)}</h1>
        <p class="cov-sub">My activity book</p>
      </div>
      <div class="cov-name">
        <label>This book belongs to</label><div class="cov-rule"></div>
        <label>My class</label><div class="cov-rule"></div>
        <label>My school</label><div class="cov-rule"><span class="cov-filled">${esc(scheme.schoolName)}</span></div>
      </div>
    </div>`);
  const plan = monoPage('What I will learn', scheme.termLabel, `
      <p class="m-lede">One page for each week. Tick it when the page is done.</p>
      <table class="tb-plan"><tbody>${weeks.map((week) => `<tr><td>${esc(week.label)}</td><td>${esc(week.topic)}</td><td><span class="done-box"></span></td></tr>`).join('')}</tbody></table>
      <div class="m-panel tb-goal"><b>My goal for this term</b>${ruledLines(2)}</div>`, foot);
  const end = monoPage('What I made this term', 'Show this page at home', `
      <table class="plog"><thead><tr><th>What I made</th><th>Date</th><th>Who I showed</th></tr></thead>
      <tbody>${Array.from({ length: 6 }, () => '<tr><td></td><td></td><td></td></tr>').join('')}</tbody></table>
      <div class="m-panel tb-goal"><b>I am most proud of</b>${ruledLines(3)}</div>
      <div class="m-panel tb-goal"><b>A word from my parent</b>${ruledLines(3)}</div>`, foot);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(scheme.courseTitle)} activity book, ${esc(scheme.termLabel)}</title>
<style>${STYLES}
  .page:last-child { page-break-after: auto; }
  .page-mono { overflow-wrap: anywhere; }
  .tb-list { margin: 0; padding-left: 6mm; font-size: 12pt; line-height: 1.45; color: #222222; }
  .tb-plan { width: 100%; border-collapse: collapse; font-size: 11.5pt; }
  .tb-plan td { border-bottom: 1px solid #999999; padding: 2mm 2mm; vertical-align: middle; }
  .tb-plan td:first-child { width: 34mm; font-weight: 700; }
  .tb-plan td:last-child { width: 12mm; }
  .tb-plan .done-box { display: block; }
  .tb-goal { flex: 1; display: flex; flex-direction: column; min-height: 30mm; }
  .m-panel .lines { min-height: 34mm; }
</style></head><body>
${cover}
${plan}
${weeks.map((week, index) => weekPage(week, index, foot)).join('\n')}
${end}
</body></html>`;
}
