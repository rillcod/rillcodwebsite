import { describe, expect, it } from 'vitest';
import { schemeWeeks, type TermScheme } from '@/lib/academic/term-scheme';
import type { Idea } from '@/lib/practice/code-questions';
import { mixed } from './activities';
import { findGreyscaleViolations } from './greyscale';
import { codeLines, GUIDED, lineMeaning } from './guided';
import { lessonActivity, lessonBlocks, lessonEnd, lessonGuide, planWeekGuide } from './lesson-guide';
import { PUT_RIGHT } from './put-right';
import { practiceWords } from './practice-sheet';
import { buildTermBookHTML } from './term-book';

const plan_data = { weeks: [
  { week: 1, topic: 'Loops: Repeat Work', subtopics: ['Use range'], lesson_plan: { classwork: { instructions: 'Count your savings.' } } },
  { week: 2, topic: 'Loops: Make a Countdown', subtopics: ['Use while'] },
  { week: 3, topic: 'First Assessment: Loops', type: 'assessment' },
  { week: 4, topic: 'Functions: One Job, One Name', subtopics: ['Use def'] },
  { week: 5, topic: 'End-of-Term Project: Savings App', type: 'project' },
] };
const weeks = schemeWeeks(plan_data, null);
const place = { className: 'JSS 1-3', courseTitle: 'Python for Beginners', weeks };
const scheme: TermScheme = { id: 'p', classId: 'c', schoolName: 'S', termLabel: 'T', currentWeek: null, state: 'not_started', carriedIn: [], ...place };

describe('one guide for a lesson, everywhere', () => {
  it('gives the page, the message home, the teacher and the online lesson the same work', () => {
    const work = lessonActivity(weeks[0], place);
    expect(work.title).toBe('Save money every day');
    expect(lessonGuide(weeks[0], place)).toMatchObject({ title: work.title, project: 'End-of-Term Project: Savings App' });
    expect(buildTermBookHTML(scheme)).toContain('Level 2: Save money every day');
    expect(practiceWords(weeks[0], null, place)).toContain('for day in range(1, 4):');
    const online = planWeekGuide({ plan_data, classes: { name: place.className }, courses: { title: place.courseTitle } }, 1)!;
    expect(online.text).toContain('for day in range(1, 4):');
    expect(online.blocks[0]).toMatchObject({ type: 'activity', title: work.title, language: 'python', is_coding: true });
    // Learners read the online lesson, so it never gives the answers away.
    expect(JSON.stringify(online.blocks)).not.toContain('total = total + 200');
    expect(planWeekGuide({ plan_data }, 3)).toBeNull();
  });
  it('goes further in the second week of one idea', () => {
    expect(lessonActivity(weeks[1], place).title).toBe('Put the countdown in order');
    expect(lessonBlocks(weeks[1], place)[0].initialCode).not.toBe(GUIDED.loops!.next!.lines.join('\n'));
  });
  it('has something real to put right for every page that is not code', () => {
    const topics = ['Writing the Script', 'Storyboards: Drawing Every Scene', 'Recording Voices', 'Editing', 'Making Two Adverts', 'Which Advert Worked Better?', 'AI Video Clips', 'Reviewing the Whole Film', 'Our Website', 'Choosing Our Story'];
    for (const topic of topics) expect(PUT_RIGHT[lessonActivity({ topic, points: [] }, { className: 'JSS 1', courseTitle: 'AI Film Studio' }).title], topic).toBeDefined();
    for (const topic of ['Asking AI for Help', 'Drawing Charts from Data']) expect(PUT_RIGHT[lessonActivity({ topic, points: [] }, { className: 'JSS 1', courseTitle: 'Python for Beginners' }).title], topic).toBeDefined();
  });
  it('fills one hour', () => {
    for (const week of weeks.filter((item) => item.kind === 'lesson')) expect(lessonGuide(week, place).steps.reduce((sum, step) => sum + step.minutes, 0)).toBe(60);
  });
  it('explains every line and mixes every order', () => {
    for (const [idea, guide] of Object.entries(GUIDED) as Array<[Idea, NonNullable<(typeof GUIDED)[Idea]>]>) {
      for (const line of codeLines(guide.code)) expect(lineMeaning(line), `${idea}: ${line}`).not.toBe('');
      const lines = guide.next?.lines ?? [];
      const order = mixed(lines);
      expect([...order].sort((a, b) => a - b)).toEqual(lines.map((_, i) => i));
      if (lines.length) expect(order).not.toEqual(lines.map((_, i) => i));
    }
  });
  it('tests what was taught and marks the answers only for the teacher', () => {
    const learner = buildTermBookHTML(scheme), teacher = buildTermBookHTML(scheme, { teacher: true });
    expect(learner).toContain('circle the right answer');
    expect(learner).not.toContain('class="ps-right"');
    expect(learner).not.toContain('range(1, 8) and 7 * 200');
    expect(teacher.match(/class="ps-right"/g)!.length).toBeGreaterThanOrEqual(9);
    expect(teacher).toContain('range(1, 8) and 7 * 200');
    expect(findGreyscaleViolations(teacher)).toEqual([]);
  });

  it('ends with what the lesson is named after, when the class task makes it', () => {
    const activity = lessonActivity({ topic: 'Files: Make a Savings Book That Remembers', points: [] }, { className: 'JSS 2', courseTitle: 'Python for Beginners' });
    const task = 'Level 1: Finish it. Level 2: Make a menu.';
    expect(lessonEnd({ topic: 'Files: Make a Savings Book That Remembers', task }, activity)).toBe('A savings book that remembers.');
    expect(lessonEnd({ topic: 'Bring It Together: Build My Own Catching Game', task }, activity)).toBe('Your own catching game.');
    expect(lessonEnd({ topic: 'Files: Make a Savings Book That Remembers' }, activity)).toBe(activity.end);
  });
});
