import { describe, expect, it } from 'vitest';
import { familiesOf } from '@/components/parents/JoinedFamilies';
import { namedAfterChild } from './contact';

describe('a parent who wrote the child’s name', () => {
  it('is noticed in any order, and a shared name or a title is not a mistake', () => {
    expect(namedAfterChild('TOBI MARK', ['Mark Tobi'])).toBe(true);
    expect(namedAfterChild('Mrs Tobi Mark', ['Tobi Mark'])).toBe(false);
    expect(namedAfterChild('Joy Mark', ['Tobi Mark'])).toBe(false);
    expect(namedAfterChild('Eric', ['Eric'])).toBe(false);
    expect(namedAfterChild('', [null])).toBe(false);
  });
  it('comes first, and each parent is one card with all their children', () => {
    const link = (id: string, parent: string, child: string) => ({ id, created_at: '', parent_id: parent, parent_name: parent, parent_email: null, parent_phone: null, student_user_id: id, student_name: child, school_name: null, class_name: null });
    const out = familiesOf([link('1', 'Ada Bello', 'Musa Bello'), link('2', 'Tobi Mark', 'Tobi Mark'), link('3', 'Ada Bello', 'Zainab Bello')]);
    expect(out.map((f) => [f.name, f.childsName, f.children.length])).toEqual([['Tobi Mark', true, 1], ['Ada Bello', false, 2]]);
  });
});
