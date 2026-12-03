/**
 * Intelligent A4 Examination Paper Layout & Pagination Engine.
 *
 * Shared by both CBT (`src/lib/cbt/print-utils.ts`) and Written Exams
 * (`src/lib/exams/written-paper-print.ts`) so every printed question paper:
 *  - Defaults to a clean 2-page target (configurable by the teacher).
 *  - Aligns MCQ options intelligently (4-across inline, 2x2 grid, or clean stack)
 *    and uses balanced 2-column WAEC/Cambridge grids to fit up to 30 MCQs per page
 *    while preserving crisp print legibility.
 *  - Advises the teacher when a paper passes 25 questions or exceeds the page target.
 */

export type ExamTargetPages = 1 | 2 | 3 | 0; // 0 = auto / spacious
export type ExamMcqLayoutMode = 'auto' | 'columns' | 'single' | 'inline';
export type ExamDensityTier = 'standard' | 'compact' | 'dense' | 'ultra';
export type McqOptionAlignment = 'inline4' | 'grid2' | 'stack';

export interface ExamPaperLayoutOptions {
  /** Desired maximum pages for the candidate question paper. Default: 2. Use 0 for spacious/unlimited. */
  targetPages?: ExamTargetPages;
  /** MCQ layout preference. Default: 'auto' (switches to 2-column WAEC grid + smart option alignment). */
  mcqLayout?: ExamMcqLayoutMode;
}

export interface LayoutQuestionSample {
  question_text?: string | null;
  options?: string[];
  tier: 'objective' | 'subjective' | 'essay';
  theoryLines?: number;
}

export interface ExamPaperMetrics {
  marginVmm: number;
  marginHmm: number;
  bodyPt: number;
  qPt: number;
  optPt: number;
  lineHeight: number;
  qGapPt: number;
  colGapPt: number;
  ansLinePt: number;
  headerCompact: boolean;
}

export interface ExamPaperLayoutPlan {
  targetPages: ExamTargetPages;
  mcqLayout: ExamMcqLayoutMode;
  densityTier: ExamDensityTier;
  useTwoColumns: boolean;
  forceInlineOptions: boolean;
  mcqCount: number;
  theoryCount: number;
  totalQuestions: number;
  estimatedPages: number;
  mcqsPerPage: number;
  fitsTarget: boolean;
  recommendedPages: number;
  recommendationSeverity: 'ok' | 'info' | 'warn';
  recommendation: string;
  metrics: ExamPaperMetrics;
}

/** Max comfortable MCQs on a single A4 page before recommending an extra page. */
export const MAX_MCQS_PER_PAGE = 30;
/** Threshold where the engine proactively surfaces pagination advice to the teacher. */
export const ADVISORY_QUESTION_THRESHOLD = 25;

const TIER_METRICS: Record<ExamDensityTier, ExamPaperMetrics> = {
  standard: {
    marginVmm: 11,
    marginHmm: 11,
    bodyPt: 10.2,
    qPt: 10,
    optPt: 9.2,
    lineHeight: 1.38,
    qGapPt: 6.5,
    colGapPt: 15,
    ansLinePt: 15,
    headerCompact: false,
  },
  compact: {
    marginVmm: 9.5,
    marginHmm: 10,
    bodyPt: 9.4,
    qPt: 9.2,
    optPt: 8.6,
    lineHeight: 1.3,
    qGapPt: 4.5,
    colGapPt: 13,
    ansLinePt: 13.5,
    headerCompact: true,
  },
  dense: {
    marginVmm: 8.5,
    marginHmm: 9,
    bodyPt: 8.8,
    qPt: 8.7,
    optPt: 8.1,
    lineHeight: 1.24,
    qGapPt: 3.2,
    colGapPt: 11,
    ansLinePt: 12,
    headerCompact: true,
  },
  ultra: {
    marginVmm: 7.5,
    marginHmm: 8.5,
    bodyPt: 8.4,
    qPt: 8.3,
    optPt: 7.8,
    lineHeight: 1.2,
    qGapPt: 2.4,
    colGapPt: 10,
    ansLinePt: 11,
    headerCompact: true,
  },
};

/**
 * Intelligently chooses the tightest, most readable option alignment for a single MCQ.
 * - All short options (e.g. "A. 10  B. 20  C. 30  D. 40") -> 4-across inline row.
 * - Medium options -> crisp 2x2 grid.
 * - Long / code options -> clean vertical stack.
 */
