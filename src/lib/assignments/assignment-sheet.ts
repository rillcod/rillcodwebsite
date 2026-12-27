import { escapeHtml } from '@/lib/email/rillcod-transactional-email';

/** Questions about code hold real tags such as <h1>, so everything typed is made safe before it is printed. */
const safe = (value: unknown) => escapeHtml(String(value ?? ''));
const lines = (value: unknown) => safe(String(value ?? '').replace(/\*\*|^#{1,6} /gm, '')).replace(/\n/g, '<br/>');

/** What this work is called for families and learners. */
export function kindOf(assignment: { assignment_type?: string | null }): string {
  const kind = String(assignment.assignment_type || 'assignment').toLowerCase();
  if (kind === 'homework') return 'Home practice';
  return kind.charAt(0).toUpperCase() + kind.slice(1).replace(/_/g, ' ');
}

export const longDate = (value: string) => new Date(value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** The message a teacher shares with parents. */
export function assignmentMessage(assignment: any, origin: string): string {
  const words = String(assignment.instructions ?? '').replace(/\*\*|^#{1,6} /gm, '').trim();
  return [
    `*${kindOf(assignment)}: ${assignment.title}*`,
    assignment.courses?.title ? `Course: ${assignment.courses.title}` : '',
    assignment.due_date ? `Hand in by: *${longDate(assignment.due_date)}*` : '',
    words ? `\nWhat to do:\n${words.length > 200 ? `${words.slice(0, 200).trimEnd()}…` : words}` : '',
    '\nDear parent, please help your child finish this work. They can hand it in online, or take a photo of the page.',
    `\nOpen it here: ${origin}/dashboard/assignments/${assignment.id}`,
    '\n_Rillcod Technologies, www.rillcod.com_',
  ].filter(Boolean).join('\n');
}

/** The work on paper: printed, or sent as a PDF. */
export function assignmentSheetHtml(assignment: any, school: string | null | undefined, origin: string): string {
  const kind = kindOf(assignment);
  const today = new Date().toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' });
  const schoolName = safe(school || 'RILLCOD TECHNOLOGIES');
  const logoUrl = origin + '/logo.png';
  const qs: any[] = Array.isArray(assignment.questions) ? assignment.questions : [];
  const mcqQs  = qs.filter((q: any) => q.options && Array.isArray(q.options) && q.options.length > 0);
  const openQs = qs.filter((q: any) => !q.options || !Array.isArray(q.options) || q.options.length === 0);
  const mcqPts  = mcqQs.reduce((s: number, q: any) => s + (q.points ?? 0), 0);
  const openPts = openQs.reduce((s: number, q: any) => s + (q.points ?? 0), 0);
  const totalPts = mcqPts + openPts || assignment.max_points || 100;
  const lineCount = (q: any) => q.question_type === 'essay' ? 12 : q.question_type === 'fill_blank' ? 4 : 8;

  const renderQ = (q: any, n: number) => {
    const isMCQ = q.options && Array.isArray(q.options) && q.options.length > 0;
    return `<div class="q-block">
      <div class="q-header">
        <span class="q-num">${n}.</span>
        <div class="q-text">${safe(q.question_text)}</div>
        <span class="q-pts">${q.points ?? 1} mark${(q.points ?? 1) !== 1 ? 's' : ''}</span>
      </div>
      ${isMCQ ? `<div class="options">${(q.options as string[]).map((opt: string, oi: number) =>
        `<div class="opt"><span class="bubble">${String.fromCharCode(65 + oi)}</span><span class="opt-text">${safe(opt)}</span></div>`
      ).join('')}</div>`
      : `<div class="ans-block">${Array.from({ length: lineCount(q) }).map(() => '<div class="ans-line"></div>').join('')}</div>`}
    </div>`;
  };

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
<title>${safe(assignment.title)}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Times New Roman', Georgia, serif; background: #fff; color: #000; font-size: 11.5pt; }
  @page { size: A4 portrait; margin: 15mm 18mm 14mm; }

  .official-hdr { display:flex; align-items:center; gap:14pt; padding-bottom:10pt; border-bottom:3pt double #000; margin-bottom:5pt; }
  .hdr-logo { width:52pt; height:52pt; object-fit:contain; flex-shrink:0; }
  .hdr-org { flex:1; text-align:center; }
  .hdr-school { font-size:13pt; font-weight:900; text-transform:uppercase; letter-spacing:1.5px; }
  .hdr-brand  { font-size:8pt; font-weight:700; text-transform:uppercase; letter-spacing:2px; color:#444; margin-top:2pt; }
  .hdr-web    { font-size:7.5pt; color:#888; margin-top:1pt; }
  .hdr-type   { background:#000; color:#fff; padding:5pt 10pt; font-size:7.5pt; font-weight:900; text-transform:uppercase; letter-spacing:2px; align-self:flex-start; margin-top:4pt; }

  .title-band { text-align:center; margin:8pt 0; }
  .asgn-title { font-size:15pt; font-weight:900; text-transform:uppercase; letter-spacing:1px; }
  .asgn-sub   { font-size:9pt; color:#555; margin-top:3pt; }

  .meta-grid  { display:grid; grid-template-columns:repeat(4,1fr); border:1pt solid #000; margin:8pt 0; }
  .meta-cell  { padding:5pt 6pt; border-right:1pt solid #aaa; text-align:center; }
  .meta-cell:last-child { border-right:none; }
  .meta-label { font-size:6.5pt; font-weight:900; text-transform:uppercase; letter-spacing:1px; color:#666; display:block; margin-bottom:2pt; }
  .meta-val   { font-size:10pt; font-weight:700; display:block; }

  .stu-box { display:grid; grid-template-columns:2.5fr 1fr 1fr; border:1.5pt solid #000; margin:8pt 0; }
  .stu-field { padding:6pt 8pt 4pt; border-right:1pt solid #888; }
  .stu-field:last-child { border-right:none; }
  .stu-label { font-size:7pt; font-weight:900; text-transform:uppercase; letter-spacing:1px; color:#555; display:block; margin-bottom:5pt; }
  .stu-line  { border-bottom:1pt solid #333; height:13pt; }

  .instructions { background:#f5f5f5; border:1pt solid #ccc; border-left:4pt solid #000; padding:7pt 10pt; margin:8pt 0 12pt; font-size:9.5pt; line-height:1.6; }
  .instructions b { font-size:8pt; text-transform:uppercase; letter-spacing:1px; }

  .section-hdr { display:flex; align-items:center; gap:8pt; margin:14pt 0 10pt; }
  .s-rule  { flex:1; border-top:1.5pt solid #000; }
  .s-title { font-size:9.5pt; font-weight:900; text-transform:uppercase; letter-spacing:2px; white-space:nowrap; padding:0 8pt; border:1pt solid #000; }
  .s-pts   { font-size:8.5pt; color:#444; font-weight:700; white-space:nowrap; }

  .q-block  { margin-bottom:18pt; page-break-inside:avoid; }
  .q-header { display:flex; gap:8pt; align-items:flex-start; margin-bottom:6pt; }
  .q-num    { font-size:11pt; font-weight:900; min-width:22pt; flex-shrink:0; padding-top:1pt; }
  .q-text   { flex:1; font-size:11.5pt; line-height:1.6; }
  .q-pts    { font-size:8pt; font-weight:700; color:#555; white-space:nowrap; flex-shrink:0; font-style:italic; padding-top:3pt; }

  .options { display:grid; grid-template-columns:1fr 1fr; gap:5pt 20pt; margin:4pt 0 0 30pt; }
  .opt     { display:flex; align-items:flex-start; gap:6pt; font-size:10.5pt; line-height:1.45; padding:2pt 0; }
  .bubble  { display:inline-flex; align-items:center; justify-content:center; width:15pt; height:15pt; border:1.2pt solid #000; border-radius:50%; font-size:8.5pt; font-weight:900; flex-shrink:0; margin-top:0.5pt; }
  .opt-text { flex:1; }

  .ans-block { margin:4pt 0 0 30pt; }
  .ans-line  { border-bottom:0.8pt solid #bbb; height:24pt; margin-bottom:1pt; }

  .score-box { border:1.5pt solid #000; display:flex; margin-top:20pt; page-break-inside:avoid; }
  .score-cell { flex:1; padding:6pt 10pt; border-right:1pt solid #aaa; text-align:center; }
  .score-cell:last-child { border-right:none; }
  .score-label { font-size:7pt; font-weight:900; text-transform:uppercase; letter-spacing:1px; color:#666; display:block; margin-bottom:8pt; }
  .score-space { height:16pt; border-bottom:1pt solid #333; }

  .page-footer { margin-top:14pt; border-top:0.75pt solid #ccc; padding-top:5pt; display:flex; justify-content:space-between; font-size:7.5pt; color:#777; font-style:italic; }

  @media print { body { -webkit-print-color-adjust:exact; print-color-adjust:exact; } .q-block { page-break-inside:avoid; } }
</style>
</head><body><div class="page">

  <div class="official-hdr">
<img src="${logoUrl}" class="hdr-logo" onerror="this.style.display='none'" />
<div class="hdr-org">
  <div class="hdr-school">${schoolName}</div>
  <div class="hdr-brand">Rillcod Technologies · Coding &amp; STEM Academy</div>
  <div class="hdr-web">www.rillcod.com</div>
</div>
<div class="hdr-type">${kind.toUpperCase()}</div>
  </div>

  <div class="title-band">
<div class="asgn-title">${safe(assignment.title)}</div>
${assignment.courses?.title ? `<div class="asgn-sub">${safe([assignment.courses.title, assignment.courses?.programs?.name].filter(Boolean).join(' · '))}</div>` : ''}
  </div>

  <div class="meta-grid">
<div class="meta-cell"><span class="meta-label">Max Points</span><span class="meta-val">${totalPts}</span></div>
<div class="meta-cell"><span class="meta-label">Questions</span><span class="meta-val">${qs.length || '—'}</span></div>
<div class="meta-cell"><span class="meta-label">Due Date</span><span class="meta-val" style="font-size:8.5pt">${assignment.due_date ? new Date(assignment.due_date).toLocaleDateString('en-GB') : '—'}</span></div>
<div class="meta-cell"><span class="meta-label">Date</span><span class="meta-val" style="font-size:8.5pt">${today}</span></div>
  </div>

  <div class="stu-box">
<div class="stu-field"><span class="stu-label">Student Full Name</span><div class="stu-line"></div></div>
<div class="stu-field"><span class="stu-label">Class / Grade</span><div class="stu-line"></div></div>
<div class="stu-field"><span class="stu-label">Score / Marks</span><div class="stu-line"></div></div>
  </div>

  <div class="instructions">
<b>Instructions:</b>&nbsp;
${lines(assignment.instructions || 'Answer all questions carefully.')}
${mcqQs.length > 0 ? ' For objective questions, <strong>circle</strong> the letter of the correct answer.' : ''}
${openQs.length > 0 ? ' Write your answers legibly in the spaces provided.' : ''}
  </div>

  ${mcqQs.length > 0 ? `
  <div class="section-hdr">
<div class="s-rule"></div>
<span class="s-title">Section A — Objective Questions</span>
<span class="s-pts">[${mcqPts} marks]</span>
<div class="s-rule"></div>
  </div>
  ${mcqQs.map((q: any, i: number) => renderQ(q, i + 1)).join('')}` : ''}

  ${openQs.length > 0 ? `
  <div class="section-hdr">
<div class="s-rule"></div>
<span class="s-title">Section B — Theory / Written</span>
<span class="s-pts">[${openPts} marks]</span>
<div class="s-rule"></div>
  </div>
  ${openQs.map((q: any, i: number) => renderQ(q, mcqQs.length + i + 1)).join('')}` : ''}

  ${qs.length === 0 && assignment.description ? `
  <div style="margin-top:16pt">
<p style="font-size:11.5pt; line-height:1.8;">${lines(assignment.description)}</p>
  </div>
  <div class="ans-block" style="margin-top:16pt">
${Array.from({ length: 20 }).map(() => '<div class="ans-line"></div>').join('')}
  </div>` : ''}

  <div class="score-box">
${mcqQs.length > 0 ? `<div class="score-cell"><span class="score-label">Section A Score</span><div class="score-space"></div></div>` : ''}
${openQs.length > 0 ? `<div class="score-cell"><span class="score-label">Section B Score</span><div class="score-space"></div></div>` : ''}
<div class="score-cell"><span class="score-label">Total Score</span><div class="score-space"></div></div>
<div class="score-cell"><span class="score-label">Teacher's Signature</span><div class="score-space"></div></div>
  </div>

  <div class="page-footer">
<span>${schoolName} · ${kind.toUpperCase()} · ${today}</span>
<span>www.rillcod.com</span>
  </div>
</div>
</body></html>`;
}
