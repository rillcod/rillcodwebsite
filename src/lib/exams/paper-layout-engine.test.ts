import { describe, expect, it } from 'vitest';
import {
  analyzeExamPaperLayout,
  chooseMcqOptionAlignment,
  type LayoutQuestionSample,
} from './paper-layout-engine';
import { buildCbtPrintHtml } from '@/lib/cbt/print-utils';

function makeMcq(i: number, optLen = 10): LayoutQuestionSample {
  const pad = 'x'.repeat(Math.max(1, optLen - 3));
  return {
    question_text: `Question ${i}: Which statement accurately describes item ${i}?`,
    options: [`A ${pad}`, `B ${pad}`, `C ${pad}`, `D ${pad}`],
    tier: 'objective',
  };
}

describe('Smart Exam Paper Layout Engine', () => {
  it('defaults to a 2-page target with automatic 2-column WAEC layout for MCQs', () => {
    const qs = Array.from({ length: 20 }, (_, i) => makeMcq(i + 1, 10));
    const plan = analyzeExamPaperLayout(qs);
    expect(plan.targetPages).toBe(2);
    expect(plan.useTwoColumns).toBe(true);
    expect(plan.estimatedPages).toBeLessThanOrEqual(2);
    expect(plan.fitsTarget).toBe(true);
  });

  it('aligns short MCQ options inline (4-across), medium into 2x2 grid, and long into stack', () => {
    expect(chooseMcqOptionAlignment(['10', '20', '30', '40'], { inTwoColumns: true })).toBe('inline4');
    expect(chooseMcqOptionAlignment(['Central Processing Unit', 'Random Access Memory', 'Read Only Memory', 'Solid State Drive'], { inTwoColumns: true })).toBe('grid2');
    expect(chooseMcqOptionAlignment([
      'A very long explanation that wraps across multiple lines and should never be squeezed into columns',
      'Another detailed explanation with full sentences for clarity',
    ], { inTwoColumns: true })).toBe('stack');
  });

  it('surfaces a smart recommendation when question count passes 25', () => {
    const qs = Array.from({ length: 28 }, (_, i) => makeMcq(i + 1, 12));
    const plan = analyzeExamPaperLayout(qs, { targetPages: 2 });
    expect(plan.totalQuestions).toBe(28);
    expect(plan.estimatedPages).toBeLessThanOrEqual(2);
    expect(plan.recommendationSeverity).toBe('info');
    expect(plan.recommendation).toContain('28 questions');
  });

  it('warns and recommends more pages when a heavy paper exceeds the 2-page target', () => {
    const qs: LayoutQuestionSample[] = [
      ...Array.from({ length: 45 }, (_, i) => makeMcq(i + 1, 28)),
      ...Array.from({ length: 6 }, (_, i) => ({
        question_text: `Essay ${i + 1}: Explain in detail the architecture of modern networks.`,
        options: [],
        tier: 'essay' as const,
        theoryLines: 6,
      })),
    ];
    const plan = analyzeExamPaperLayout(qs, { targetPages: 2 });
    expect(plan.fitsTarget).toBe(false);
    expect(plan.recommendationSeverity).toBe('warn');
    expect(plan.recommendedPages).toBeGreaterThan(2);
  });

  it('respects teacher override to Single Column or 3 Pages', () => {
    const qs = Array.from({ length: 15 }, (_, i) => makeMcq(i + 1, 12));
    const singlePlan = analyzeExamPaperLayout(qs, { targetPages: 3, mcqLayout: 'single' });
    expect(singlePlan.useTwoColumns).toBe(false);
    expect(singlePlan.targetPages).toBe(3);
  });

  it('injects interactive density/layout toolbar and 2-page default into CBT print HTML', () => {
    const html = buildCbtPrintHtml({
      title: 'JSS 2 First Term Exam',
      schoolName: 'Word of Faith Group of Schools',
      durationMinutes: 45,
      passingScore: 50,
      dateStr: '30 Nov 2026',
      docRef: 'EXAM-01',
      logoUrl: 'https://www.rillcod.com/logo.png',
      mcqQuestions: Array.from({ length: 28 }, (_, i) => ({
        question_text: `What is ${i + 1} + ${i + 2}?`,
        question_type: 'multiple_choice',
        options: ['10', '20', '30', '40'],
        correct_answer: '10',
        points: 1,
      })),
      theoryQuestions: [],
      mode: 'student',
    });
    expect(html).toContain('id="smart-density-select"');
    expect(html).toContain('id="smart-mcq-select"');
    expect(html).toContain('opt-inline4');
    expect(html).toContain('28 questions');
    expect(html).toContain('column-count:2');
    expect(html).toContain('RILLCOD TECHNOLOGIES');
    expect(html).not.toContain('<div class="hdr-school">Word of Faith Group of Schools</div>');
  });

  it('renders Markdown tables cleanly in exam print HTML without raw pipes', () => {
    const html = buildCbtPrintHtml({
      title: 'Logic Gates Quiz',
      schoolName: 'Any Partner School',
      durationMinutes: 30,
      passingScore: 50,
      dateStr: '30 Nov 2026',
      docRef: 'EXAM-02',
      logoUrl: 'https://www.rillcod.com/logo.png',
      mcqQuestions: [],
      theoryQuestions: [{
        question_text: 'Complete the truth table:\n\n| A | B | A AND B |\n|---|---|---|\n| 1 | 0 | ? |',
        question_type: 'short_answer',
        points: 4,
      }],
      mode: 'student',
    });
    expect(html).toContain('<table');
    expect(html).toContain('A AND B');
    expect(html).toContain('RILLCOD TECHNOLOGIES');
  });
});