export function chooseMcqOptionAlignment(
  options: string[],
  opts?: { inTwoColumns?: boolean; forceInline?: boolean },
): McqOptionAlignment {
  if (!options.length) return 'stack';
  const hasCodeOrBreak = options.some((o) => /```|\n|<pre|<code/i.test(o));
  if (hasCodeOrBreak) return 'stack';

  const maxLen = options.reduce((m, o) => Math.max(m, o.trim().length), 0);
  const totalLen = options.reduce((s, o) => s + o.trim().length, 0);

  if (opts?.forceInline) {
    if (options.length <= 4 && maxLen <= (opts.inTwoColumns ? 16 : 26) && totalLen <= (opts.inTwoColumns ? 44 : 84)) {
      return 'inline4';
    }
    if (maxLen <= (opts.inTwoColumns ? 34 : 68)) return 'grid2';
    return 'stack';
  }

  // Natural smart alignment
  if (options.length <= 4 && maxLen <= (opts?.inTwoColumns ? 11 : 22) && totalLen <= (opts?.inTwoColumns ? 34 : 72)) {
    return 'inline4';
  }
  if (maxLen <= (opts?.inTwoColumns ? 30 : 62)) {
    return 'grid2';
  }
  return 'stack';
}

function estimateContentHeightMm(
  samples: LayoutQuestionSample[],
  tier: ExamDensityTier,
  useTwoColumns: boolean,
  forceInline: boolean,
): number {
  const m = TIER_METRICS[tier];
  const lineMm = (m.qPt * m.lineHeight) * 0.3528;
  const optLineMm = (m.optPt * m.lineHeight) * 0.3528;
  const charsPerLine = useTwoColumns ? 44 : 92;

  // Header + title + student box + instructions + footer/score box
  let totalMm = m.headerCompact ? 48 : 62;

  const mcqs = samples.filter((s) => s.tier === 'objective');
  const theories = samples.filter((s) => s.tier !== 'objective');

  if (mcqs.length > 0) {
    totalMm += 9; // Section A header
    let mcqSumMm = 0;
    for (const q of mcqs) {
      const text = (q.question_text || '').trim();
      const qLines = Math.max(1, Math.ceil(text.length / charsPerLine));
      const hasCode = /```/.test(text);
      const codeExtraMm = hasCode ? 14 : 0;
      const align = chooseMcqOptionAlignment(q.options || [], {
        inTwoColumns: useTwoColumns,
        forceInline,
      });
      const optCount = (q.options || []).length;
      const optRows =
        align === 'inline4' ? 1
        : align === 'grid2' ? Math.ceil(optCount / 2)
        : optCount;
      const blockMm = qLines * lineMm + codeExtraMm + optRows * (optLineMm + 0.8) + m.qGapPt * 0.3528;
      mcqSumMm += blockMm;
    }
    totalMm += useTwoColumns ? Math.ceil(mcqSumMm / 2) * 1.06 : mcqSumMm;
  }

  if (theories.length > 0) {
    totalMm += 10; // Section B/C header
    for (const q of theories) {
      const text = (q.question_text || '').trim();
      const qLines = Math.max(1, Math.ceil(text.length / 92));
      const lines = q.theoryLines ?? (q.tier === 'essay' ? 6 : 3);
      totalMm += qLines * lineMm + lines * (m.ansLinePt * 0.3528) + m.qGapPt * 0.45;
    }
  }

  // Score box + page footer
  totalMm += 18;
  return totalMm;
}

/**
 * Solves the cleanest, most legible A4 exam paper layout for a question set.
 */
