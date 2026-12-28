import { describe, expect, it } from 'vitest';
import { groupPeople, groupSendings, kindOf, mayKeepWords, needsALook, outcomeOf, reasonFor, type DeliveryRow } from './plain-delivery';

const row = (over: Partial<DeliveryRow>): DeliveryRow => ({ id: 'x', channel: 'email', recipient: 'a@b.com', subject: 'Result', status: 'failed', error: null, internal: false, created_at: '2026-12-01T10:00:00Z', ...over });

describe('what happened to a message', () => {
  it('says when nobody answered', () => {
    const now = Date.parse('2026-12-03T10:00:00Z');
    expect(outcomeOf({ status: 'sent', created_at: '2026-12-01T10:00:00Z' }, now)).toBe('unsure');
    expect(outcomeOf({ status: 'sent', created_at: '2026-12-03T09:00:00Z' }, now)).toBe('waiting');
  });
  it('gives a reason and what would help', () => {
    expect(reasonFor(row({ error: '550 5.1.1 The email account does not exist' }))).toEqual({ why: 'There is no such email address.', fix: 'address' });
    expect(reasonFor(row({ error: 'Mailbox full' })).fix).toBe('again');
    expect(reasonFor(row({ error: 'Provider reported failure' })).fix).toBe('address');
    expect(reasonFor(row({ status: 'suppressed', error: 'Held: this person already got the same message today.' }))).toEqual({ why: 'Held: this person already got the same message today.', fix: null });
    expect(reasonFor(row({ status: 'suppressed', channel: 'whatsapp', error: 'Meta review mode allows API messages only to the configured reviewer/test phone numbers.' })).fix).toBeNull();
  });
  it('shows each address once and leaves out what is settled', () => {
    const list = needsALook([
      row({ id: '1' }), row({ id: '2', created_at: '2026-12-02T10:00:00Z' }),
      row({ id: '3', recipient: 'c@d.com' }), row({ id: '4', recipient: 'C@d.com', status: 'delivered', created_at: '2026-12-05T10:00:00Z' }),
      row({ id: '5', recipient: 'e@f.com', settled_at: '2026-12-02' }), row({ id: '6', recipient: 'g@h.com', status: 'suppressed' }),
    ]);
    expect(list.map((r) => [r.id, r.earlier])).toEqual([['2', 1]]);
    // A learner's login name was never a mailbox; a parent's still needs their own address.
    expect(needsALook([row({ internal: true, role: 'student' }), row({ id: 'p', recipient: 'p@rillcod.com', internal: true, role: 'parent' })]).map((r) => r.id)).toEqual(['p']);
  });
  it('never keeps a password, a code or a private link', () => {
    expect(mayKeepWords({ html: '<p>The result is ready</p>' })).toBe(true);
    expect(mayKeepWords({ html: '<p>Your password is x</p>' })).toBe(false);
    expect(mayKeepWords({ html: '<a href="https://x.com/a?token=1">Open</a>' })).toBe(false);
    expect(mayKeepWords({ html: '<p>Invoice</p>', attachments: [{}] })).toBe(false);
  });
});

describe('messages put together the way a person would tell them', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const row = (over: object) => ({ id: Math.random().toString(), channel: 'email', recipient: 'a@mail.com', subject: 'Hello', status: 'delivered', error: null, internal: false, created_at: '2026-12-27T09:00:00Z', kind: null, name: 'Mrs Ade', ...over });

  it('never calls a message sent while it is still in our own queue', () => {
    expect(outcomeOf({ status: 'queued', created_at: '2026-12-13T09:00:00Z' }, now)).toBe('held');
    expect(outcomeOf({ status: 'queued', created_at: '2026-12-28T11:30:00Z' }, now)).toBe('waiting');
    expect(reasonFor(row({ status: 'queued', channel: 'whatsapp' })).why).toContain('has not gone out');
  });
  it('shows one letter to many people as one line, and different days apart', () => {
    const rows = [row({ kind: 'progress_report_published', subject: 'Ada result' }), row({ kind: 'progress_report_published', subject: 'Obi result', name: 'Mr Obi' }), row({ kind: 'progress_report_published', created_at: '2026-12-20T09:00:00Z' }), row({ subject: 'One' }), row({ subject: 'Two' })];
    const groups = groupSendings(rows);
    expect(groups.map((g) => [g.kind, g.title, g.rows.length])).toEqual([['Result is ready', '', 2], ['Result is ready', 'Hello', 1], ['Other message', 'One', 1], ['Other message', 'Two', 1]]);
  });
  it('says who was never reached', () => {
    const people = groupPeople([row({ status: 'failed' }), row({}), row({ name: 'Mr Obi', status: 'failed' }), row({ name: 'Mrs Eze', status: 'sent' }), row({ name: 'Mrs Eze', status: 'failed' })]);
    expect(Object.fromEntries(people.map((p) => [p.name, p.never]))).toEqual({ 'Mrs Ade': false, 'Mr Obi': true, 'Mrs Eze': false });
  });
  it('names what a message was about', () => {
    expect([kindOf({ subject: 'Your Rillcod verification code' }), kindOf({ subject: 'Your Rillcod Portal Login — Ada' }), kindOf({ kind: 'monthly_summary' }), kindOf({ subject: 'Reminder: Summer School balance' }), kindOf({ subject: 'Hello' })])
      .toEqual(['Sign-in code', 'Login details', 'Monthly news of a child', 'Fees and receipts', 'Other message']);
  });
});
