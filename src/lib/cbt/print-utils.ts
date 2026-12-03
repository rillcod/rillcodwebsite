/** Shared helpers for CBT exam print sheets (create page + exam detail). */

import {
  analyzeExamPaperLayout,
  buildSmartAdvisoryBarHtml,
  buildSmartPaperLayoutCss,
  buildSmartToolbarControlsHtml,
  chooseMcqOptionAlignment,
  type ExamPaperLayoutOptions,
} from '@/lib/exams/paper-layout-engine';

export function escapeHtml(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Normalize options from DB JSONB, AI output, or form state into plain strings. */
export function normalizeCbtOptions(options: unknown, questionType?: string | null): string[] {
  const trueFalseFallback = () =>
    (questionType ?? '').toLowerCase() === 'true_false' ? ['True', 'False'] : [];

  if (options == null) return trueFalseFallback();
  if (typeof options === 'string') {
    const trimmed = options.trim();
    if (!trimmed) return trueFalseFallback();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return normalizeCbtOptions(JSON.parse(trimmed), questionType);
      } catch {
        return [trimmed];
      }
    }
    return [trimmed];
  }
  if (Array.isArray(options)) {
    const list = options
      .map((o) => {
        if (typeof o === 'string') return o;
        if (o && typeof o === 'object') {
          const obj = o as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.label === 'string') return obj.label;
          if (typeof obj.value === 'string') return obj.value;
        }
        return String(o ?? '');
      })
      .map((s) => s.trim())
      .filter(Boolean);
    return list.length ? list : trueFalseFallback();
  }
  if (typeof options === 'object') {
    const list = Object.values(options as Record<string, unknown>)
      .map((v) => String(v ?? '').trim())
      .filter(Boolean);
    return list.length ? list : trueFalseFallback();
  }
  return trueFalseFallback();
}

const EXPLICIT_SUBJECTIVE_TYPES = new Set([
  'essay',
  'long_answer',
  'theory',
  'short_answer',
  'subjective',
  'fill_blank',
  'fill_in_blank',
  'coding',
  'coding_blocks',
  'practical',
]);

const EXPLICIT_OBJECTIVE_TYPES = new Set([
  'multiple_choice',
  'mcq',
  'objective',
  'obj',
  'true_false',
  'boolean',
]);

export type QuestionSectionTier = 'objective' | 'subjective' | 'essay';

/**
 * Intelligently classifies a question into Objective, Subjective (Short Answer / Fill-in-Blank / Coding),
 * or Essay / Extended Theory so printouts and answer keys align cleanly without misclassification.
 */
export function classifyQuestionSection(q: {
  question_type?: string | null;
  options?: unknown;
  question_text?: string | null;
  points?: number | null;
}): QuestionSectionTier {
  const type = (q.question_type ?? '').trim().toLowerCase();
  const text = (q.question_text ?? '').trim().toLowerCase();
  const pts = Number(q.points ?? 0);

  if (EXPLICIT_OBJECTIVE_TYPES.has(type)) return 'objective';

  if (type === 'essay' || type === 'long_answer') return 'essay';
  if (
    type === 'short_answer'
    || type === 'subjective'
    || type === 'fill_blank'
    || type === 'fill_in_blank'
    || type === 'coding'
    || type === 'coding_blocks'
    || type === 'practical'
  ) {
    return 'subjective';
  }

  // Generic 'theory' or unknown type: check options vs prompt cues
  if (!EXPLICIT_SUBJECTIVE_TYPES.has(type)) {
    const opts = normalizeCbtOptions(q.options, type);
    if (opts.length >= 2) return 'objective';
  }

  const essayCue = /\b(essay|discuss|explain in detail|compare and contrast|evaluate|justify|critically|elaborate|write a comprehensive)\b/i.test(text);
  if (essayCue || pts >= 8) return 'essay';

  return 'subjective';
}

export function isObjectiveQuestion(q: {
  question_type?: string | null;
  options?: unknown;
  question_text?: string | null;
  points?: number | null;
}): boolean {
  return classifyQuestionSection(q) === 'objective';
}

export function isTheoryQuestion(q: {
  question_type?: string | null;
  options?: unknown;
  question_text?: string | null;
  points?: number | null;
}): boolean {
  return classifyQuestionSection(q) !== 'objective';
}

