import { describe, expect, it } from 'vitest';
import { groupLinkFrom, groupsForChild, type JoinableGroup } from './group-link';

const group = (over: Partial<JoinableGroup>): JoinableGroup => ({ name: 'G', link: 'https://chat.whatsapp.com/AbC', group_type: 'class', class_id: null, class_name: null, school_name: 'Regila', ...over });

describe('WhatsApp group links', () => {
  it('takes the link out of what WhatsApp copies', () => {
    expect(groupLinkFrom('Follow this link to join my WhatsApp group: https://chat.whatsapp.com/AbC123?mode=ac_t')).toBe('https://chat.whatsapp.com/AbC123?mode=ac_t');
    expect(groupLinkFrom('https://chat.whatsapp.com/invite/')).toBeNull();
    expect(groupLinkFrom('https://example.com/x')).toBeNull();
    expect(groupLinkFrom('javascript:alert(1)')).toBeNull();
  });
  const child = { classIds: ['c1', 'c2'], schoolName: 'Regila', className: 'Basic 1' };
  it('offers the group of every class the child is in', () => {
    expect(groupsForChild([group({ class_id: 'c1', name: 'One' }), group({ class_id: 'c2', name: 'Two' }), group({ class_id: 'c3' })], child).map((g) => g.name)).toEqual(['One', 'Two']);
  });
  it('never mixes up Basic 1 and Basic 10, or two schools', () => {
    expect(groupsForChild([group({ class_name: 'Basic 10' }), group({ class_name: 'Basic 1', school_name: 'Other' })], child)).toEqual([]);
    expect(groupsForChild([group({ class_name: 'basic 1' })], child)).toHaveLength(1);
  });
  it('uses the group for all parents of the school, never a staff or learner group', () => {
    expect(groupsForChild([group({ group_type: 'teachers' }), group({ group_type: 'staff' }), group({ group_type: 'students', class_id: 'c1' }), group({ group_type: 'parents', name: 'All parents' })], child).map((g) => g.name)).toEqual(['All parents']);
  });
});
