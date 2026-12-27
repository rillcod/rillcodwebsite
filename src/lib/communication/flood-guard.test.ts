import { describe, expect, it, vi } from 'vitest';
import { alwaysSends, checkFlood, heldReason } from './flood-guard';
import { sendStoredEmails } from './stored-emails';
import { parseOfficeAutomationControls } from './automation-controls';

const base = { paused: false, limit: 3, subject: 'Week 3 completed — Python', sentToday: [] as string[] };

describe('flood guard', () => {
  it('stops everything ordinary when switched off, but never a code, receipt or result', () => {
    expect(heldReason({ ...base, paused: true })).toBe('all_paused');
    expect(heldReason({ ...base, channelOff: true })).toBe('channel_off');
    expect(heldReason({ ...base, channelOff: true, subject: 'Payment Receipt 4' })).toBeNull();
    for (const subject of [
      'Your Rillcod verification code', 'Payment Receipt — Rillcod Technologies', 'Your student access card',
      'Progress Report Published — Rillcod Technologies', 'We received your inquiry — Rillcod Technologies',
      'Registration Confirmed — Rillcod Technologies', 'Your Rillcod Technologies Login Credentials',
      'Your Rillcod Portal Login — Ada', 'Your certificate for Python is ready', 'Received - CASE-1 - Hello',
    ]) expect(heldReason({ ...base, paused: true, subject }), subject).toBeNull();
  });

  it('does not let a reminder or an advert through as if it were a receipt', () => {
    for (const subject of ['Outstanding Balance Reminder: Python', 'Reminder: invoice 12 is overdue', 'Learn to code and earn a certificate', 'How Ada is doing at Rillcod — December', 'A free session for your learners', 'New Discussion: Lists', '12 students need attention — Rillcod'])
      expect(alwaysSends(subject), subject).toBe(false);
  });

  it('never sends the same thing twice in a day and keeps to the daily limit', () => {
    expect(heldReason({ ...base, sentToday: ['week 3 completed — python '] })).toBe('same_message');
    expect(heldReason({ ...base, sentToday: ['a', 'b', 'c'] })).toBe('daily_limit');
    expect(heldReason({ ...base, sentToday: ['a', 'b', 'Payment Receipt 1'] })).toBeNull();
  });

  it('leaves a message a person wrote alone', async () => {
    const db = { from: vi.fn() } as any;
    expect(await checkFlood(db, { channel: 'email', recipient: 'a@b.com', subject: 'Hello', automated: false })).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
  });

  it('accepts only sensible limits', () => {
    expect(parseOfficeAutomationControls({}).messages_per_person_per_day).toBe(3);
    expect(parseOfficeAutomationControls({ messages_per_person_per_day: 5 }).messages_per_person_per_day).toBe(5);
    expect(() => parseOfficeAutomationControls({ messages_per_person_per_day: 500 })).toThrow('must be one of');
  });
});

describe('stored emails', () => {
  it('sends only fresh ones, once, and closes each', async () => {
    const updates: any[] = [];
    let since = '';
    const chain = (result: any): any => new Proxy({}, {
      get: (_, key) => {
        if (key === 'then') return (done: any) => Promise.resolve(result).then(done);
        if (key === 'gte') return (_col: string, value: string) => { since = value; return chain(result); };
        if (key === 'update') return (row: any) => { updates.push(row); return chain({ data: { id: 'x' }, error: null }); };
        return () => chain(result);
      },
    });
    const db = { from: () => chain({ data: [{ id: 'x', user_id: 'u', payload: { subject: 'Hi' } }], error: null }) } as any;
    const send = vi.fn().mockResolvedValue(true);
    expect(await sendStoredEmails(db, send)).toEqual({ sent: 1, failed: 0 });
    expect(send).toHaveBeenCalledOnce();
    expect(Date.now() - new Date(since).getTime()).toBeLessThan(25 * 3600000);
    expect(updates.map((u) => u.status)).toEqual(['retrying', 'resolved']);
  });
});
