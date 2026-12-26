import { describe, expect, it } from 'vitest';
import { familyOptions } from './sibling-links';
import { confirmParentHref, parentState, splitByParent } from './class-parents';
import { childSlotOnForm } from '@/lib/parent-claim/confirm-number';

const linked = [
  { childName: 'Hillary Elaiho', parentId: 'p1', parentName: 'Precious Elaiho ' },
  { childName: 'Iyoha Osariemen Janice', parentId: 'p2', parentName: 'Iyoha Jeremy' },
  { childName: 'King David Eseigbe', parentId: 'p3', parentName: 'Mrs. Ngozi Eseigbe' },
];

describe('one home for a family', () => {
  it('asks about a brother or sister with the same family name', () => {
    const found = familyOptions([{ id: 'g', full_name: 'Gabriella Elaiho' }], linked);
    expect(found.get('g')).toEqual([{ parentId: 'p1', parentName: 'Precious Elaiho', siblingName: 'Hillary Elaiho' }]);
  });

  it('does not take a shared first name for a family', () => {
    expect(familyOptions([{ id: 'a', full_name: 'Amelia David' }], linked).size).toBe(0);
  });

  it('knows which child on a form this is, and never by surname alone', () => {
    const form = { children: [{ name: 'Hillary Elaiho' }, { name: 'Gabriela Elaiho' }] };
    expect(childSlotOnForm(form, 'Gabriella Elaiho')).toBe(1);
    expect(childSlotOnForm({ child_name: 'Hillary Elaiho' }, 'Gabriella Elaiho')).toBe(-1);
    expect(childSlotOnForm({}, 'Gabriella Elaiho')).toBe(-1);
  });

  it('a number typed in class waits until the parent confirms it', () => {
    const row = { id: '8ca77583-3b77-49ab-bab2-7a47564d3ac6', full_name: 'Ada Obi', parent_phone: '08031234567' };
    expect(parentState(row)).toBe('waiting');
    expect(parentState({ ...row, parent_verified: true })).toBe('confirmed');
    expect(parentState({ ...row, parent_phone: '0803' })).toBe('missing');
    expect(splitByParent([row]).waiting).toHaveLength(1);
    const href = confirmParentHref(row, 'JSS 1', 'https://x.test')!;
    expect(href).toContain('wa.me/2348031234567');
    expect(decodeURIComponent(href)).toContain('https://x.test/result-check/');
    expect(confirmParentHref({ ...row, parent_phone: null }, 'JSS 1', 'https://x.test')).toBeNull();
  });
});
