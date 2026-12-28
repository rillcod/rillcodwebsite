import { describe, expect, it } from 'vitest';
import { countClasses } from './figures';
import { schoolTree } from './school-tree';
import type { Person } from './types';

const who = (id: string, over: Partial<Person>): Person => ({
  id, full_name: id, email: null, role: 'student', is_active: true, enrollment_type: 'school', school_id: 's', school_name: 'S', class_from_roster: 'S · Teen Dev · JSS 1-3', class_on_profile: null,
  roster_status: null, class_id: 'c1', group: 'here', reports_total: 0, reports_published: 0, reports_draft: 0, has_parent_contact: false, flags: [], grade: 'JSS 1', ...over,
});
const people = [
  who('Bola', {}), who('Ada', { grade: 'JSS 2', group: 'check' }), who('Chi', { reports_published: 1 }), who('Gone', { group: 'left' }),
  who('Nobody', { grade: null, class_id: null, class_from_roster: null }), who('Other', { school_id: 'x' }),
];
const row = (id: string, name: string) => ({ id, name, school_id: 's', teacher_id: 't', status: 'active' });
const classes = countClasses(people, [row('c1', 'S · Teen Dev · JSS 1-3'), row('c2', 'S · Teen Dev · SS 1')], new Map([['s', 'S']]), new Map([['t', 'Amaka']]));

describe('opening a school', () => {
  it('goes from class to section to learner, each learner once', () => {
    const { tree, left, empty } = schoolTree(people, 's', 'class', classes);
    expect(tree.map((b) => [b.label, b.f.here, b.f.check])).toEqual([['JSS 1', 2, 0], ['JSS 2', 0, 1], ['No class written', 1, 0]]);
    expect(tree[0].inside[0].people.map((p) => p.id)).toEqual(['Bola', 'Chi']);
    expect(tree[0].inside[0].section).toEqual({ id: 'c1', teacher: 'Amaka' });
    expect(left).toBe(1);
    expect(empty.map((c) => c.id)).toEqual(['c2']);
  });
  it('goes the other way too, with the same learners', () => {
    const { tree } = schoolTree(people, 's', 'section', classes);
    expect(tree.map((b) => b.inside.map((i) => i.label))).toEqual([['JSS 1', 'JSS 2'], ['No class written']]);
    expect(tree.flatMap((b) => b.inside.flatMap((i) => i.people)).length).toBe(4);
  });
});