/** Inline markdown helper for compact MCQ options (no bloated block wrapper). */
function mdToInlinePrintHtml(text: string): string {
  const cleaned = (text ?? '').trim();
  if (!cleaned) return '';
  if (/\n|```|^#{1,3} |^[-*] |^\d+\. |^\|/m.test(cleaned)) {
    return mdToPrintHtml(cleaned, true);
  }
  return escapeHtml(cleaned)
    .replace(/`([^`\n]+)`/g, `<code style="font-family:'Courier New',Consolas,monospace;font-size:0.86em;background:#f2f2f2;color:#111;padding:0.5pt 3pt;border-radius:2px;border:0.5pt solid #cfcfcf">$1</code>`)
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/_(.+?)_/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>');
}

/** Convert markdown-ish question text to safe print HTML. */
export function mdToPrintHtml(text: string, compact = false): string {
  return renderMarkdownHtml(text, compact ? SCREEN_STYLES.compact : SCREEN_STYLES.print, compact);
}

/** Same renderer tuned for in-app display (take exam, review, detail). */
export function mdToScreenHtml(text: string): string {
  return renderMarkdownHtml(text, SCREEN_STYLES.screen);
}

const SCREEN_STYLES = {
  print: {
    body: '10.5pt',
    bodyCompact: '10pt',
    list: '10pt',
    listCompact: '9pt',
    codeBg: '#f7f7f7',
    codeColor: '#111',
    codeBorder: '#444',
    codeFont: '8pt',
    codePad: '4pt 6pt',
    codeMargin: '3pt 0 4pt',
    inlineCodeBg: '#f2f2f2',
    inlineCodeColor: '#111',
    inlineCodeBorder: '#cfcfcf',
    heading: '#111',
    quoteBg: '#f8f8f8',
    quoteBorder: '#555',
    text: '#111',
  },
  compact: {
    body: '10pt',
    bodyCompact: '9.5pt',
    list: '9pt',
    listCompact: '8.5pt',
    codeBg: '#f7f7f7',
    codeColor: '#111',
    codeBorder: '#444',
    codeFont: '7.6pt',
    codePad: '3pt 5pt',
    codeMargin: '2pt 0 3pt',
    inlineCodeBg: '#f2f2f2',
    inlineCodeColor: '#111',
    inlineCodeBorder: '#cfcfcf',
    heading: '#111',
    quoteBg: '#f8f8f8',
    quoteBorder: '#555',
    text: '#111',
  },
  screen: {
    body: 'inherit',
    bodyCompact: 'inherit',
    list: '0.95em',
    listCompact: '0.9em',
    codeBg: '#0f172a',
    codeColor: '#e2e8f0',
    codeBorder: '#10b981',
    codeFont: '0.82rem',
    codePad: '10px 12px',
    codeMargin: '8px 0',
    inlineCodeBg: 'rgba(15,23,42,0.08)',
    inlineCodeColor: 'inherit',
    inlineCodeBorder: 'rgba(100,116,139,0.32)',
    heading: 'inherit',
    quoteBg: 'rgba(16,185,129,0.08)',
    quoteBorder: '#10b981',
    text: 'inherit',
  },
} as const;

type MdStyles = {
  body: string;
  bodyCompact: string;
  list: string;
  listCompact: string;
  codeBg: string;
  codeColor: string;
  codeBorder: string;
  codeFont: string;
  codePad: string;
  codeMargin: string;
  inlineCodeBg: string;
  inlineCodeColor: string;
  inlineCodeBorder: string;
  heading: string;
  quoteBg: string;
  quoteBorder: string;
  text: string;
};

function renderMarkdownHtml(text: string, styles: MdStyles, compact = false): string {
  const fs = compact ? styles.listCompact : styles.list;
  const esc = escapeHtml;

  const codeBlocks: string[] = [];
  const t = (text ?? '').replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const langLabel = lang
      ? `<span style="font-size:0.65rem;font-weight:700;color:${styles.codeBorder};text-transform:uppercase;letter-spacing:0.5px;display:block;margin-bottom:4px">${esc(lang)}</span>`
      : '';
    codeBlocks.push(
      `<div class="cbt-code-block" style="margin:${styles.codeMargin};background:${styles.codeBg};padding:${styles.codePad};border-radius:3px;border:0.8pt solid #bdbdbd;border-left:2pt solid ${styles.codeBorder};overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid">${langLabel}<pre style="margin:0;font-family:'Courier New',Consolas,'Liberation Mono',monospace;font-size:${styles.codeFont};color:${styles.codeColor};white-space:pre-wrap;word-break:break-word;line-height:1.38">${esc(code.replace(/\s+$/, ''))}</pre></div>`,
    );
    return `\x00C${codeBlocks.length - 1}\x00`;
  });

  const lines = t.split('\n');
  const out: string[] = [];
  let i = 0;

  const inl = (raw: string): string => {
    let s = esc(raw);
    s = s.replace(/\x00C(\d+)\x00/g, (_, idx) => codeBlocks[parseInt(idx, 10)] ?? '');
    return s
      .replace(/`([^`\n]+)`/g, `<code style="font-family:'Courier New',Consolas,monospace;font-size:0.85em;background:${styles.inlineCodeBg};color:${styles.inlineCodeColor};padding:2px 6px;border-radius:4px;border:1px solid ${styles.inlineCodeBorder}">$1</code>`)
      .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/_(.+?)_/g, '<em>$1</em>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, `<a href="$2" style="color:${styles.codeBorder};text-decoration:underline">$1</a>`);
  };

  while (i < lines.length) {
    const ln = lines[i];

    if (/^### /.test(ln)) {
      out.push(`<div style="font-size:0.95rem;font-weight:800;color:${styles.heading};margin:10px 0 4px;text-transform:uppercase;letter-spacing:0.04em">${inl(ln.slice(4))}</div>`);
      i++;
      continue;
    }
    if (/^## /.test(ln)) {
      out.push(`<div style="font-size:1.05rem;font-weight:800;color:${styles.heading};margin:10px 0 6px;border-bottom:1px solid ${styles.inlineCodeBorder};padding-bottom:4px">${inl(ln.slice(3))}</div>`);
      i++;
      continue;
    }
    if (/^# /.test(ln)) {
      out.push(`<div style="font-size:1.15rem;font-weight:800;color:${styles.heading};margin:12px 0 6px">${inl(ln.slice(2))}</div>`);
      i++;
      continue;
    }
    if (/^> /.test(ln)) {
      const qs: string[] = [];
      while (i < lines.length && /^> /.test(lines[i])) {
        qs.push(lines[i].slice(2));
        i++;
      }
      out.push(`<div style="border-left:3px solid ${styles.quoteBorder};background:${styles.quoteBg};padding:8px 12px;margin:8px 0;font-size:${fs};font-style:italic">${inl(qs.join(' '))}</div>`);
      continue;
    }
    if (/^---+$/.test(ln.trim())) {
      out.push('<hr style="border:none;border-top:1px solid rgba(128,128,128,0.25);margin:10px 0"/>');
      i++;
      continue;
    }
    if (/^[-*] /.test(ln)) {
      const its: string[] = [];
      while (i < lines.length && /^[-*] /.test(lines[i])) {
        its.push(lines[i].slice(2));
        i++;
      }
      out.push(`<ul style="margin:${compact ? '2pt 0 2pt 13pt' : '5px 0 5px 16px'};padding:0;list-style:disc">${its.map((it) => `<li style="font-size:${fs};line-height:${compact ? '1.28' : '1.5'};margin-bottom:${compact ? '1pt' : '3px'}">${inl(it)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\d+\. /.test(ln)) {
      const its: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) {
        its.push(lines[i].replace(/^\d+\. /, ''));
        i++;
      }
      out.push(`<ol style="margin:${compact ? '2pt 0 2pt 13pt' : '5px 0 5px 16px'};padding:0;list-style:decimal">${its.map((it) => `<li style="font-size:${fs};line-height:${compact ? '1.28' : '1.5'};margin-bottom:${compact ? '1pt' : '3px'}">${inl(it)}</li>`).join('')}</ol>`);
      continue;
    }
    // Markdown tables: | Col A | Col B |
    if (/^\|.+\|$/.test(ln.trim()) && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      const parseCells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = parseCells(ln);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && /^\|.+\|$/.test(lines[i].trim())) {
        bodyRows.push(parseCells(lines[i]));
        i++;
      }
      out.push(
        `<table style="width:100%;border-collapse:collapse;margin:${compact ? '3pt 0' : '6px 0'};font-size:${fs}">` +
        `<thead><tr>${headers.map((h) => `<th style="border:0.6pt solid #94a3b8;background:#f1f5f9;padding:2pt 4pt;text-align:left;font-weight:800">${inl(h)}</th>`).join('')}</tr></thead>` +
        `<tbody>${bodyRows.map((row) => `<tr>${row.map((c) => `<td style="border:0.6pt solid #cbd5e1;padding:2pt 4pt;text-align:left">${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody>` +
        `</table>`,
      );
      continue;
    }
    if (/^\x00C\d+\x00$/.test(ln.trim())) {
      const idx = parseInt(ln.trim().replace(/\x00C(\d+)\x00/, '$1'), 10);
      out.push(codeBlocks[idx] ?? '');
      i++;
      continue;
    }
    if (!ln.trim()) {
      // Collapse consecutive blank lines so questions never develop awkward vertical gaps
      while (i < lines.length && !lines[i].trim()) i++;
      if (!compact && out.length > 0 && i < lines.length) {
        out.push('<div style="height:4px"></div>');
      }
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length
      && lines[i].trim()
      && !/^#{1,3} /.test(lines[i])
      && !/^[-*] /.test(lines[i])
      && !/^\d+\. /.test(lines[i])
      && !/^> /.test(lines[i])
      && !/^---+$/.test(lines[i].trim())
      && !/^\|.+\|$/.test(lines[i].trim())
      && !/^\x00C\d+\x00$/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    const bodySize = compact ? styles.bodyCompact : styles.body;
    const bodyLh = compact ? '1.3' : '1.5';
    if (para.length) {
      out.push(`<div style="font-size:${bodySize};line-height:${bodyLh};color:${styles.text}">${inl(para.join(' '))}</div>`);
    } else if (i < lines.length) {
      out.push(`<div style="font-size:${bodySize};line-height:${bodyLh};color:${styles.text}">${inl(lines[i])}</div>`);
      i++;
    }
  }
  return out.join('');
}

export const OPT_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function renderPrintOptions(
  options: unknown,
  opts?: {
    staffMode?: boolean;
    correctAnswer?: string | null;
    questionType?: string | null;
    inTwoColumns?: boolean;
    forceInline?: boolean;
  },
): string {
  const list = normalizeCbtOptions(options, opts?.questionType);
  if (!list.length) return '';

  const correct = (opts?.correctAnswer ?? '').trim().toLowerCase();
  const align = chooseMcqOptionAlignment(list, {
    inTwoColumns: opts?.inTwoColumns,
    forceInline: opts?.forceInline,
  });
  const alignClass = align === 'inline4' ? 'opt-inline4' : align === 'grid2' ? 'opt-grid2' : 'opt-stack';

  return `<div class="options ${alignClass}">
    ${list
      .map((opt, oi) => {
        const label = OPT_LABELS[oi] ?? String(oi + 1);
        const isCorrect = opts?.staffMode && (
          opt.trim().toLowerCase() === correct
          || label.toLowerCase() === correct
        );
        return `<div class="opt" style="display:flex;align-items:flex-start;gap:3pt;font-size:var(--paper-opt-pt,8.8pt);line-height:var(--paper-lh,1.26);break-inside:avoid;${isCorrect ? 'font-weight:700' : ''}">
          <span style="display:inline-flex;align-items:center;justify-content:center;min-width:11pt;height:11pt;border:0.8pt solid #111;border-radius:50%;font-size:6.5pt;font-weight:900;flex-shrink:0;background:#fff;margin-top:0.5pt">${label}</span>
          <span style="flex:1;min-width:0">${mdToInlinePrintHtml(opt)}</span>
          ${isCorrect ? '<span style="font-weight:900;font-size:7.5pt">✓</span>' : ''}
        </div>`;
      })
      .join('')}
  </div>`;
}

export type CbtPrintQuestion = {
  question_text: string;
  question_type?: string | null;
  options?: unknown;
  correct_answer?: string | null;
  points?: number | null;
  marking_guide?: string | null;
  explanation?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type CbtPrintSheetConfig = {
  title: string;
  schoolName: string;
  subtitle?: string;
  description?: string;
  durationMinutes: number;
  passingScore: number;
  dateStr: string;
  docRef: string;
  logoUrl: string;
  mcqQuestions: CbtPrintQuestion[];
  theoryQuestions: CbtPrintQuestion[];
  mode: 'student' | 'staff';
  examTypeLabel?: string;
  /** Smart layout preferences. Defaults to max 2 pages with automatic WAEC column & option alignment. */
  layout?: ExamPaperLayoutOptions;
};

function theoryLineCount(q: CbtPrintQuestion): number {
  const tier = classifyQuestionSection(q);
  const type = (q.question_type ?? '').trim().toLowerCase();
  if (tier === 'essay') return 6;
  if (type === 'fill_blank' || type === 'fill_in_blank') return 2;
  if (type === 'coding' || type === 'coding_blocks') return 5;
  return 3;
}

function questionTypeBadgeLabel(q: CbtPrintQuestion): string {
  const type = (q.question_type ?? '').trim().toLowerCase();
  const tier = classifyQuestionSection(q);
  if (tier === 'objective') return type === 'true_false' ? 'T/F' : 'OBJ';
  if (tier === 'essay') return 'ESSAY';
  if (type === 'fill_blank' || type === 'fill_in_blank') return 'FILL';
  if (type === 'coding' || type === 'coding_blocks') return 'CODE';
  return 'SHORT';
}

function hasCodeBlock(value: unknown): boolean {
  return typeof value === 'string' && /```|<pre|<code/i.test(value);
}

function codeFitsPrintColumn(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const fencedBlocks = Array.from(value.matchAll(/```(?:\w*)\n?([\s\S]*?)```/g), match => match[1] ?? '');
  if (fencedBlocks.length === 0) return !/<pre|<code/i.test(value);

  return fencedBlocks.every((block) => {
    const lines = block.replace(/\s+$/, '').split('\n');
    const nonEmptyLines = lines.filter(line => line.trim()).length;
    const longestLine = lines.reduce((max, line) => Math.max(max, line.replace(/\t/g, '  ').length), 0);
    return nonEmptyLines <= 8 && longestLine <= 42 && block.length <= 360;
  });
}

function needsFullWidthPrintBlock(q: CbtPrintQuestion): boolean {
  const text = q.question_text ?? '';
  const options = normalizeCbtOptions(q.options, q.question_type);
  return (
    (hasCodeBlock(text) && !codeFitsPrintColumn(text))
    || text.length > 260
    || options.some((option) => (
      (hasCodeBlock(option) && !codeFitsPrintColumn(option))
      || option.length > 120
    ))
  );
}

function canUsePrintColumns(questions: CbtPrintQuestion[]): boolean {
  return questions.length >= 6 && questions.every((q) => {
    const options = normalizeCbtOptions(q.options, q.question_type);
    return (
      isObjectiveQuestion(q)
      && options.length > 0
    );
  });
}

function renderPrintQuestionBlock(
  q: CbtPrintQuestion,
  num: number,
  mode: 'student' | 'staff',
  layoutOpts?: { inTwoColumns?: boolean; forceInline?: boolean; compactTheory?: boolean },
): string {
  const opts = normalizeCbtOptions(q.options, q.question_type);
  const isMCQ = isObjectiveQuestion(q) && opts.length > 0;
  const pts = q.points ?? 1;
  const type = (q.question_type ?? '').trim().toLowerCase();
  const isCodeType = type === 'coding' || type === 'coding_blocks';
  const widthClass = needsFullWidthPrintBlock(q) ? ' q-wide' : '';
  const lineCount = Math.max(2, theoryLineCount(q) - (layoutOpts?.compactTheory ? 1 : 0));
  const responseArea = isMCQ
    ? renderPrintOptions(opts, {
      staffMode: mode === 'staff',
      correctAnswer: q.correct_answer,
      questionType: q.question_type,
      inTwoColumns: layoutOpts?.inTwoColumns && !widthClass,
      forceInline: layoutOpts?.forceInline,
    })
    : isCodeType
      ? `<div class="code-ans-box"><span class="code-ans-lbl">Write your code / algorithm below:</span>${Array.from({ length: lineCount }).map(() => '<div class="ans-line"></div>').join('')}</div>`
      : `<div class="ans-lines">${Array.from({ length: lineCount }).map(() => '<div class="ans-line"></div>').join('')}</div>`;
  return `<div class="q-block${widthClass}">
    <div class="q-row">
      <span class="q-num">${num}.</span>
      <div class="q-body">
        <div class="q-text">${mdToPrintHtml(q.question_text ?? '', true)}</div>
        ${responseArea}
      </div>
      <span class="q-pts">[${pts}]</span>
    </div>
  </div>`;
}

function formalInstructionsHtml(cfg: CbtPrintSheetConfig, hasMcq: boolean, hasTheory: boolean): string {
  const extra = cfg.description ? `<p class="instr-extra">${escapeHtml(cfg.description)}</p>` : '';
  const sectionRules = [
    hasMcq ? 'Objective: circle one letter (A–D) per question.' : null,
    hasTheory ? 'Theory: write clearly in the spaces provided.' : null,
  ].filter(Boolean).join(' ');
  return `<div class="instructions">
    <p><strong>Instructions:</strong> Answer <strong>ALL</strong> questions. ${sectionRules}</p>
    ${extra}
  </div>`;
}

/** Compact A4 examination paper + optional staff marking guide (Smart 2-Page Default). */
export function buildCbtPrintHtml(cfg: CbtPrintSheetConfig): string {
  // Re-classify robustly so essay / subjective / coding / objective always land in the right aligned section
  const combinedInput = [...cfg.mcqQuestions, ...cfg.theoryQuestions];
  const mcq = combinedInput.filter((q) => classifyQuestionSection(q) === 'objective');
  const subjective = combinedInput.filter((q) => classifyQuestionSection(q) === 'subjective');
  const essay = combinedInput.filter((q) => classifyQuestionSection(q) === 'essay');
  const hasAllThree = mcq.length > 0 && subjective.length > 0 && essay.length > 0;

  const layoutPlan = analyzeExamPaperLayout(
    [
      ...mcq.map((q) => ({
        question_text: q.question_text,
        options: normalizeCbtOptions(q.options, q.question_type),
        tier: 'objective' as const,
      })),
      ...subjective.map((q) => ({
        question_text: q.question_text,
        options: [],
        tier: 'subjective' as const,
        theoryLines: theoryLineCount(q),
      })),
      ...essay.map((q) => ({
        question_text: q.question_text,
        options: [],
        tier: 'essay' as const,
        theoryLines: theoryLineCount(q),
      })),
    ],
    { targetPages: 2, mcqLayout: 'auto', ...cfg.layout },
  );

  const mcqPts = mcq.reduce((s, q) => s + (q.points ?? 0), 0);
  const subPts = subjective.reduce((s, q) => s + (q.points ?? 0), 0);
  const essayPts = essay.reduce((s, q) => s + (q.points ?? 0), 0);
  const totalMarks = mcqPts + subPts + essayPts;
  const examLabel = cfg.examTypeLabel ?? 'EXAMINATION';

  const mcqColumns = layoutPlan.useTwoColumns && canUsePrintColumns(mcq);
  const compactTheory = layoutPlan.densityTier === 'dense' || layoutPlan.densityTier === 'ultra';
  const mcqHtml = mcq.length
    ? `<div class="section-hdr"><span class="s-title">Section A — Objective</span><span class="s-pts">${mcq.length} Q · ${mcqPts} marks</span></div>
       <div class="${mcqColumns ? 'q-columns' : 'q-list q-list-mcq'}">${mcq.map((q, i) => renderPrintQuestionBlock(q, i + 1, cfg.mode, { inTwoColumns: mcqColumns, forceInline: layoutPlan.forceInlineOptions })).join('')}</div>`
    : '';

  const subSectionLetter = mcq.length > 0 ? 'Section B' : 'Section A';
  const subjectiveHtml = subjective.length
    ? `<div class="section-hdr"><span class="s-title">${subSectionLetter} — Short Answer</span><span class="s-pts">${subPts} marks</span></div>
       <div class="q-list">${subjective.map((q, i) => renderPrintQuestionBlock(q, mcq.length + i + 1, cfg.mode, { compactTheory })).join('')}</div>`
    : '';

  const essaySectionLetter = hasAllThree
    ? 'Section C'
    : mcq.length > 0 || subjective.length > 0
      ? 'Section B'
      : 'Section A';
  const essayHtml = essay.length
    ? `<div class="section-hdr"><span class="s-title">${essaySectionLetter} — Theory</span><span class="s-pts">${essayPts} marks</span></div>
       <div class="q-list">${essay.map((q, i) => renderPrintQuestionBlock(q, mcq.length + subjective.length + i + 1, cfg.mode, { compactTheory })).join('')}</div>`
    : '';

  const allQuestions = [...mcq, ...subjective, ...essay];
  const stripOptLabel = (s: string) => s.trim().replace(/^(?:option\s+)?(?:\([A-Fa-f]\)|[A-Fa-f][\.\)\:\-])\s+/i, '').trim().toLowerCase();
  const answerKeyRows = allQuestions.map((q, i) => {
    const opts = normalizeCbtOptions(q.options, q.question_type);
    const showMcq = isObjectiveQuestion(q) && opts.length > 0;
    const rawAns = String(q.correct_answer ?? '').trim();
    const normAns = stripOptLabel(rawAns);
    let idx = showMcq ? opts.findIndex((o) => stripOptLabel(o) === normAns) : -1;
    if (showMcq && idx < 0) {
      const letterMatch = rawAns.match(/^(?:option\s+)?\(?([A-Fa-f])\)?(?:[\.\)\:\-\s]|$)/i);
      if (letterMatch) {
        const candidateIdx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (candidateIdx >= 0 && candidateIdx < opts.length) idx = candidateIdx;
      }
    }
    const letter = idx >= 0 ? (OPT_LABELS[idx] ?? '—') : '—';
    const short = (q.question_text ?? '').replace(/```[\s\S]*?```/g, '[code]').replace(/`[^`]+`/g, '`…`');
    const guide = q.marking_guide || q.explanation || (q.metadata?.marking_guide ? String(q.metadata.marking_guide) : '');
    const answerText = idx >= 0 && opts[idx] ? opts[idx] : rawAns;
    const guideHtml = guide && guide.trim() !== answerText.trim()
      ? `<div style="font-size:7.5pt;color:#444;margin-top:2pt;"><strong>Marking Guide:</strong> ${escapeHtml(guide)}</div>`
      : '';
    return `<tr>
      <td class="c">${i + 1}</td>
      <td class="c"><span class="ak-type">${questionTypeBadgeLabel(q)}</span></td>
      <td>${escapeHtml(short.length > 55 ? short.slice(0, 55) + '…' : short)}</td>
      <td class="c"><strong>${showMcq ? letter : '—'}</strong></td>
      <td>${escapeHtml(answerText || '—')}${guideHtml}</td>
      <td class="c">${q.points ?? 1}</td>
    </tr>`;
  }).join('');

  const staffPage = cfg.mode === 'staff' ? `
<div class="page-break ak-page">
  <div class="official-hdr compact-hdr">
    <img src="${cfg.logoUrl}" class="hdr-logo" onerror="this.style.display='none'"/>
    <div class="hdr-org"><div class="hdr-school">RILLCOD TECHNOLOGIES</div><div class="hdr-brand">Marking Scheme &amp; Rubric — Staff Only · Confidential</div></div>
  </div>
  <div class="ak-warn">⚠ Do not distribute to candidates before or during the examination.</div>
  <table class="ak-tbl">
    <thead><tr><th>#</th><th>Type</th><th>Question</th><th>Key</th><th>Expected Answer &amp; Marking Guide</th><th>Pts</th></tr></thead>
    <tbody>${answerKeyRows}</tbody>
    <tfoot><tr><td colspan="5" class="r"><strong>TOTAL</strong></td><td class="c"><strong>${totalMarks}</strong></td></tr></tfoot>
  </table>
  <div class="sig-row">
    <div class="sig-block"><span class="sig-label">Examiner / Facilitator</span></div>
    <div class="sig-block"><span class="sig-label">Coordinator</span></div>
    <div class="sig-block"><span class="sig-label">HOD / Stamp</span></div>
  </div>
</div>` : '';

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${escapeHtml(cfg.title)}</title>
<style>
${buildSmartPaperLayoutCss(layoutPlan)}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Times New Roman',Georgia,serif;font-size:var(--paper-body-pt,10pt);color:#000;background:#f1f5f9;padding:0}
.screen-toolbar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:9px 18px;background:#111827;color:#fff;font-family:'Segoe UI',Arial,sans-serif;border-bottom:2.5px solid #f97316}
.screen-toolbar-title{font-size:12.5px;font-weight:800}
.screen-toolbar-actions{display:flex;flex-wrap:wrap;align-items:center;gap:7px}
.screen-btn-print{padding:6px 14px;border:none;border-radius:6px;background:#f97316;color:#fff;font-size:11.5px;font-weight:800;cursor:pointer}
.screen-btn-close{padding:6px 11px;border:1px solid #374151;border-radius:6px;background:#1f2937;color:#d1d5db;font-size:11px;font-weight:700;cursor:pointer}
.paper-sheet{max-width:210mm;margin:14px auto 28px;background:#fff;padding:var(--paper-margin-v,9.5mm) var(--paper-margin-h,10mm);box-shadow:0 10px 28px rgba(0,0,0,0.12)}
@page{size:A4 portrait;margin:var(--paper-margin-v,9.5mm) var(--paper-margin-h,10mm)}
@media print{
  body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .screen-toolbar{display:none!important}
  .paper-sheet{max-width:none;margin:0;padding:0;box-shadow:none}
}
.official-hdr{display:flex;align-items:center;gap:9pt;padding:4.5pt 2pt 5.5pt;border-top:2.5pt solid #f97316;border-bottom:1.5pt solid #111827;margin-bottom:4.5pt;break-inside:avoid;page-break-inside:avoid}
.compact-hdr{margin-bottom:4pt}
.hdr-logo{width:30pt;height:30pt;object-fit:contain;flex-shrink:0}
.hdr-org{flex:1;text-align:center;font-family:'Segoe UI',Arial,sans-serif}
.hdr-school{font-size:11.5pt;font-weight:900;text-transform:uppercase;letter-spacing:0.8px;line-height:1.12;color:#111827}
.hdr-brand{font-size:6.6pt;font-weight:700;text-transform:uppercase;letter-spacing:1.3px;color:#6b7280;margin-top:1.5pt}
.hdr-type{border:1pt solid #111827;color:#111827;padding:2.5pt 7pt;border-radius:3pt;font-family:'Segoe UI',Arial,sans-serif;font-size:6.8pt;font-weight:900;text-transform:uppercase;letter-spacing:1.1px;flex-shrink:0}
.title-band{text-align:center;margin:3pt 0 4.5pt;break-inside:avoid;page-break-inside:avoid}
.exam-title{font-family:'Segoe UI',Arial,sans-serif;font-size:11.5pt;font-weight:900;text-transform:uppercase;letter-spacing:0.4px;color:#111827}
.exam-meta-line{font-family:'Segoe UI',Arial,sans-serif;font-size:8pt;color:#374151;margin-top:2pt;font-weight:600}
.stu-box{display:grid;grid-template-columns:2.4fr 1.2fr;border:0.9pt solid #111827;margin:4pt 0 4.5pt;font-family:'Segoe UI',Arial,sans-serif;break-inside:avoid;page-break-inside:avoid}
.stu-field{padding:3.5pt 6.5pt 3pt;border-right:0.8pt solid #cbd5e1}
.stu-field:last-child{border-right:none}
.stu-label{font-size:6pt;font-weight:800;text-transform:uppercase;color:#4b5563;display:block;margin-bottom:2pt;letter-spacing:0.5px}
.stu-line{border-bottom:0.8pt solid #4b5563;height:10pt}
.instructions{border-left:2.5pt solid #111827;background:#f9fafb;padding:3.5pt 7.5pt;margin:3.5pt 0 5.5pt;font-family:'Segoe UI',Arial,sans-serif;font-size:7.8pt;line-height:1.35;color:#1f2937;break-inside:avoid;page-break-inside:avoid}
.instructions p{margin:0}
.instr-extra{margin-top:1.5pt!important;font-style:italic;color:#4b5563}
.section-hdr{display:flex;align-items:center;gap:6pt;margin:6.5pt 0 4pt;padding:3pt 6.5pt;background:#f3f4f6;border-left:2.5pt solid #111827;border-bottom:0.6pt solid #d1d5db;font-family:'Segoe UI',Arial,sans-serif;break-after:avoid;page-break-after:avoid}
.s-title{font-size:8.2pt;font-weight:900;text-transform:uppercase;letter-spacing:0.75px;color:#0f172a}
.s-pts{font-size:7.5pt;font-weight:700;color:#334155;margin-left:auto}
.q-list{display:block}
.q-columns{column-count:2;column-gap:var(--paper-col-gap,13pt);column-rule:0.75pt solid #cbd5e1;column-fill:balance}
.q-columns .q-block{display:inline-block;width:100%;break-inside:avoid;page-break-inside:avoid;margin-bottom:var(--paper-q-gap,4pt);background:#fff}
.q-columns .q-wide{column-span:all;display:block;width:100%;padding:2pt 0 3pt;margin-bottom:var(--paper-q-gap,4pt);border-top:0.6pt solid #d7d7d7;border-bottom:0.6pt solid #e5e5e5}
.q-block{margin-bottom:var(--paper-q-gap,5pt);break-inside:avoid;page-break-inside:avoid}
.q-row{display:flex;gap:4pt;align-items:flex-start}
.q-num{font-weight:900;min-width:14pt;font-size:var(--paper-q-pt,9.4pt);line-height:var(--paper-lh,1.3);flex-shrink:0;color:#111}
.q-body{flex:1;min-width:0}
.q-text{font-size:var(--paper-q-pt,9.4pt);line-height:var(--paper-lh,1.32);color:#111;font-weight:500}
.q-text div{font-size:var(--paper-q-pt,9.4pt)!important;line-height:var(--paper-lh,1.32)!important}
.q-text strong{font-weight:900}
.q-pts{font-size:6.6pt;color:#555;font-style:italic;flex-shrink:0;padding-top:1.5pt}
.ans-lines{margin:2.5pt 0 0 18pt}
.ans-line{border-bottom:0.6pt solid #bbb;height:var(--paper-ans-pt,13.5pt);margin-bottom:0}
.code-ans-box{margin:3.5pt 0 0 18pt;border:0.8pt dashed #666;background:#fafafa;padding:3.5pt 7pt 5pt;border-radius:3px}
.code-ans-lbl{display:block;font-size:6.2pt;font-weight:700;text-transform:uppercase;color:#555;letter-spacing:0.6px;margin-bottom:2pt}
.cbt-code-block{max-width:100%}
.page-footer{margin-top:6pt;border-top:0.5pt solid #ccc;padding-top:2.5pt;display:flex;justify-content:space-between;font-size:6.8pt;color:#666}
.score-box{border:1pt solid #000;display:flex;margin-top:7pt;break-inside:avoid;page-break-inside:avoid}
.score-cell{flex:1;padding:3.5pt 6pt;border-right:1pt solid #aaa;text-align:center}
.score-cell:last-child{border-right:none}
.score-label{font-size:5.8pt;font-weight:900;text-transform:uppercase;color:#666;display:block;margin-bottom:4pt}
.score-space{height:10pt;border-bottom:1pt solid #333}
.page-break{page-break-before:always}
.ak-warn{background:#fef2f2;border:1pt solid #fca5a5;padding:5pt 8pt;font-size:8pt;color:#7f1d1d;margin-bottom:8pt}
.ak-tbl{width:100%;border-collapse:collapse;font-size:8.5pt;margin-bottom:10pt}
.ak-tbl th,.ak-tbl td{border:1pt solid #bbb;padding:3pt 5pt;text-align:left;vertical-align:top}
.ak-tbl th{background:#eee;font-size:7pt;text-transform:uppercase;font-weight:900}
.ak-tbl .c{text-align:center}
.ak-tbl .r{text-align:right}
.ak-type{display:inline-block;padding:1pt 4pt;border:0.6pt solid #999;border-radius:3pt;font-size:6.5pt;font-weight:900;background:#f8fafc}
.sig-row{display:flex;gap:16pt;margin-top:12pt}
.sig-block{flex:1;border-top:1pt solid #333;padding-top:3pt}
.sig-label{font-size:7pt;font-weight:900;text-transform:uppercase;color:#555}
</style></head><body data-density="${layoutPlan.densityTier}" data-mcq-layout="${layoutPlan.mcqLayout}">
<div class="screen-toolbar">
  <div class="screen-toolbar-title">${escapeHtml(cfg.title)} — Official Exam Paper (${cfg.mode === 'staff' ? 'Teacher Key' : 'Student Copy'})</div>
  <div class="screen-toolbar-actions">
    ${buildSmartToolbarControlsHtml(layoutPlan)}
    <button type="button" class="screen-btn-print" onclick="window.print()">🖨 Print / Save PDF</button>
    <button type="button" class="screen-btn-close" onclick="window.close()">✕ Close</button>
  </div>
</div>
${buildSmartAdvisoryBarHtml(layoutPlan)}
<div class="paper-sheet">
<div class="official-hdr">
  <img src="${cfg.logoUrl}" class="hdr-logo" onerror="this.style.display='none'"/>
  <div class="hdr-org">
    <div class="hdr-school">RILLCOD TECHNOLOGIES</div>
    <div class="hdr-brand">Coding, Robotics &amp; STEM Academy · Official Examination Paper</div>
  </div>
  <div class="hdr-type">${examLabel}</div>
</div>
<div class="title-band">
  <div class="exam-title">${escapeHtml(cfg.title)}</div>
  <div class="exam-meta-line">
    ${cfg.subtitle ? `${escapeHtml(cfg.subtitle)} &nbsp;·&nbsp; ` : ''}Time: <strong>${cfg.durationMinutes} min</strong> &nbsp;·&nbsp; Total: <strong>${totalMarks} marks</strong> &nbsp;·&nbsp; ${escapeHtml(cfg.dateStr)}
  </div>
</div>
<div class="stu-box">
  <div class="stu-field"><span class="stu-label">Candidate Full Name</span><div class="stu-line"></div></div>
  <div class="stu-field"><span class="stu-label">Class / Grade</span><div class="stu-line"></div></div>
</div>
${formalInstructionsHtml(cfg, mcq.length > 0, subjective.length > 0 || essay.length > 0)}
${mcqHtml}
${subjectiveHtml}
${essayHtml}
<div class="score-box">
  <div class="score-cell"><span class="score-label">Total Score (/ ${totalMarks})</span><div class="score-space"></div></div>
  <div class="score-cell"><span class="score-label">Examiner Signature &amp; Date</span><div class="score-space"></div></div>
</div>
<div class="page-footer"><span>Rillcod Technologies · Official Examination Paper</span><span>${escapeHtml(cfg.dateStr)}</span></div>
${staffPage}
</div>
</body></html>`;
}

export function openCbtPrintWindow(html: string): void {
  const w = window.open('', '_blank', 'width=900,height=750');
  if (!w) { alert('Pop-up blocked. Please allow pop-ups to print.'); return; }
  w.document.write(html);
  w.document.close();
  w.focus();
  let printed = false;
  const printWhenReady = () => {
    if (printed) return;
    printed = true;
    const doPrint = () => setTimeout(() => w.print(), 250);
    if (w.requestAnimationFrame) w.requestAnimationFrame(doPrint);
    else doPrint();
  };
  if (w.document.readyState === 'complete') {
    printWhenReady();
  } else {
    w.addEventListener('load', printWhenReady, { once: true });
    setTimeout(printWhenReady, 900);
  }
}
