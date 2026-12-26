import { describe, expect, it } from 'vitest';
import { mayRemindAgain, reminderGapMs } from './reminder-pace';

const H = 3600000;

describe('reminder pace', () => {
  it('slows down instead of repeating every hour for ever', () => {
    let at = 0;
    let sent = 0;
    while (at < 30 * 24 * H) { sent += 1; at += reminderGapMs(at); }
    expect(sent).toBeLessThan(18);
  });

  it('chases a conversation again only after its wait', () => {
    const due = '2026-12-01T08:00:00Z';
    expect(mayRemindAgain(due, null, new Date('2026-12-01T09:00:00Z'))).toBe(true);
    expect(mayRemindAgain(due, '2026-12-01T09:00:00Z', new Date('2026-12-01T10:30:00Z'))).toBe(false);
    expect(mayRemindAgain(due, '2026-12-01T09:00:00Z', new Date('2026-12-01T13:00:00Z'))).toBe(true);
    expect(mayRemindAgain(due, '2026-12-20T09:00:00Z', new Date('2026-12-22T09:00:00Z'))).toBe(false);
  });
});
