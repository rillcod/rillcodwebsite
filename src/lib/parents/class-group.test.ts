import { describe, expect, it } from 'vitest';
import { groupName, groupState } from './class-group';

const p = (phone: string, over = {}) => ({ phone, name: phone, number: 'fine' as const, onWhatsApp: true, quiet: false, ...over });

describe('the WhatsApp group of a class', () => {
  it('starts with making the group', () => {
    expect(groupState([p('1'), p('2')], [], false)).toMatchObject({ step: 'make', inNow: 0, of: 2 });
    expect(groupState([p('1', { onWhatsApp: false })], [], false).step).toBe('nobody');
  });
  it('then asks for the link, and is done', () => {
    expect(groupState([p('1')], ['1'], false).step).toBe('link');
    expect(groupState([p('1')], ['1'], true).step).toBe('done');
  });
  it('notices who joined and who left the class', () => {
    const now = groupState([p('1'), p('3')], ['1', '2'], true);
    expect(now.step).toBe('add');
    expect(now.toAdd.map((c) => c.phone)).toEqual(['3']);
    expect(now.toRemove).toEqual(['2']);
    expect(groupState([p('1')], ['1', '2'], true).step).toBe('remove');
  });
  it('never asks to add somebody who is not on WhatsApp or asked us not to write', () => {
    expect(groupState([p('1'), p('2', { onWhatsApp: false }), p('3', { quiet: true })], ['1'], true).step).toBe('done');
  });
  it('names the group so parents know it', () => {
    expect(groupName('Regila · Young Innovators · Basic 4-6')).toBe('Regila Basic 4-6 Rillcod Parents');
    expect(groupName('Summer School 2026')).toBe('Summer School 2026 Rillcod Parents');
  });
});
