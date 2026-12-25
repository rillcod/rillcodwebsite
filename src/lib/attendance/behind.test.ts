import { describe, expect, it } from 'vitest';
import { behindMessage, lessonsBehind } from './behind';

const mark = (session_id: string, user_id: string, status = 'present', needs_help = false) => ({ session_id, user_id, status, needs_help });

describe('who is falling behind', () => {
  const lessons = ['s3', 's2', 's1'];
  it('counts lessons in a row, missed or not finished, up to the newest', () => {
    const behind = lessonsBehind([
      mark('s1', 'ada', 'absent'), mark('s2', 'ada', 'present', true), mark('s3', 'ada', 'absent'),
      mark('s1', 'tobi', 'absent'), mark('s2', 'tobi', 'absent'), mark('s3', 'tobi'),
      mark('s3', 'efe', 'late', true), mark('s2', 'efe'),
    ], lessons);
    expect(Object.fromEntries(behind)).toEqual({ ada: 3, efe: 1 });
  });
  it('does not treat a lesson with no register as missed', () => {
    expect(lessonsBehind([mark('s3', 'ada', 'absent'), mark('s1', 'ada')], lessons).get('ada')).toBe(1);
    expect(lessonsBehind([mark('other', 'ada', 'absent')], lessons).size).toBe(0);
  });
});

describe('the message to the school', () => {
  it('carries the practice and offers an online lesson, only if they ask', () => {
    const words = behindMessage({ names: ['Ada Obi', 'Tobi Ade'], className: 'Basic 4', practice: 'Practice at home: Keeping score' });
    expect(words).toContain('Ada Obi and Tobi Ade have missed');
    expect(words).toContain('Practice at home: Keeping score');
    expect(words).toMatch(/online catch-up lesson, reply/);
  });
  it('still reads well for one learner with no topic recorded', () => {
    const words = behindMessage({ names: ['Ada Obi'], className: 'Basic 4' });
    expect(words).toContain('Ada Obi has missed');
    expect(words).not.toContain('Practice');
  });
});