export function analyzeExamPaperLayout(
  samples: LayoutQuestionSample[],
  options: ExamPaperLayoutOptions = {},
): ExamPaperLayoutPlan {
  const targetPages: ExamTargetPages = options.targetPages ?? 2;
  const mcqLayout: ExamMcqLayoutMode = options.mcqLayout ?? 'auto';

  const mcqCount = samples.filter((s) => s.tier === 'objective').length;
  const theoryCount = samples.length - mcqCount;
  const totalQuestions = samples.length;

  const useTwoColumns =
    mcqLayout === 'columns'
      ? mcqCount >= 2
      : mcqLayout === 'single'
        ? false
        : mcqCount >= 6;

  const forceInlineOptions = mcqLayout === 'inline';

  const tiersToTry: ExamDensityTier[] =
    targetPages === 0
      ? ['standard']
      : ['standard', 'compact', 'dense', 'ultra'];

  let chosenTier: ExamDensityTier = 'standard';
  let chosenPages = 1;

  for (const tier of tiersToTry) {
    const m = TIER_METRICS[tier];
    const usablePageMm = 297 - m.marginVmm * 2;
    const heightMm = estimateContentHeightMm(samples, tier, useTwoColumns, forceInlineOptions || tier === 'dense' || tier === 'ultra');
    const pages = Math.max(1, Math.ceil(heightMm / usablePageMm));
    chosenTier = tier;
    chosenPages = pages;
    if (targetPages === 0 || pages <= targetPages) {
      break;
    }
  }

  const effectivePages = Math.max(1, chosenPages);
  const mcqsPerPage = mcqCount > 0 ? Math.ceil(mcqCount / effectivePages) : 0;
  const fitsTarget = targetPages === 0 || chosenPages <= targetPages;
  const recommendedPages = Math.max(
    chosenPages,
    mcqCount > 0 ? Math.ceil(mcqCount / MAX_MCQS_PER_PAGE) : 1,
  );

  let recommendationSeverity: 'ok' | 'info' | 'warn' = 'ok';
  let recommendation = `Cleanly formatted for ${chosenPages} A4 page${chosenPages === 1 ? '' : 's'}${useTwoColumns && mcqCount > 0 ? ' (2-column WAEC layout)' : ''}.`;

  if (targetPages > 0 && !fitsTarget) {
    recommendationSeverity = 'warn';
    recommendation = `${totalQuestions} questions need ~${recommendedPages} pages for clear legibility (exceeds ${targetPages}-page limit). Switch to ${recommendedPages} Pages or use 2-Column Compact.`;
  } else if (mcqsPerPage > MAX_MCQS_PER_PAGE) {
    recommendationSeverity = 'warn';
    recommendation = `${mcqCount} MCQs exceed ${MAX_MCQS_PER_PAGE} per page. Recommend ${recommendedPages} pages for comfortable student reading.`;
  } else if (totalQuestions > ADVISORY_QUESTION_THRESHOLD) {
    recommendationSeverity = 'info';
    recommendation = `${totalQuestions} questions (above 25) auto-fitted into ${chosenPages} page${chosenPages === 1 ? '' : 's'} (~${mcqsPerPage || totalQuestions}/page). Switch to ${Math.min(3, chosenPages + 1)} Pages anytime if you prefer larger print.`;
  }

  return {
    targetPages,
    mcqLayout,
    densityTier: chosenTier,
    useTwoColumns,
    forceInlineOptions: forceInlineOptions || chosenTier === 'dense' || chosenTier === 'ultra',
    mcqCount,
    theoryCount,
    totalQuestions,
    estimatedPages: chosenPages,
    mcqsPerPage,
    fitsTarget,
    recommendedPages,
    recommendationSeverity,
    recommendation,
    metrics: TIER_METRICS[chosenTier],
  };
}

/**
 * Shared CSS for density modes + interactive print toolbar (hidden when printing).
 */
export function buildSmartPaperLayoutCss(plan: ExamPaperLayoutPlan): string {
  const m = plan.metrics;
  return `
:root{
  --paper-margin-v:${m.marginVmm}mm;
  --paper-margin-h:${m.marginHmm}mm;
  --paper-body-pt:${m.bodyPt}pt;
  --paper-q-pt:${m.qPt}pt;
  --paper-opt-pt:${m.optPt}pt;
  --paper-lh:${m.lineHeight};
  --paper-q-gap:${m.qGapPt}pt;
  --paper-col-gap:${m.colGapPt}pt;
  --paper-ans-pt:${m.ansLinePt}pt;
}
body[data-density="standard"]{--paper-margin-v:11mm;--paper-margin-h:11mm;--paper-body-pt:10.2pt;--paper-q-pt:10pt;--paper-opt-pt:9.2pt;--paper-lh:1.38;--paper-q-gap:6.5pt;--paper-col-gap:15pt;--paper-ans-pt:15pt}
body[data-density="compact"]{--paper-margin-v:9.5mm;--paper-margin-h:10mm;--paper-body-pt:9.4pt;--paper-q-pt:9.2pt;--paper-opt-pt:8.6pt;--paper-lh:1.3;--paper-q-gap:4.5pt;--paper-col-gap:13pt;--paper-ans-pt:13.5pt}
body[data-density="dense"]{--paper-margin-v:8.5mm;--paper-margin-h:9mm;--paper-body-pt:8.8pt;--paper-q-pt:8.7pt;--paper-opt-pt:8.1pt;--paper-lh:1.24;--paper-q-gap:3.2pt;--paper-col-gap:11pt;--paper-ans-pt:12pt}
body[data-density="ultra"]{--paper-margin-v:7.5mm;--paper-margin-h:8.5mm;--paper-body-pt:8.4pt;--paper-q-pt:8.3pt;--paper-opt-pt:7.8pt;--paper-lh:1.2;--paper-q-gap:2.4pt;--paper-col-gap:10pt;--paper-ans-pt:11pt}

/* Smart MCQ option alignment classes */
.opt-inline4{display:flex;flex-wrap:wrap;gap:1.5pt 8pt;margin:1.5pt 0 0 14pt}
.opt-grid2{display:grid;grid-template-columns:1fr 1fr;gap:1.5pt 8pt;margin:1.5pt 0 0 14pt}
.opt-stack{display:flex;flex-direction:column;gap:1.2pt;margin:1.5pt 0 0 14pt}
body[data-mcq-layout="inline"] .opt-grid2,
body[data-mcq-layout="inline"] .opt-stack{display:flex;flex-wrap:wrap;gap:1.5pt 8pt}
body[data-mcq-layout="single"] .q-columns{column-count:1!important;column-rule:none!important}
body[data-mcq-layout="single"] .q-columns .q-block{margin-bottom:var(--paper-q-gap)!important}
body[data-mcq-layout="columns"] .q-list-mcq{column-count:2;column-gap:var(--paper-col-gap,13pt);column-rule:0.75pt solid #cbd5e1;column-fill:balance}
body[data-mcq-layout="columns"] .q-list-mcq .q-block{display:inline-block;width:100%;break-inside:avoid;page-break-inside:avoid;margin-bottom:var(--paper-q-gap,4pt)}

/* Interactive teacher print toolbar */
.smart-toolbar-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:11px}
.smart-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-weight:800;font-size:11px}
.smart-pill-ok{background:#064e3b;color:#a7f3d0;border:1px solid #059669}
.smart-pill-info{background:#1e3a8a;color:#bfdbfe;border:1px solid #3b82f6}
.smart-pill-warn{background:#78350f;color:#fde68a;border:1px solid #f59e0b}
.smart-ctrl{background:#1f2937;color:#f9fafb;border:1px solid #374151;border-radius:6px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer}
.smart-advisory{background:#1e293b;color:#e2e8f0;padding:6px 20px;font-family:'Segoe UI',Arial,sans-serif;font-size:11.5px;border-bottom:1px solid #334155;display:flex;align-items:center;justify-content:space-between;gap:12px}
@media print{.smart-advisory{display:none!important}}
`.trim();
}

