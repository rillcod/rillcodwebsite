import { describe, expect, it } from 'vitest';
import type { SchemeWeek } from '@/lib/academic/term-scheme';
import { findGreyscaleViolations } from './greyscale';
import { lessonActivity } from './lesson-guide';
import { buildPracticeSheetHTML, practiceWords } from './practice-sheet';

const week = (topic: string, points: string[] = []) => ({ week: 3, topic, points, goals: [], kind: 'lesson', starts: '', taught: true, task: 'TEACHER ONLY' }) as unknown as SchemeWeek;
const scheme = { courseTitle: 'Creative Coding', termLabel: 'Second Term', className: 'Basic 4-6' };

describe('the practice sheet for home', () => {
  it('gives each kind of topic its own puzzle', () => {
    expect([
      'Variables: Keeping Score', 'Loops and Patterns', 'If and Else', 'Train a Picture Sorter', 'Build a Web Page', 'Charts from Class Data', 'micro:bit Lights', 'Animated Stories',
    ].map((topic) => lessonActivity(week(topic), { className: 'Basic 4' }).kind)).toEqual(['score', 'pattern', 'score', 'sort', 'screen', 'chart', 'lights', 'story']);
    expect(lessonActivity(week('Project Week', ['Use a loop'])).kind).toBe('pattern');
    expect(lessonActivity(week('AI Video Generation'), { className: 'JSS 2' }).title).toBe('Be the film director');
  });
  it('is one page in one ink, safe, and keeps the teacher’s task out', () => {
    for (const topic of ['Variables <b>', 'Loops', 'If', 'AI', 'Web', 'Data', 'Robots', 'Stories']) {
      const html = buildPracticeSheetHTML(scheme, week(topic, ['Set the score to 0']));
      expect(html.match(/<section class="page /g)).toHaveLength(1);
      expect(html).not.toContain('TEACHER ONLY');
      expect(html).not.toContain('Variables <b>');
      expect(findGreyscaleViolations(html)).toEqual([]);
    }
  });
  it('is complete in words, for a home with no printer', () => {
    const words = practiceWords(week('Variables: Keeping Score', ['Set the score to 0']));
    expect(words).toContain('Copy this:\nwhen flag clicked\nset score to 0');
    expect(words).toContain('no printer');
    expect(words).not.toContain('TEACHER ONLY');
    expect(practiceWords(week('Loops'), 'https://x.test/practice/a')).toMatch(/1\. Tap this link[\s\S]*https:\/\/x\.test\/practice\/a\n2\. Type your child/);
  });
  it('speaks to teenagers differently', () => {
    expect(buildPracticeSheetHTML(scheme, week('Loops'))).toContain('Hello! Get a pencil');
    expect(buildPracticeSheetHTML({ ...scheme, className: 'JSS 1-3' }, week('Loops'))).not.toContain('Hello! Get a pencil');
  });
});
