import { describe, expect, it } from 'vitest';
import { mayKeepWords, needsALook, outcomeOf, reasonFor, type DeliveryRow } from './plain-delivery';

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
  });
  it('never keeps a password, a code or a private link', () => {
    expect(mayKeepWords({ html: '<p>The result is ready</p>' })).toBe(true);
    expect(mayKeepWords({ html: '<p>Your password is x</p>' })).toBe(false);
    expect(mayKeepWords({ html: '<a href="https://x.com/a?token=1">Open</a>' })).toBe(false);
    expect(mayKeepWords({ html: '<p>Invoice</p>', attachments: [{}] })).toBe(false);
  });
});
