import { describe, expect, it } from 'vitest';
import { addCommentSentence, compactStrengthText, limitStudentNameMentions, REPORT_COMMENT_LIMIT, tidyTypedComment } from './builder-suggestions';
import { attendanceRecordText, buildConsolidatedHabits, cardComment, stripBracketedScores } from './clarity';
import { generatePredictiveComments, getGrowthBankSuggestions, getStrengthBankSuggestions } from './comment-warehouse';
import { buildGrowthRecommendations } from './growth-recommendations';
import { habitWordsFromScores } from './learning-habits';
import { buildSmartStudentRemarks, remarkBand } from './smart-remarks';
import { cardFormatKey, cardFormatLock, isCardFormatKey } from './card-format';
import { formatHostTotalWithPercent } from '@/lib/academic/host-marks';

describe('a teacher’s own words', () => {
  it('are kept in full, however long', () => {
    const typed = 'One. Two. Three. Four. ' + 'She helped a classmate fix a sprite. '.repeat(10);
    expect(tidyTypedComment(typed)).toBe(typed.trim());
  });

  it('gain a ready sentence without losing any or repeating one', () => {
    const three = addCommentSentence(addCommentSentence('Works hard', 'Asks questions.'), 'Helps others.');
    expect(three).toBe('Works hard. Asks questions. Helps others.');
    expect(addCommentSentence(three, 'Asks questions.')).toBe(three);
  });
});

describe('words the app writes', () => {
  it('never carry a score in brackets', () => {
    expect(stripBracketedScores('Showed strong recall (72%) across the term (12/20).')).toBe('Showed strong recall across the term.');
    expect(stripBracketedScores('Built a quiz (with sound).')).toBe('Built a quiz (with sound).');
    expect(compactStrengthText('Did well (88%) in tests.')).toBe('Did well in tests.');
  });

  it('are never cut in the middle of a sentence', () => {
    const text = compactStrengthText(`${'a'.repeat(150)}. ${'b'.repeat(150)}. ${'c'.repeat(150)}.`);
    expect(text.length).toBeLessThanOrEqual(REPORT_COMMENT_LIMIT);
    expect(text.endsWith('b.')).toBe(true);
  });

  it('keep small letters inside a sentence when the name repeats', () => {
    expect(limitStudentNameMentions('Ada Obi did well, and Ada Obi should continue.', 'Ada Obi')).toBe('Ada Obi did well, and the student should continue.');
  });

  it('hold no numbers, brackets, unfilled gaps or stiff phrases for any result', () => {
    for (const gender of ['male', 'female', null]) for (let score = 5; score <= 100; score += 5) for (const studentName of ['Ada Obi', 'Tunde Bello', 'Musa Ali', 'Ngozi Eze']) {
      const input = { studentName, gender, courseName: 'Creative Coding with Scratch', topic: 'Loops', overallScore: score, theoryScore: score, practicalScore: Math.min(100, score + 12) };
      const quick = buildSmartStudentRemarks({ studentName, gender, courseName: 'Robotics', currentModule: 'Sensors', overallScore: score, tests: score, exam: Math.max(0, score - 14), homework: 100 - score, variant: score % 4 });
      const made = generatePredictiveComments(input);
      for (const text of [quick.keyStrengths, quick.areasForGrowth, made.key_strengths, made.areas_for_growth, ...getStrengthBankSuggestions(input), ...getGrowthBankSuggestions(input)]) {
        expect(text).not.toMatch(/[%(){}\d]|undefined|exemplary|commendable|mastery|proficien|self\b.*self\b/i);
        expect(text.length).toBeLessThanOrEqual(REPORT_COMMENT_LIMIT);
        expect(text).toMatch(/[.!]$/);
      }
    }
  });
});

describe('habits and attendance', () => {
  it('says nothing about work that was never recorded', () => {
    expect(habitWordsFromScores({ classwork: 90 })).toEqual({ participation_grade: 'Active Learner' });
    expect(habitWordsFromScores({})).toEqual({});
    expect(buildGrowthRecommendations({ theory: 80, practical: 60 }).map((r) => r.category)).toEqual(['practical', 'concepts']);
  });

  it('shows real lessons attended, and only a believable record', () => {
    expect(attendanceRecordText({ attendance_attended: 16, attendance_counted: 18 })).toBe('16 of 18 lessons');
    expect(attendanceRecordText({ attendance_attended: 20, attendance_counted: 18 })).toBeNull();
    expect(attendanceRecordText({})).toBeNull();
    expect(buildConsolidatedHabits({ attendancePercent: 89, attendanceRecord: '16 of 18 lessons' })[0]).toMatchObject({ value: '89%', badge: '16 of 18 lessons' });
  });
});

describe('the card format an admin locks', () => {
  const gold = JSON.stringify({ template: 'modern', style: 'executive' });
  const plain = JSON.stringify({ template: 'printable', style: 'industrial' });
  const rows = [
    { key: cardFormatKey('2026/2027')!, value: gold },
    { key: cardFormatKey('2026/2027', 'First Term')!, value: plain },
  ];
  const lockFor = (report_term: string, report_period: string, from = rows) => cardFormatLock(from, { report_term, report_period });

  it('covers the session, with a term’s own choice first, and no other session', () => {
    expect(lockFor('First Term', '2026/2027')).toMatchObject({ template: 'printable', scope: 'term' });
    expect(lockFor('Second Term', '2026/2027')).toMatchObject({ template: 'modern', style: 'executive', scope: 'session' });
    expect(lockFor('First Term', '2025/2026')).toBeNull();
  });

  it('is off once unlocked or unreadable, and only accepts its own keys', () => {
    expect(lockFor('First Term', '2026/2027', [{ key: rows[1].key, value: '' }])).toBeNull();
    expect(lockFor('First Term', '2026/2027', [{ key: rows[1].key, value: '{"template":"toString","style":"x"}' }])).toBeNull();
    expect(rows.every((row) => isCardFormatKey(row.key))).toBe(true);
    expect(isCardFormatKey('openrouter_api_key')).toBe(false);
  });
});

describe('what the card prints', () => {
  it('does not invent praise for an empty comment', () => {
    expect(cardComment(null)).toBe('No comment written yet.');
  });

  it('gives the paper total in percent, once', () => {
    expect(formatHostTotalWithPercent({ earned: 80, max: 100, percent: 80 })).toBe('80%');
    expect(formatHostTotalWithPercent({ earned: 52, max: 80, percent: 65 })).toBe('65%');
  });

  it('treats small score changes as the same level, so comments stay', () => {
    expect(remarkBand(71)).toBe(remarkBand(84));
    expect(remarkBand(69)).not.toBe(remarkBand(71));
  });
});
