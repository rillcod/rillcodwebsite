import { describe, expect, it } from 'vitest';
import { REPORT_COMMENT_LIMIT } from './builder-suggestions';
import { buildSmartStudentRemarks, draftNoLongerFits, teacherFacts, teacherPoints, wordsMark, type SmartRemarksInput } from './smart-remarks';

const python: SmartRemarksInput = { studentName: 'Ada Obi', gender: 'female', courseName: 'Python for Beginners', currentModule: 'Loops', nextModule: 'Functions', overallScore: 72 };
const both = (input: SmartRemarksInput) => { const out = buildSmartStudentRemarks(input); return `${out.keyStrengths} ${out.areasForGrowth}`; };

describe('words the system wrote before all the marks were in', () => {
  const draft = { studentId: 'a', areas_for_growth: { words: 'Needs our help with the basics.', band: 'support' as const } };
  it('are written again when the total moves to another level', () => {
    expect(draftNoLongerFits(draft, 'a', 'areas_for_growth', 'Needs our help with the basics.', 93)).toBe(true);
  });
  it('stay when the level is the same, the teacher changed them, or it is another learner', () => {
    expect(draftNoLongerFits(draft, 'a', 'areas_for_growth', 'Needs our help with the basics.', 20)).toBe(false);
    expect(draftNoLongerFits(draft, 'a', 'areas_for_growth', 'Bring a tablet.', 93)).toBe(false);
    expect(draftNoLongerFits(draft, 'b', 'areas_for_growth', 'Needs our help with the basics.', 93)).toBe(false);
    expect(draftNoLongerFits(null, 'a', 'areas_for_growth', '', 93)).toBe(false);
  });
});

describe('what a teacher tells the family', () => {
  it('never speaks of work that was not marked', () => {
    for (let variant = 0; variant < 4; variant += 1) for (const overallScore of [20, 45, 60, 75, 92]) {
      expect(both({ ...python, overallScore, variant })).not.toMatch(/homework|exam|the tests|missed|class exercises|last report/i);
    }
  });

  it('says what these marks show, and puts the real need first', () => {
    expect(buildSmartStudentRemarks({ ...python, tests: 80, exam: 58 }).areasForGrowth).toMatch(/exam/i);
    expect(buildSmartStudentRemarks({ ...python, overallScore: 45, attendance: 50 }).areasForGrowth).toMatch(/missed (some )?lessons/i);
    expect(buildSmartStudentRemarks({ ...python, lastTotal: 60 }).keyStrengths).toMatch(/last report/i);
    expect(both({ ...python, lastTotal: 71 })).not.toMatch(/last report/i);
  });

  it('reads the marks together, the way a teacher does', () => {
    const builds = buildSmartStudentRemarks({ ...python, overallScore: 52, tests: 50, exam: 54, practical: 85 });
    expect(builds.keyStrengths).toMatch(/build/i);
    expect(builds.areasForGrowth).toMatch(/paper/i);
    expect(buildSmartStudentRemarks({ ...python, overallScore: 50, tests: 50, exam: 50, classwork: 80 }).areasForGrowth).toMatch(/alone/i);
    expect(buildSmartStudentRemarks({ ...python, overallScore: 40, attendance: 95 }).keyStrengths).toMatch(/hard/i);
    expect(both({ ...python, overallScore: 72, tests: 72, exam: 72, practical: 74, classwork: 74 })).not.toMatch(/on paper|alone with/i);
  });

  it('does not tell a whole class the same thing', () => {
    const names = ['Ada', 'Bola', 'Chidi', 'Dayo', 'Efe', 'Fatima', 'Grace', 'Hassan', 'Ife', 'Kemi', 'Musa', 'Ngozi'];
    const said = names.map((name, variant) => { const out = buildSmartStudentRemarks({ ...python, studentName: `${name} Obi`, overallScore: 72, variant }); return out.keyStrengths.replaceAll(name, '_'); });
    expect(new Set(said).size).toBeGreaterThanOrEqual(7);
  });

  it('knows its own words, and knows when a teacher changed them', () => {
    const out = buildSmartStudentRemarks(python);
    const mark = wordsMark(out.keyStrengths, out.areasForGrowth);
    expect(wordsMark(`${out.keyStrengths} `, out.areasForGrowth)).toBe(mark);
    expect(wordsMark(`${out.keyStrengths} Well done.`, out.areasForGrowth)).not.toBe(mark);
  });

  it('gives advice that belongs to the course', () => {
    expect(both({ ...python, overallScore: 50 })).toMatch(/Python program/);
    expect(both({ ...python, overallScore: 50, courseName: 'Creative Coding with Scratch' })).toMatch(/Scratch/);
    expect(both({ ...python, overallScore: 50, courseName: 'Large Language Models & Prompt Engineering' })).toMatch(/AI/);
    // "Maintain" holds the letters "ai", and is not an AI course.
    expect(both({ ...python, overallScore: 50, courseName: 'Maintaining Computers' })).not.toMatch(/\bAI\b/);
  });

  it('always fits the report, with no gaps, numbers or guessed pronouns', () => {
    const topic = 'Sensing Blocks and Making Characters React to Each Other';
    for (const gender of ['male', 'female', null]) for (let variant = 0; variant < 4; variant += 1) for (let score = 0; score <= 100; score += 4) {
      const input: SmartRemarksInput = { ...python, gender, variant, currentModule: topic, overallScore: score, tests: 100 - score, exam: score, homework: score, classwork: score, practical: 100 - score, attendance: score, lastTotal: 50 };
      const out = buildSmartStudentRemarks(input);
      for (const text of [out.keyStrengths, out.areasForGrowth, ...teacherPoints(input).seen.map((point) => point.text)]) {
        expect(text.length).toBeGreaterThan(20);
        expect(text.length).toBeLessThanOrEqual(REPORT_COMMENT_LIMIT);
        expect(text).not.toMatch(/[{}%\d]|undefined/);
        expect(text).toMatch(/[.!]$/);
        if (!gender) expect(text).not.toMatch(/\b(he|she|him|her|his)\b/i);
      }
    }
  });

  it('gives the writer the same facts, and offers another wording', () => {
    const facts = teacherFacts({ ...python, tests: 80, exam: 58, taughtTopics: ['Variables', 'Loops'] }).join(' ');
    expect(facts).toContain('Variables, Loops');
    expect(facts).toContain('exam lower than tests');
    expect(facts).not.toMatch(/homework/i);
    expect(both({ ...python, variant: 1 })).not.toBe(both(python));
    expect(both({ ...python, studentName: 'ADA OBI' })).toContain('Ada');
  });
});
