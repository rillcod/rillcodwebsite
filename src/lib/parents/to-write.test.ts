import { describe, expect, it } from 'vitest';
import { orderToWrite, toWriteFor, type ChildFee, type Family, type FamilyMember } from './to-write';

const now = new Date('2026-12-29T10:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const child = (over: Partial<FamilyMember> = {}): FamilyMember => ({ id: 'l1', name: 'Ada Obi', school: 'Regila School', className: 'Basic 4', paid: null, fee: null, result: 'none', out: null, help: [], ...over });
const family = (over: Partial<Family> = {}): Family => ({ phone: '2348031110000', parent: 'Mrs Obi', children: [child()], wrote: null, answered: null, chatId: null, inGroup: false, onWhatsApp: true, quiet: false, numberFine: true, ...over });
const fee = (over: Partial<ChildFee> = {}): ChildFee => ({ name: 'Ada Obi', grade: 'Basic 4', fee: 15000, payments: [], state: 'none', schoolId: 's', school: 'Regila School', term: 'First Term 2026/2027', termKey: '2026-1', last: null, ...over });
const said = (days: number, words = 'Hello') => ({ on: ago(days), words, by: null });

describe('who to write to', () => {
  it('needs a reason', () => expect(toWriteFor(family(), now)).toBeNull());
  it('puts a parent waiting for an answer first, even one who wants no messages', () => {
    expect(toWriteFor(family({ quiet: true, answered: said(3, 'When do lessons begin?'), wrote: said(4) }), now)).toMatchObject({ key: 'answer', message: null, why: expect.stringContaining('3 days ago') });
    expect(toWriteFor(family({ answered: said(3), wrote: said(2) }), now)).toBeNull();
    expect(toWriteFor(family({ answered: said(90) }), now)).toBeNull();
  });
  it('never writes twice in a week, to a quiet parent, or to a wrong number', () => {
    const children = [child({ help: ['Missed 3 of the last 5 lessons'] })];
    expect(toWriteFor(family({ children }), now)?.key).toBe('help');
    for (const stop of [{ wrote: said(6) }, { quiet: true }, { onWhatsApp: false }, { numberFine: false }]) expect(toWriteFor(family({ children, ...stop }), now)).toBeNull();
  });
  it('tells a family about a result once, while it is news', () => {
    const children = [child({ out: { on: ago(10), term: 'First Term' } })];
    expect(toWriteFor(family({ children }), now)).toMatchObject({ key: 'result', why: 'Ada Obi: First Term result came out 10 days ago.', message: expect.stringContaining('Hello Mrs Obi') });
    expect(toWriteFor(family({ children, wrote: said(8, 'See https://www.rillcod.com/result-check') }), now)).toBeNull();
    expect(toWriteFor(family({ children: [child({ out: { on: ago(30), term: null } })] }), now)).toBeNull();
  });
  it('makes one message about the fee for brothers and sisters, and never says they owe', () => {
    const two = toWriteFor(family({ children: [child({ fee: fee() }), child({ id: 'l2', fee: fee({ name: 'Obi Obi' }) })] }), now)!;
    expect(two.key).toBe('fee');
    expect(two.message).toContain('Ada Obi and Obi Obi');
    expect(two.message).toContain('₦30,000');
    expect(two.message).not.toMatch(/owe|\{/);
    expect(toWriteFor(family({ children: [child({ fee: fee({ last: ago(3) }) })] }), now)).toBeNull();
  });
  it('orders by who is waiting', () => {
    const row = (key: 'answer' | 'fee' | 'help') => ({ next: { key, why: '', message: null }, family: family() });
    expect(orderToWrite([row('fee'), row('help'), row('answer')]).map((r) => r.next.key)).toEqual(['answer', 'help', 'fee']);
  });
});
