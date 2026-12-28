import { describe, expect, it } from 'vitest';
import { buildListGroups, classListCsv, classListHtml, columnsWithData, displayPhone, LIST_PRESETS, listIsLandscape, listKey, NAMES_ON_SCREEN, normalizeListConfig, pastTermStudents, resultWord, withoutSchoolInSection, withRightHeadings, type ListConfig } from './class-list';

const students = [
  { id: '11111111-1111-4111-8111-111111111111', full_name: 'Zainab <b>Bello</b>', grade: 'JSS 1', class_name: 'JSS 1A', parent_name: 'Mrs Bello', parent_phone: '+2348031234567' },
  { id: '22222222-2222-4222-8222-222222222222', full_name: 'Ada Okafor', grade: 'JSS 2', class_name: 'JSS 2A', parent_phone: null },
  { id: '33333333-3333-4333-8333-333333333333', full_name: 'Old Learner', grade: 'JSS 2', class_name: 'JSS 2A', parent_phone: '08030000001', session_status: 'carryover_unconfirmed' },
];
const contacts = LIST_PRESETS.find((p) => p.id === 'contacts')!.config;
const info = { subtitle: 'JSS', origin: 'https://x.test', printedOn: 'Today' };

describe('class lists', () => {
  it('groups by class and leaves out last session unless asked', () => {
    expect(buildListGroups(students, contacts).map((g) => [g.label, g.rows.length])).toEqual([['JSS 1A', 1], ['JSS 2A', 1]]);
    expect(buildListGroups(students, { ...contacts, who: 'everyone', group: 'none' })[0].rows).toHaveLength(3);
    expect(buildListGroups(students, { ...contacts, who: 'no_phone' }).flatMap((g) => g.rows.map((r) => r.full_name))).toEqual(['Ada Okafor']);
  });
  it('prints chosen columns with the header on every page and no unsafe text', () => {
    const config = { ...contacts, blanks: ['Paid'], spareRows: 2 };
    const html = classListHtml(buildListGroups(students, config), config, info);
    expect(html).toContain('Parent phone');
    expect(html).toContain('0803 123 4567');
    expect(html).toContain('table-header-group');
    expect(html).not.toContain('<b>Bello');
    expect(html.match(/class="spare"/g)).toHaveLength(2);
  });
  it('turns the paper sideways only when the columns need it', () => {
    expect(listIsLandscape(contacts)).toBe(false);
    expect(listIsLandscape({ ...contacts, columns: ['name', 'class', 'parent', 'phone', 'login', 'rc'] })).toBe(true);
  });
  it('keeps a spreadsheet from running a name as a formula', () => {
    const config = { ...contacts, group: 'none' as const };
    expect(classListCsv([{ label: '', rows: [{ id: students[0].id, full_name: '=1+1' }] }], config)).toContain(`"'=1+1"`);
  });
  it('opens damaged layouts and gives one key per list', () => {
    expect(normalizeListConfig({ columns: ['nope'], spareRows: 'x' })).toMatchObject({ columns: ['name', 'grade'], spareRows: 0 });
    expect(listKey('Parent phone list', 'First Term 2026/2027')).toBe(listKey(' parent PHONE list ', 'first term 2026/2027'));
  });
  it('prints an earlier term with the class they were in then, and leaves out those who had left', () => {
    const then = pastTermStudents([
      { id: students[0].id, full_name: 'Zainab Bello', grade: 'JSS 1', parent_phone: '08031234567', status: 'completed', has_report: true, report_published: true },
      { id: students[1].id, full_name: 'Ada Okafor', class_then: 'JSS 2 Old', status: 'active' },
      { id: students[2].id, full_name: 'Left Early', status: 'withdrawn' },
    ], 'JSS 1A', 'Test School');
    const groups = buildListGroups(then, contacts);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.full_name)])).toEqual([['JSS 1A', ['Zainab Bello']], ['JSS 2 Old', ['Ada Okafor']]]);
    expect(groups[0].rows[0]).toMatchObject({ parent_phone: '08031234567', result: 'Published', school_name: 'Test School' });
    expect(buildListGroups(then, { ...contacts, who: 'everyone' }).flatMap((g) => g.rows)).toHaveLength(3);
  });
  it('leaves foreign numbers as typed', () => { expect(displayPhone('+44 7911 123456')).toBe('+44 7911 123456'); });
});

describe('names handed over by another screen', () => {
  const people = [
    { id: '1', full_name: 'Ada', class_name: 'JSS 1', result: resultWord(1, 1) },
    { id: '2', full_name: 'Bola', class_name: 'JSS 1', result: resultWord(0, 2) },
    { id: '3', full_name: 'Chi', class_name: 'JSS 2', result: resultWord(false, false) },
  ];
  const names = (who: ListConfig['who']) => buildListGroups(people, { ...NAMES_ON_SCREEN, who }).flatMap((g) => g.rows.map((r) => r.full_name));

  it('lists who has a report, published, draft or none', () => {
    expect(names('everyone')).toEqual(['Ada', 'Bola', 'Chi']);
    expect(names('has_result')).toEqual(['Ada', 'Bola']);
    expect(names('published')).toEqual(['Ada']);
    expect(names('draft')).toEqual(['Bola']);
    expect(names('no_result')).toEqual(['Chi']);
  });

  it('offers only columns that have something in them', () => {
    expect(columnsWithData(people)).toEqual(['name', 'class', 'result']);
  });
});

describe('the words on the paper', () => {
  const list = [{ id: '1', full_name: 'Ada', grade: 'JSS 1', class_name: 'Regila · Teen Dev · JSS 1-3' }, { id: '2', full_name: 'Bola', grade: 'JSS 2', class_name: 'Regila · Teen Dev · JSS 1-3' }];

  it('calls JSS 1 the class, and the teaching group the section', () => {
    const config = { ...contacts, columns: ['name', 'grade', 'class'] as ListConfig['columns'] };
    const html = classListHtml(buildListGroups(withoutSchoolInSection(list), config), config, { ...info, school: 'Regila Model School' });
    expect(html).toMatch(/<th class="c-grade">Class<\/th><th class="c-class">Section<\/th>/);
    expect(html).toContain('<td class="c-grade">JSS 1</td><td class="c-class">Teen Dev · JSS 1-3</td>');
    expect(html).toContain('<p class="school">Regila Model School</p>');
    expect(classListCsv([{ label: '', rows: list }], config)).toContain('"No","Name","Class","Section"');
  });

  it('keeps the school in the section when the list has more than one', () => {
    expect(withoutSchoolInSection([...list, { id: '3', full_name: 'Chi', class_name: 'Hilltop · Teen Dev · JSS 1-3' }])[0].class_name).toBe('Regila · Teen Dev · JSS 1-3');
  });

  it('opens an old saved list with the right headings, once', () => {
    const old = '<th class="c-grade">Grade</th><th class="c-class">Class</th>', now = '<th class="c-grade">Class</th><th class="c-class">Section</th>';
    expect(withRightHeadings(old)).toBe(now);
    expect(withRightHeadings(now)).toBe(now);
  });

  it('starts with a plain class list', () => {
    expect(LIST_PRESETS[0].config).toMatchObject({ title: 'Class list', columns: ['name', 'grade', 'rc'] });
  });
});
