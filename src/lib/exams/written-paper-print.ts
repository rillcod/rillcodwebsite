import {
  analyzeExamPaperLayout,
  buildSmartAdvisoryBarHtml,
  buildSmartPaperLayoutCss,
  buildSmartToolbarControlsHtml,
  chooseMcqOptionAlignment,
  type ExamPaperLayoutOptions,
} from './paper-layout-engine';

export type WrittenPaperCopy = 'candidate' | 'teacher';

export type PrintableWrittenExam = {
  id: string;
  title: string;
  description?: string | null;
  duration_minutes?: number | null;
  passing_score?: number | null;
  max_attempts?: number | null;
  courses?: { title?: string | null } | null;
};

export type PrintableWrittenQuestion = {
  id: string;
  question_text: string;
  question_type?: string | null;
  points?: number | null;
  options?: string[] | null;
  correct_answer?: unknown;
  explanation?: string | null;
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function choiceLabel(question: PrintableWrittenQuestion): string {
  const options = Array.isArray(question.options) ? question.options : [];
  const answer = String(question.correct_answer ?? '').trim();
  const numericIndex = /^\d+$/.test(answer) ? Number(answer) : -1;
  const answerIndex = options.findIndex(option => option.trim() === answer);
  const index = answerIndex >= 0 ? answerIndex : numericIndex;
  return index >= 0 && index < options.length ? String.fromCharCode(65 + index) : answer || '—';
}

export function buildWrittenPaperHtml({
  exam,
  questions,
  copy,
  reference,
  generatedAt = new Date(),
  layout,
}: {
  exam: PrintableWrittenExam;
  questions: PrintableWrittenQuestion[];
  copy: WrittenPaperCopy;
  reference: string;
  generatedAt?: Date;
  layout?: ExamPaperLayoutOptions;
}): string {
  const totalPoints = questions.reduce((sum, question) => sum + Math.max(0, Number(question.points ?? 0)), 0);
  const date = generatedAt.toLocaleDateString('en-NG', { year: 'numeric', month: 'long', day: 'numeric' });
  const candidateCopy = copy === 'candidate';

  const classify = (q: PrintableWrittenQuestion): 'objective' | 'subjective' | 'essay' => {
    const t = String(q.question_type ?? '').trim().toLowerCase();
    if (t === 'multiple_choice' || t === 'mcq' || t === 'true_false' || t === 'objective') return 'objective';
    if (t === 'essay' || t === 'long_answer') return 'essay';
    if (t === 'short_answer' || t === 'fill_in_blank' || t === 'fill_blank' || t === 'subjective') return 'subjective';
    const opts = Array.isArray(q.options) ? q.options.filter(o => o.trim()) : [];
    if (opts.length >= 2) return 'objective';
    return Number(q.points ?? 0) >= 8 ? 'essay' : 'subjective';
  };

  const objQs = questions.filter(q => classify(q) === 'objective');
  const subjQs = questions.filter(q => classify(q) === 'subjective');
  const essayQs = questions.filter(q => classify(q) === 'essay');
  const orderedQuestions = [...objQs, ...subjQs, ...essayQs];

  const layoutPlan = analyzeExamPaperLayout(
    orderedQuestions.map((q) => {
      const tier = classify(q);
      return {
        question_text: q.question_text,
        options: Array.isArray(q.options) ? q.options.filter((o) => o.trim()) : [],
        tier,
        theoryLines: tier === 'essay' ? 6 : 3,
      };
    }),
    { targetPages: 2, mcqLayout: 'auto', ...layout },
  );

  const renderWrittenRow = (question: PrintableWrittenQuestion, displayNum: number) => {
    const tier = classify(question);
    const options = tier === 'objective' && Array.isArray(question.options) ? question.options.filter(option => option.trim()) : [];
    const lineCount = tier === 'essay' ? (layoutPlan.densityTier === 'ultra' ? 5 : 6) : 3;
    const optAlign = chooseMcqOptionAlignment(options, {
      inTwoColumns: layoutPlan.useTwoColumns && tier === 'objective',
      forceInline: layoutPlan.forceInlineOptions,
    });
    const optCls = optAlign === 'inline4' ? 'opt-inline4' : optAlign === 'grid2' ? 'opt-grid2' : 'opt-stack';
    const optionRows = options.length
      ? `<ol class="options ${optCls}" type="A">${options.map(option => `<li>${escapeHtml(option)}</li>`).join('')}</ol>`
      : `<div class="response-lines">${Array.from({ length: lineCount }).map(() => '<span></span>').join('')}</div>`;
    return `<section class="question q-block">
      <div class="question-number">${displayNum}.</div>
      <div class="question-body">
        <div class="question-text">${escapeHtml(question.question_text)}</div>
        ${optionRows}
      </div>
      <div class="points">${Math.max(0, Number(question.points ?? 0))} pt${Number(question.points ?? 0) === 1 ? '' : 's'}</div>
    </section>`;
  };

  let runningNum = 1;
  const sectionsHtml: string[] = [];
  if (objQs.length > 0) {
    const pts = objQs.reduce((s, q) => s + Math.max(0, Number(q.points ?? 0)), 0);
    sectionsHtml.push(`<div class="section-hdr"><span>Section A — Objective</span><span>${objQs.length} Q · ${pts} pts</span></div>`);
    const objRows = objQs.map(q => renderWrittenRow(q, runningNum++)).join('');
    sectionsHtml.push(`<div class="${layoutPlan.useTwoColumns ? 'q-columns' : 'q-list-mcq'}">${objRows}</div>`);
  }
  if (subjQs.length > 0) {
    const label = objQs.length > 0 ? 'Section B' : 'Section A';
    const pts = subjQs.reduce((s, q) => s + Math.max(0, Number(q.points ?? 0)), 0);
    sectionsHtml.push(`<div class="section-hdr"><span>${label} — Subjective &amp; Short Answer</span><span>${subjQs.length} Q · ${pts} pts</span></div>`);
    subjQs.forEach(q => sectionsHtml.push(renderWrittenRow(q, runningNum++)));
  }
  if (essayQs.length > 0) {
    const label = objQs.length > 0 && subjQs.length > 0 ? 'Section C' : (objQs.length > 0 || subjQs.length > 0 ? 'Section B' : 'Section A');
    const pts = essayQs.reduce((s, q) => s + Math.max(0, Number(q.points ?? 0)), 0);
    sectionsHtml.push(`<div class="section-hdr"><span>${label} — Essay &amp; Extended Theory</span><span>${essayQs.length} Q · ${pts} pts</span></div>`);
    essayQs.forEach(q => sectionsHtml.push(renderWrittenRow(q, runningNum++)));
  }
  const questionRows = sectionsHtml.join('');

  const markingGuide = candidateCopy ? '' : `<section class="marking-guide">
    <div class="confidential"><strong>Teacher copy · confidential</strong><span>Do not distribute this page to candidates.</span></div>
    <h2>Marking guide</h2>
    <table><thead><tr><th>#</th><th>Type</th><th>Question</th><th>Answer / guide</th><th>Points</th></tr></thead><tbody>
      ${orderedQuestions.map((question, index) => `<tr>
        <td>${index + 1}</td>
        <td><strong>${classify(question).toUpperCase()}</strong></td>
        <td>${escapeHtml(question.question_text.slice(0, 120))}${question.question_text.length > 120 ? '…' : ''}</td>
        <td><strong>${escapeHtml(choiceLabel(question))}</strong>${question.explanation ? `<br><span>${escapeHtml(question.explanation)}</span>` : ''}</td>
        <td>${Math.max(0, Number(question.points ?? 0))}</td>
      </tr>`).join('')}
    </tbody></table>
  </section>`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(exam.title)} — ${candidateCopy ? 'Candidate paper' : 'Teacher copy'}</title>
  <style>
    ${buildSmartPaperLayoutCss(layoutPlan)}
    *{box-sizing:border-box} body{margin:0;padding:0;color:#172033;background:#f1f5f9;font:var(--paper-body-pt,10pt)/var(--paper-lh,1.35) Arial,sans-serif}
    .screen-toolbar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:9px 18px;background:#0f172a;color:#fff;border-bottom:2px solid #2563eb}
    .screen-toolbar-title{font-size:12.5px;font-weight:800}.screen-toolbar-actions{display:flex;flex-wrap:wrap;align-items:center;gap:7px}
    .screen-btn-print{padding:6px 14px;border:none;border-radius:6px;background:#2563eb;color:#fff;font-size:11.5px;font-weight:800;cursor:pointer}
    .screen-btn-close{padding:6px 11px;border:1px solid #334155;border-radius:6px;background:#1e293b;color:#cbd5e1;font-size:11px;font-weight:700;cursor:pointer}
    .paper{max-width:210mm;margin:14px auto 28px;background:#fff;padding:var(--paper-margin-v,9.5mm) var(--paper-margin-h,10mm);box-shadow:0 10px 28px rgba(0,0,0,0.1)}
    .header{display:flex;justify-content:space-between;gap:16px;border-bottom:2.5px solid #2563eb;padding-bottom:7px;break-inside:avoid}
    .brand{font-size:17px;font-weight:900;color:#1d4ed8}.service{color:#475569;font-size:10px}.reference{text-align:right;color:#64748b;font-size:9.5px}
    .title{margin:8px 0 7px;padding:8px 12px;border:1px solid #bfdbfe;border-radius:8px;background:#eff6ff;break-inside:avoid}.title h1{margin:0;color:#1e3a8a;font-size:15px}.title p{margin:3px 0 0;color:#475569;font-size:10.5px}
    .meta{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:7px;break-inside:avoid}.meta div{padding:5px 7px;border:1px solid #e2e8f0;border-radius:6px;text-align:center}.meta small{display:block;color:#64748b;text-transform:uppercase;font-size:8px}.meta strong{font-size:11.5px}
    .identity{display:grid;grid-template-columns:2fr 1fr;gap:12px;margin-bottom:7px;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;break-inside:avoid;font-size:10.5px}.line{display:inline-block;width:68%;border-bottom:1px solid #334155}
    .instructions{margin-bottom:9px;padding:6px 10px;border:1px solid #fde68a;border-radius:6px;background:#fffbeb;break-inside:avoid;font-size:10px}.copy-label{font-weight:800;color:${candidateCopy ? '#1d4ed8' : '#b45309'};text-transform:uppercase}
    .section-hdr{display:flex;justify-content:space-between;align-items:center;margin:9px 0 6px;padding:4px 8px;background:#eff6ff;border-top:2px solid #1e3a8a;font-weight:800;font-size:10px;text-transform:uppercase;letter-spacing:0.6px;color:#1e3a8a;break-after:avoid}
    .q-columns{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:var(--paper-q-gap,4.5pt) var(--paper-col-gap,13pt)}
    .q-columns::before{content:"";position:absolute;top:0;bottom:0;left:50%;border-left:0.75pt solid #cbd5e1;transform:translateX(-50%)}
    .question{display:grid;grid-template-columns:22px 1fr auto;gap:5px;break-inside:avoid;margin-bottom:var(--paper-q-gap,4.5pt);padding:5px 7px;border-left:2.5px solid #93c5fd;background:#f8fafc}
    .q-columns .question{margin-bottom:0;background:#fff;border-left:none;padding:2px 4px}
    .question-number{font-weight:800;color:#1e3a8a;font-size:var(--paper-q-pt,9.2pt)}.question-text{font-size:var(--paper-q-pt,9.2pt);line-height:var(--paper-lh,1.3)}.points{color:#64748b;font-size:8.5px}
    .options{margin:3px 0 0;padding-left:16px;font-size:var(--paper-opt-pt,8.6pt);line-height:var(--paper-lh,1.28)}
    .options.opt-inline4{display:flex;flex-wrap:wrap;gap:2px 14px;padding-left:14px}
    .options.opt-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 14px;padding-left:16px}
    .options.opt-stack{display:flex;flex-direction:column;gap:2px;padding-left:16px}
    .response-lines{display:grid;gap:var(--paper-ans-pt,13pt);margin-top:10px}.response-lines span{border-bottom:1px solid #cbd5e1;height:4px}
    .marking-guide{break-before:page;margin-top:20px}.marking-guide h2{color:#166534}.confidential{display:flex;justify-content:space-between;gap:12px;padding:10px;border:1px solid #fca5a5;background:#fef2f2;color:#991b1b}table{width:100%;border-collapse:collapse}th,td{border:1px solid #dbe3ef;padding:6px;text-align:left;vertical-align:top;font-size:10.5px}th{background:#1e3a8a;color:#fff}
    @media(max-width:600px){.paper{padding:12px;margin:8px}.meta{grid-template-columns:repeat(2,1fr)}.identity{grid-template-columns:1fr}.q-columns{grid-template-columns:1fr}.q-columns::before{display:none}.header{align-items:flex-start}.brand{font-size:16px}}
    @media print{body{background:#fff;padding:0}.screen-toolbar{display:none!important}.paper{max-width:none;margin:0;padding:0;box-shadow:none}@page{size:A4 portrait;margin:var(--paper-margin-v,9.5mm) var(--paper-margin-h,10mm)}}
  </style></head><body data-density="${layoutPlan.densityTier}" data-mcq-layout="${layoutPlan.mcqLayout}">
  <div class="screen-toolbar">
    <div class="screen-toolbar-title">${escapeHtml(exam.title)} — ${candidateCopy ? 'Candidate paper' : 'Teacher copy'}</div>
    <div class="screen-toolbar-actions">
      ${buildSmartToolbarControlsHtml(layoutPlan)}
      <button type="button" class="screen-btn-print" onclick="window.print()">🖨 Print / Save PDF</button>
      <button type="button" class="screen-btn-close" onclick="window.close()">✕ Close</button>
    </div>
  </div>
  ${buildSmartAdvisoryBarHtml(layoutPlan)}
  <main class="paper">
    <header class="header"><div><div class="brand">Rillcod Technologies</div><div class="service">Academic Examination Service</div></div><div class="reference">${escapeHtml(candidateCopy ? 'Candidate paper' : 'Teacher copy')}<br>Ref: ${escapeHtml(reference)}<br>${escapeHtml(date)}</div></header>
    <section class="title"><h1>${escapeHtml(exam.title)}</h1>${exam.description ? `<p>${escapeHtml(exam.description)}</p>` : ''}${exam.courses?.title ? `<p><strong>${escapeHtml(exam.courses.title)}</strong></p>` : ''}</section>
    <section class="meta"><div><small>Duration</small><strong>${Math.max(0, Number(exam.duration_minutes ?? 0))} min</strong></div><div><small>Total points</small><strong>${totalPoints}</strong></div><div><small>Pass mark</small><strong>${Math.max(0, Number(exam.passing_score ?? 0))}%</strong></div><div><small>Questions</small><strong>${questions.length}</strong></div></section>
    <section class="identity"><div>Learner name: <span class="line"></span></div><div>ID / Class: <span class="line"></span></div></section>
    <section class="instructions"><span class="copy-label">${candidateCopy ? 'Candidate copy' : 'Teacher copy'}</span> · Answer all questions clearly. Time allowed: ${Math.max(0, Number(exam.duration_minutes ?? 0))} minutes.</section>
    ${questionRows}${markingGuide}
  </main></body></html>`;
}

export function openWrittenPaperPrint(html: string): boolean {
  const popup = window.open('', '_blank');
  if (!popup) return false;
  popup.opener = null;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.focus();
  window.setTimeout(() => popup.print(), 350);
  return true;
}
