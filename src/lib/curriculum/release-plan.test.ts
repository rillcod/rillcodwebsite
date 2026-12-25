import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editionInUse, releaseHeadline, releaseNote, releaseStep, releaseTermRows, releasedCopies, termToRelease } from './release-plan';
import { describeWriting, getCurriculumGenerationDefaults } from './generationDefaults';
import { schoolsToCatchUp } from '../server/curriculum-upkeep';

const weeks = (...topics: string[]) => topics.map((topic, i) => ({ week: i + 1, topic }));
const content = (...terms: string[][]) => ({ terms: terms.map((topics, i) => ({ term: i + 1, weeks: weeks(...topics) })) });
const MAIN = content(['Sprites', 'Loops'], ['Games', 'Scores'], ['Showcase']);

describe('what a release would do', () => {
  it('finds a term nobody has released, and leaves the term already being taught alone', () => {
    const rows = releaseTermRows(MAIN, () => content(['Sprites', 'Old loops']), 2);
    expect(rows.map((row) => [row.term, row.state, row.past])).toEqual([[1, 'changed', true], [2, 'new', false], [3, 'new', false]]);
    expect(releaseStep(rows, 2, 0)).toBe('release');
    expect(releaseNote(rows)).toBe('Second Term: 2 weeks added. Third Term: 1 week added.');
  });

  it('asks for nothing when only an earlier term is different', () => {
    const rows = releaseTermRows(MAIN, () => content(['Old'], ['Games', 'Scores'], ['Showcase']), 2);
    expect(releaseStep(rows, 2, 0)).toBe('done');
    expect(releaseStep(rows, 2, 1)).toBe('share');
  });

  it('notices better detail under the same topic, but not a different order of fields', () => {
    const released = { terms: [{ term: 1, weeks: [{ topic: 'Sprites', week: 1 }] }] };
    expect(releaseTermRows({ terms: [{ term: 1, weeks: [{ week: 1, topic: 'Sprites' }] }] }, () => released, 1)[0].state).toBe('same');
    const richer = releaseTermRows({ terms: [{ term: 1, weeks: [{ week: 1, topic: 'Sprites', activity: 'Draw' }] }] }, () => released, 1);
    expect(richer[0]).toMatchObject({ state: 'changed', details: 1, topics: [] });
    expect(releaseNote(richer)).toBe('First Term: 1 week improved.');
  });

  it('stops a release that would take topics away from schools', () => {
    const rows = releaseTermRows(content(['Sprites'], ['Games']), () => MAIN, 2);
    expect(rows[2].state).toBe('missing');
    expect(releaseStep(rows, 2, 0)).toBe('missing');
  });

  it('asks for the next term to be written before anything is released', () => {
    expect(releaseStep(releaseTermRows(content(['Sprites']), () => null, 2), 2, 5)).toBe('write');
  });

  it('keeps each year of a longer course apart', () => {
    const main = { terms: [{ year: 1, term: 1, weeks: weeks('A') }, { year: 2, term: 1, weeks: weeks('B') }] };
    const rows = releaseTermRows(main, () => ({ terms: [{ year: 1, term: 1, weeks: weeks('A') }] }), 1);
    expect(rows.find((row) => row.year === 2)).toMatchObject({ state: 'new', label: 'Year 2, First Term', past: false });
  });

  it('names what is really changing in the headline', () => {
    const rows = releaseTermRows(MAIN, () => content(['Sprites', 'Loops'], ['Games', 'Scores'], ['Old']), 2);
    const base = { termLabel: 'Second Term', session: '2026/2027', starts: '2027-01-08', running: false, note: releaseNote(rows), rows, schools: { without: [] } };
    expect(releaseHeadline({ ...base, step: 'release' })).toEqual({ title: 'Third Term has changes to release', words: 'Second Term 2026/2027 starts 8 January. Third Term: 1 topic changed.' });
  });
});

describe('which term to release for', () => {
  const term = (academic_year: string, term_number: number, start_date: string, end_date: string) => ({ id: start_date, academic_year, term_number, term_label: '', start_date, end_date });
  const TERMS = [term('2027/2028', 1, '2027-09-01', '2027-12-20'), term('2026/2027', 2, '2027-01-08', '2027-04-15'), term('2026/2027', 1, '2026-09-01', '2026-12-20')];
  it('is the next one in a holiday and during a term', () => {
    expect(termToRelease(TERMS, '2026-12-24', () => true)?.start_date).toBe('2027-01-08');
    expect(termToRelease(TERMS, '2026-10-01', () => true)?.start_date).toBe('2027-01-08');
    expect(termToRelease(TERMS, '2027-05-01', () => true)?.academic_year).toBe('2027/2028');
  });
  it('is the running term when schools have nothing for it', () => {
    expect(termToRelease(TERMS, '2027-01-20', () => false)?.start_date).toBe('2027-01-08');
  });
});

