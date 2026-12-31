import { describe, expect, it } from 'vitest';
import { certificateSvg, certificatesHtml, longDate, properName, schoolSection, standing, whenDone, type Paper } from './certificate';

const paper: Paper = { id: '1', code: 'AB12CD34EF', number: 'RC-000000000001', date: '2026-12-31', name: 'TESTA LEARNER', course: 'Python for Beginners', programme: 'Teen Developers', part: 1, when: 'First Term, 2026/2027 session', school: 'Green School', grade: 'JSS 1', section: 'Junior Secondary section', project: null };
describe('certificate', () => {
  it('says who, which part, which course and where, and nothing it does not know', () => {
    const svg = certificateSvg(paper);
    for (const words of ['Testa Learner', 'for successfully completing Part 1 of the course', 'Python for Beginners', 'Teen Developers programme', 'JSS 1, Junior Secondary section, Green School', 'First Term, 2026/2027 session', '31 December 2026', 'AB12CD34EF']) expect(svg).toContain(words);
    expect(svg).not.toContain('Project:');
    const old = certificateSvg({ ...paper, part: null, when: null, project: 'My <b>quiz</b>' });
    expect(old).toContain('My &#60;b&#62;quiz&#60;/b&#62;');
    expect(old).not.toMatch(/null|undefined|accredited/);
  });
  it('leaves the grade and section off when the office does, and works the section out from the grade', () => {
    const svg = certificateSvg({ ...paper, grade: null, section: null });
    expect(svg).toContain('>Green School<');
    expect(svg).not.toMatch(/JSS|section/);
    expect(['Nursery 3', 'Basic 4', 'JSS 1', 'SS 2', null].map(schoolSection)).toEqual(['Nursery section', 'Primary section', 'Junior Secondary section', 'Senior Secondary section', null]);
  });
  it('says the school term, or the own dates of a special programme', () => {
    expect(whenDone({ term: 'First Term', session: '2026/2027' })).toBe('First Term, 2026/2027 session');
    expect(whenDone({ special: true, term: 'Third Term', starts: '2026-08-03', ends: '2026-09-04' })).toBe('3 August 2026 to 4 September 2026');
    expect(whenDone({})).toBeNull();
  });
  it('makes a long name smaller so it stays inside the frame', () => {
    const size = Number(certificateSvg({ ...paper, name: 'Oluwatobiloba Ayomikunoluwa Chukwuemeka-Learner Testa' }).match(/font-size="([\d.]+)"[^>]*>Oluwa/)![1]);
    expect(size).toBeLessThan(28);
    expect(size).toBeGreaterThan(18);
  });
  it('puts each on its own page', () => { expect(certificatesHtml([paper, { ...paper, code: 'ZZ' }], 'https://x.test').match(/<svg/g)).toHaveLength(2); });
  it('writes capitals as a name, and keeps a name already written well', () => {
    expect(properName("ADA  O'BRIEN-OBI")).toBe("Ada O'Brien-Obi");
    expect(properName('Ada McLearner')).toBe('Ada McLearner');
    expect(longDate('2026-07-10')).toBe('10 July 2026');
  });
  it('sorts results into earned, nearly and not yet', () => {
    const at = (overall_score: number | null, is_published = true) => standing({ overall_score, is_published });
    expect([at(50), at(49), at(40), at(39), at(null), at(90, false)]).toEqual(['earned', 'near', 'near', 'below', 'below', 'unpublished']);
  });
});