export function buildSmartToolbarControlsHtml(plan: ExamPaperLayoutPlan): string {
  const pillCls =
    plan.recommendationSeverity === 'warn'
      ? 'smart-pill smart-pill-warn'
      : plan.recommendationSeverity === 'info'
        ? 'smart-pill smart-pill-info'
        : 'smart-pill smart-pill-ok';

  return `
    <span class="${pillCls}">Est. ${plan.estimatedPages} pg${plan.estimatedPages === 1 ? '' : 's'}${plan.mcqCount > 0 ? ` · ~${plan.mcqsPerPage} MCQ/pg` : ''}</span>
    <select id="smart-density-select" class="smart-ctrl" title="Adjust page density (Default fits 2 pages)" onchange="document.body.setAttribute('data-density', this.value)">
      <option value="ultra"${plan.densityTier === 'ultra' ? ' selected' : ''}>1–2 Pages (Ultra Compact · up to 30/pg)</option>
      <option value="dense"${plan.densityTier === 'dense' ? ' selected' : ''}>Max 2 Pages (Dense WAEC · Default)</option>
      <option value="compact"${plan.densityTier === 'compact' ? ' selected' : ''}>2–3 Pages (Compact Balanced)</option>
      <option value="standard"${plan.densityTier === 'standard' ? ' selected' : ''}>Spacious (Large Print)</option>
    </select>
    <select id="smart-mcq-select" class="smart-ctrl" title="Switch MCQ alignment" onchange="document.body.setAttribute('data-mcq-layout', this.value)">
      <option value="auto"${plan.mcqLayout === 'auto' ? ' selected' : ''}>MCQ: Smart Auto</option>
      <option value="columns"${plan.mcqLayout === 'columns' ? ' selected' : ''}>MCQ: 2-Column</option>
      <option value="inline"${plan.mcqLayout === 'inline' ? ' selected' : ''}>MCQ: Inline Options</option>
      <option value="single"${plan.mcqLayout === 'single' ? ' selected' : ''}>MCQ: Single Column</option>
    </select>
  `;
}

export function buildSmartAdvisoryBarHtml(plan: ExamPaperLayoutPlan): string {
  if (plan.recommendationSeverity === 'ok' && plan.totalQuestions <= ADVISORY_QUESTION_THRESHOLD) {
    return '';
  }
  const badge = plan.recommendationSeverity === 'warn' ? '⚠ Page Recommendation:' : '✦ Smart Layout:';
  return `<div class="smart-advisory">
    <span><strong>${badge}</strong> ${plan.recommendation}</span>
    <span style="opacity:.75;font-size:10.5px;white-space:nowrap">Toolbar &amp; banner hide automatically when printing</span>
  </div>`;
}