describe('what schools already have', () => {
  const row = (school_id: string, release_id: string, effective_term_number: number) => ({ school_id, release_id, effective_term_number });
  it('uses the newest release that has begun, the same way a class does', () => {
    const rows = [row('a', 'first', 1), row('b', 'first', 1), row('a', 'second', 2), row('b', 'second', 2), row('c', 'first', 1)];
    expect(editionInUse(rows, 1).releaseId).toBe('first');
    expect(editionInUse(rows, 2)).toMatchObject({ releaseId: 'second' });
    expect(editionInUse(rows, 2).bySchool.get('c')).toBe('first');
    expect(editionInUse([], 1).releaseId).toBeNull();
  });

  const adopted = (school_id: string, more = {}) => ({ school_id, course_id: 'scratch', release_id: 'r1', academic_session: '2026/2027', effective_term_number: 1, adopted_by: 'office', status: 'active', release: { status: 'published' }, ...more });
  const sessions = new Set(['2026/2027']);
  it('gives a newly approved school what the others have', () => {
    expect(schoolsToCatchUp(['a', 'b', 'new'], [adopted('a'), adopted('b')], sessions)).toMatchObject([{ school_id: 'new', release_id: 'r1', status: 'active' }]);
  });
  it('leaves alone a paused school, a withdrawn release, an old session and a trial at one school', () => {
    expect(schoolsToCatchUp(['a', 'b', 'c'], [adopted('a'), adopted('b'), adopted('c', { status: 'paused' })], sessions)).toEqual([]);
    expect(schoolsToCatchUp(['a', 'b'], [adopted('a', { release: { status: 'retired' } })], sessions)).toEqual([]);
    expect(schoolsToCatchUp(['a', 'b', 'c'], [adopted('a'), adopted('b')], new Set(['2027/2028']))).toEqual([]);
    expect(schoolsToCatchUp(['a', 'b', 'c'], [adopted('a')], sessions)).toEqual([]);
  });
});

describe('writing more topics', () => {
  const labels = { 1: 'First Term', 2: 'Second Term', 3: 'Third Term' };
  const terms = [{ term: 1, weeks: weeks('A') }, { term: 2, weeks: weeks('B') }];
  it('says what is new, what is written over and what stays', () => {
    expect(describeWriting({ terms, format: 'school', selected: [3], year: 1, labels })).toEqual({ terms: 'Third Term', replaced: [], kept: ['First Term', 'Second Term'] });
    expect(describeWriting({ terms, format: 'school', selected: [2, 3], year: 1, labels })).toEqual({ terms: 'Second Term and Third Term', replaced: ['Second Term'], kept: ['First Term'] });
    expect(describeWriting({ terms, format: 'school', selected: [1], year: 2, labels }).replaced).toEqual([]);
  });
  it('warns that another kind of course takes the place of every term', () => {
    expect(describeWriting({ terms, format: 'bootcamp', selected: [3], year: 1, labels }).replaced).toEqual(['First Term', 'Second Term']);
  });
  it('keeps new terms as long as the ones already written', () => {
    const ten = { terms: [{ weeks: Array.from({ length: 10 }) }] };
    expect(getCurriculumGenerationDefaults({ content: ten }).weeksPerTerm).toBe('10');
    expect(getCurriculumGenerationDefaults({}).weeksPerTerm).toBe('8');
  });
});

describe('what schools and families read', () => {
  const release = (id: string, source: string | null, n: number, day: string) => ({ id, source_curriculum_id: source, release_number: n, published_at: day });
  const releases = [release('old', 'python', 2, '2026-08-02'), release('new', 'python', 3, '2026-08-10'), release('other', 'scratch', 1, '2026-08-01'), release('loose', null, 1, '2026-01-01')];

  it('is the copy their school was given, even when a newer one is out', () => {
    expect(releasedCopies(releases, [{ release_id: 'old', effective_term_number: 1 }]).get('python')).toBe('old');
  });

  it('is the newest release when their school was given none', () => {
    const map = releasedCopies(releases, []);
    expect(map.get('python')).toBe('new');
    expect(map.get('scratch')).toBe('other');
    expect(map.size).toBe(2);
  });

  it('has nothing for a curriculum the office has not released', () => {
    expect(releasedCopies(releases, []).has('robots')).toBe(false);
  });

  it('never sends the working copy from the shared list', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/curricula/route.ts'), 'utf8');
    expect(route).toContain('const content = contentOf.get(releaseFor.get(row.id));');
    expect(route).toContain('return content ? [{ ...row, content }] : [];');
  });
});
