import { describe, expect, it } from 'vitest';
import { countClasses, countFigures } from './figures';
import { asShow, emptySections, fits, inPlainWords, inScope, learnerTree, SHOWS, type Show } from './school-tree';
import type { Person } from './types';

const who = (id: string, over: Partial<Person>): Person => ({
  id, full_name: id, email: null, role: 'student', is_active: true, enrollment_type: 'school', school_id: 's', school_name: 'S', class_from_roster: 'S · Teen Dev · JSS 1-3', class_on_profile: null,
  roster_status: null, class_id: 'c1', group: 'here', reports_total: 0, reports_published: 0, reports_draft: 0, has_parent_contact: false, flags: [], grade: 'JSS 1', ...over,
});
const people = [
  who('Bola', {}), who('Ada', { grade: 'JSS 2', group: 'check' }), who('Chi', { reports_published: 1, has_parent_contact: true }), who('Dayo', { reports_draft: 1 }), who('Gone', { group: 'left' }),
  who('Nobody', { grade: null, class_id: null, class_from_roster: null }), who('Other', { school_id: 'x', school_name: 'X', class_id: 'c3' }), who('Teacher', { role: 'teacher' }),
];
const row = (id: string, name: string, over = {}) => ({ id, name, school_id: 's', teacher_id: 't', status: 'active', ...over });
const classes = countClasses(people, [row('c1', 'S · Teen Dev · JSS 1-3'), row('c2', 'S · Teen Dev · SS 1'), row('c3', 'X · Teen Dev · SS 1', { school_id: 'x' })], new Map([['s', 'S'], ['x', 'X']]), new Map([['t', 'Ngozi']]));
const school = inScope(people, { school: 's' }, classes);
const names = (tree: ReturnType<typeof learnerTree>) => tree.flatMap((b) => b.inside.flatMap((i) => i.people.map((p) => p.id))).sort();

describe('opening a number to its names', () => {
  it('goes from class to section to learner, each learner once, with last session left out', () => {
    const tree = learnerTree(school, 'here', ['class', 'section'], classes);
    expect(tree.map((b) => [b.label, b.f.here])).toEqual([['JSS 1', 3], ['No class written', 1]]);
    expect(tree[0].inside[0].section).toEqual({ id: 'c1', teacher: 'Ngozi' });
    expect(names(tree)).toEqual(names(learnerTree(school, 'here', ['section', 'class'], classes)));
    expect(emptySections(school, 's', classes).map((c) => c.id)).toEqual(['c2']);
  });
  it('shows as many names as the number says', () => {
    for (const mine of [school, inScope(people, {}, classes), inScope(people, { teacher: 't' }, classes)]) {
      const f = countFigures(mine), size = (show: Show) => names(learnerTree(mine, show, ['school', 'section'], classes)).length;
      expect([size('here'), size('published'), size('waiting'), size('none'), size('check'), size('contact')]).toEqual([f.here, f.published, f.waiting, f.none, f.check, f.here - f.reach]);
    }
  });
  it('never puts a child from last session under a question about this term', () => {
    const ada = people[1];
    expect((Object.keys(SHOWS) as Show[]).filter((show) => fits(ada, show))).toEqual(['check']);
    expect(asShow('anything')).toBe('here');
  });
  it('says the numbers in plain words', () => {
    expect(inPlainWords(countFigures(school)).join(' ')).toBe('4 children are here this term. Families of 1 can see a result. 1 result is written and only need publishing. 2 still have no result written.'.replace('only need', 'only needs'));
    expect(inPlainWords(countFigures([]))).toEqual(['Nobody has been marked as here this term.']);
  });
});
