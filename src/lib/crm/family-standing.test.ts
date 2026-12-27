import { describe, expect, it } from 'vitest';
import { fillFor, READY_MESSAGES } from './family-message';
import { hasLeft, isPastFamily } from './family-standing';

const now = new Date('2026-12-27');
const row = (status: string, at: string) => ({ status, at });
const kid = (left: boolean | null) => ({ name: 'Ada Obi', school: 'Regila School', className: 'Basic 4', left });

describe('past families', () => {
  it('a child in any class now is with us, even when another class ended', () => {
    expect(hasLeft({ is_active: true }, [row('withdrawn', '2026-12-20'), row('active', '2026-09-20')], now)).toBe(false);
  });
  it('taken off the register, or the account stopped, is left', () => {
    expect(hasLeft({ is_active: true }, [row('completed', '2026-04-01'), row('withdrawn', '2026-12-01')], now)).toBe(true);
    expect(hasLeft({ is_active: false }, [row('active', '2026-09-20')], now)).toBe(true);
  });
  it('the break between terms is not leaving, a long gap is', () => {
    expect(hasLeft({ is_active: true }, [row('completed', '2026-12-10')], now)).toBe(false);
    expect(hasLeft({ is_active: true }, [row('completed', '2026-07-10')], now)).toBe(true);
  });
  it('a child who never started is an enquiry, not a past learner', () => {
    expect(hasLeft({ is_active: false }, [], now)).toBeNull();
    expect(isPastFamily([kid(null)])).toBe(false);
    expect(isPastFamily([])).toBe(false);
  });
  it('one child still here keeps the family', () => {
    expect(isPastFamily([kid(true), kid(false)])).toBe(false);
    expect(isPastFamily([kid(true), kid(true)])).toBe(true);
  });
});

describe('messages name the child', () => {
  it('fills from what we know', () => {
    expect(fillFor('Hello {parent}, {child} at {school}, {class}', { full_name: 'Grace Obi', family: [kid(true)] })).toBe('Hello Grace, Ada at Regila School, Basic 4');
    expect(fillFor('{parent}: {child}', { full_name: 'Mrs Grace Obi', family: [kid(true), { ...kid(true), name: 'Ikenna Obi' }] })).toBe('Mrs Grace Obi: Ada and Ikenna');
  });
  it('never leaves a bracket behind when we know little', () => {
    for (const message of READY_MESSAGES) expect(fillFor(`${message.subject} ${message.body}`, { full_name: '+2348030000000' })).not.toMatch(/[{}]/);
    expect(fillFor('Hello {parent}', { full_name: 'Parent' })).toBe('Hello Parent');
  });
  it('messages to families who left say how to stop them', () => {
    for (const message of READY_MESSAGES.filter((row) => row.past)) expect(message.body).toContain('reply STOP');
  });
});
