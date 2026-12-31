import { describe, expect, it } from 'vitest';
import { classSheets, type SheetLearner } from './result-sheets';
import { classBroadsheet, officePaperHtml, resultsSummary, type SummaryLine } from './office-printables';
import { draftStops, draftsElsewhere, nextWaiting } from './draft-walk';

const one = (id: string, className: string, schoolName: string, scores: Array<[string, number]>): SheetLearner => ({
  id, name: `Learner ${id}`, grade: 'Basic 5', className, schoolName,
  reports: scores.map(([course_name, overall_score]) => ({ id: `${id}-${course_name}`, course_name, overall_score, overall_grade: 'B3', is_published: true, instructor_name: 'Testa Teacher', engagement_metrics: {} })),
});

describe('class broadsheets', () => {
  const all = [one('a', 'Basic 5', 'North', [['Python', 60]]), one('b', 'Basic 5', 'North', [['Python', 80]]), one('c', 'Basic 5', 'North', []), one('d', 'Basic 5', 'South', [['Python', 99]])];

  it('keeps schools apart', () => {
    const sheets = classSheets(all, new Set(['a', 'b', 'c', 'd']));
    expect(sheets.map((s) => [s.schoolName, s.students.map((x) => x.id)])).toEqual([['North', ['a', 'b', 'c']], ['South', ['d']]]);
  });

  it('lists only the chosen, with their true position in the class', () => {
    const [sheet, ...rest] = classSheets(all, new Set(['a']));
    expect(rest).toHaveLength(0);
    const paper = classBroadsheet(sheet);
    expect(paper.rowsHtml).toContain('Learner a');
    expect(paper.rowsHtml).not.toContain('Learner b');
    expect(paper.rowsHtml.replace(/\s+/g, ' ')).toContain('<td class="c" style="font-weight:800">2</td>');
    expect(paper.subtitle).toContain('1 of 3 learners listed');
    expect(paper.kpis?.find((k) => k.label === 'Class average')?.value).toBe('70%');
  });

  it('gives a learner with two courses a place on both sheets, and one with no result on the main one', () => {
    const room = [one('a', 'JSS 1', 'North', [['Python', 60], ['Robotics', 70]]), one('b', 'JSS 1', 'North', [['Python', 50]]), one('c', 'JSS 1', 'North', [])];
    expect(classSheets(room, new Set(['a', 'b', 'c'])).map((s) => [s.courseName, s.students.map((x) => x.id)])).toEqual([['Python', ['a', 'b', 'c']], ['Robotics', ['a']]]);
  });

  it('keeps the classes of one section apart, each ranked on its own', () => {
    const room = [{ ...one('a', 'Python · Basic 4 - 5', 'North', [['Python', 60]]), grade: 'Basic 5' }, { ...one('b', 'Python · Basic 4 - 5', 'North', [['Python', 90]]), grade: 'Basic 4' }, { ...one('c', 'Python · Basic 4 - 5', 'North', [['Python', 50]]), grade: 'Basic 5' }];
    const paper = classBroadsheet(classSheets(room, new Set(['a', 'b', 'c']))[0]);
    const rows = paper.rowsHtml.replace(/\s+/g, ' ');
    expect(rows.match(/<tr class="group">/g)).toHaveLength(2);
    expect(rows.indexOf('<b>Basic 4</b>')).toBeLessThan(rows.indexOf('<b>Basic 5</b>'));
    expect(rows).toContain('2 learners, average 55%');
    // First in Basic 4 and first in Basic 5, though the scores are far apart.
    expect(rows.match(/font-weight:800">1<\/td>/g)).toHaveLength(2);
    expect(paper.metaItems?.[0]).toEqual({ label: 'Classes', value: 'Basic 4, Basic 5' });
  });

  it('can be one list from A to Z with the class in a column, still ranked inside each class', () => {
    const room = [{ ...one('b', 'Python · Basic 4 - 5', 'North', [['Python', 60]]), grade: 'Basic 5' }, { ...one('a', 'Python · Basic 4 - 5', 'North', [['Python', 50]]), grade: 'Basic 5' }, { ...one('c', 'Python · Basic 4 - 5', 'North', [['Python', 90]]), grade: 'Basic 4' }];
    const paper = classBroadsheet({ ...classSheets(room, new Set(['a', 'b', 'c']))[0], layout: 'list' });
    const cells = paper.rowsHtml.split('</tr>').filter((row) => row.includes('<tr')).map((row) => [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1].replace(/<[^>]+>/g, '').trim()));
    expect(paper.rowsHtml).not.toContain('class="group"');
    expect(cells.map((row) => [row[0], row[1], row[2], row[row.length - 2]])).toEqual([['1', 'Learner a', 'Basic 5', '2'], ['2', 'Learner b', 'Basic 5', '1'], ['3', 'Learner c', 'Basic 4', '1']]);
    expect(cells.every((row) => row.length === paper.headers.length)).toBe(true);
  });

  it('can leave out what is published and what is a draft', () => {
    const [sheet] = classSheets(all, new Set(['a', 'b', 'c']));
    const paper = classBroadsheet({ ...sheet, showStatus: false });
    expect(paper.headers.map((h) => h.label)).not.toContain('Result');
    const rows = paper.rowsHtml.split('</tr>').filter((row) => row.includes('<tr'));
    expect(rows.every((row) => (row.match(/<td/g) ?? []).length === paper.headers.length)).toBe(true);
    expect(officePaperHtml([paper])).not.toMatch(/Published|published|Draft|draft/);
    const short = resultsSummary({ term: '', showStatus: false, lines: [{ name: 'Testa Learner', grade_class: 'Basic 5', section: 'S', schoolName: 'North', course: '', score: '60%', percent: 60, grade: 'C4', status: 'draft', code: 'RC1' }] });
    expect(short.headers.map((h) => h.label)).toEqual(['No.', 'Learner', 'Score', 'Grade', 'RC code']);
    expect(officePaperHtml([short])).not.toMatch(/Published|published|Draft|draft/);
  });

  it('starts each class on its own page', () => {
    const html = officePaperHtml(classSheets(all, new Set(['a', 'd'])).map(classBroadsheet));
    expect(html.match(/<div class="sheet">/g)).toHaveLength(2);
    expect(html).toContain('size: A4 landscape');
  });
});

describe('results summary', () => {
  const line = (over: Partial<SummaryLine>): SummaryLine => ({ name: 'Testa Learner', grade_class: 'Basic 5', section: 'North · Python', schoolName: 'North', course: 'Python', score: '60%', percent: 60, grade: 'C4', status: 'published', code: 'RC1', ...over });
  it('counts only what is listed and escapes names', () => {
    const paper = resultsSummary({ term: 'First Term', lines: [line({}), line({ name: '<b>x', score: '—', percent: null, grade: null, status: 'none', schoolName: 'South' })] });
    expect(paper.kpis?.[0].value).toBe(1);
    expect(paper.kpis?.[1].value).toBe('60%');
    expect(paper.rowsHtml).toContain('&lt;b&gt;x');
    expect(paper.schoolName).toBe('');
    expect(paper.rowsHtml).toContain('South');
    expect(paper.headers.map((h) => h.label)).toEqual(['No.', 'Learner', 'Score', 'Grade', 'Result', 'RC code']);
    const flat = resultsSummary({ term: '', layout: 'list', lines: [line({ name: 'Z' }), line({ name: 'A', grade_class: 'JSS 1', section: 'South · Robotics', schoolName: 'South' })] });
    expect(flat.headers.map((h) => h.label)).toEqual(['No.', 'Learner', 'Class', 'Section', 'Score', 'Grade', 'Result', 'RC code']);
    expect(flat.rowsHtml).not.toContain('class="group"');
    expect(flat.rowsHtml.indexOf('<b>A</b>')).toBeLessThan(flat.rowsHtml.indexOf('<b>Z</b>'));
    const mixed = resultsSummary({ term: '', lines: [line({}), line({ grade_class: 'JSS 1', section: 'North · Robotics', course: 'Robotics' })] });
    expect(mixed.headers.map((h) => h.label)).toEqual(['No.', 'Learner', 'Score', 'Grade', 'Result', 'RC code']);
  });
});

describe('going through drafts', () => {
  const stops = draftStops([{ id: 'a', full_name: 'A' }, { id: 'b', full_name: 'B' }, { id: 'c', full_name: 'C' }], (id) => (id === 'b' ? [{ id: 'b1' }, { id: 'b2' }] : [{ id: `${id}1` }]));
  it('has a stop for every draft', () => { expect(stops.map((s) => s.reportId)).toEqual(['a1', 'b1', 'b2', 'c1']); });
  it('goes on from here, then back to those skipped, then ends', () => {
    expect(nextWaiting(stops, 'b1', () => true)?.reportId).toBe('b2');
    expect(nextWaiting(stops, 'c1', (id) => id === 'a1')?.reportId).toBe('a1');
    expect(nextWaiting(stops, 'c1', () => false)).toBeNull();
    expect(nextWaiting(stops, null, (id) => id !== 'a1')?.reportId).toBe('b1');
  });
  it('counts drafts of other terms only', () => {
    const row = (report_term: string, report_period: string | null) => ({ report_term, report_period });
    expect(draftsElsewhere([row('Third Term', '2025/2026'), row('Third Term', '2025/2026'), row('First Term', '2026/2027'), row('Second Term', null)], { term: 'First Term', year: '2026/2027' })).toEqual([{ term: 'Third Term', year: '2025/2026', count: 2 }]);
  });
});
