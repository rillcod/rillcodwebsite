import { getWAECGrade } from '@/lib/grading';
import { brandContact } from '@/config/brand';
import {
  formatHostMark,
  formatHostTotalWithPercent,
  hostLearningEvidence,
  hostPapersFromMetrics,
  hostSchoolScoreboard,
  hostSchoolTotal,
} from '@/lib/academic/host-marks';
import { buildBroadsheet } from '@/lib/academic/broadsheet';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { scoreWeightPercent, scoreWeightsFromReportMetrics } from '@/lib/grading-scheme';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { shortClass } from '@/lib/timetable/class-times';
import { printHtml } from '@/lib/print/print-document';

export interface OfficePrintableKpi {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'default' | 'emerald' | 'amber' | 'rose' | 'indigo';
}

export interface OfficePrintableMeta {
  label: string;
  value: string;
}

export interface OfficePrintableConfig {
  title: string;
  subtitle: string;
  orientation?: 'portrait' | 'landscape';
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  orgLogoUrl?: string | null;
  orgName?: string | null;
  instructionHtml?: string | null;
  metaItems?: OfficePrintableMeta[];
  kpis?: OfficePrintableKpi[];
  summaryBlockHtml?: string;
  headers: Array<{ label: string; align?: 'left' | 'center' | 'right'; width?: string }>;
  rowsHtml: string;
  emptyMessage?: string;
  signatories?: Array<{ role: string; name?: string | null }>;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TONES: Record<NonNullable<OfficePrintableKpi['tone']>, { fg: string; bg: string; border: string }> = {
  default: { fg: '#0f172a', bg: '#f8fafc', border: '#cbd5e1' },
  emerald: { fg: '#047857', bg: '#ecfdf5', border: '#a7f3d0' },
  amber: { fg: '#92400e', bg: '#fffbeb', border: '#fde68a' },
  rose: { fg: '#be123c', bg: '#fff1f2', border: '#fecdd3' },
  indigo: { fg: '#3730a3', bg: '#eef2ff', border: '#c7d2fe' },
};

function sheetHtml(config: OfficePrintableConfig, printedOn: string): string {
  const orgName = config.orgName || 'Rillcod Technologies';
  const signatories = config.signatories ?? [
    { role: 'Teacher, signature and date' },
    { role: 'Rillcod office' },
    { role: 'School, signature and stamp' },
  ];
  const meta = (config.metaItems ?? []).filter((m) => m.value?.trim())
    .map((m) => `<div><span class="label">${escapeHtml(m.label)}</span><b>${escapeHtml(m.value)}</b></div>`).join('');
  const kpis = (config.kpis ?? []).map((k) => {
    const tone = TONES[k.tone || 'default'];
    return `<div style="background:${tone.bg};border-color:${tone.border}"><span class="label">${escapeHtml(k.label)}</span><b style="color:${tone.fg}">${escapeHtml(k.value)}</b>${k.sub ? `<span class="label">${escapeHtml(k.sub)}</span>` : ''}</div>`;
  }).join('');
  const heads = config.headers.map((h) => `<th style="text-align:${h.align || 'left'};${h.width ? `width:${h.width}` : ''}">${escapeHtml(h.label)}</th>`).join('');
  const rows = config.rowsHtml.trim() || `<tr><td colspan="${config.headers.length}" class="none">${escapeHtml(config.emptyMessage || 'Nothing to show here.')}</td></tr>`;
  return `<div class="sheet">
    <div class="top">
      <img src="${escapeHtml(config.orgLogoUrl || '/logo.png')}" alt="" class="logo" onerror="this.style.display='none'" />
      <div class="grow"><div class="org">${escapeHtml(orgName)}</div><div class="label">${escapeHtml(brandContact.addressShort)}, ${escapeHtml(brandContact.phoneShort)}, ${escapeHtml(brandContact.email)}</div></div>
      <div class="school">${config.schoolLogoUrl ? `<img src="${escapeHtml(config.schoolLogoUrl)}" alt="" class="logo" onerror="this.style.display='none'" />` : ''}${config.schoolName ? `<div>${escapeHtml(config.schoolName)}</div>` : ''}<div class="label">Printed ${escapeHtml(printedOn)}</div></div>
    </div>
    <h1>${escapeHtml(config.title)}</h1>
    ${config.subtitle ? `<p class="sub">${escapeHtml(config.subtitle)}</p>` : ''}
    ${meta ? `<div class="meta">${meta}</div>` : ''}
    ${kpis ? `<div class="kpis">${kpis}</div>` : ''}
    ${config.summaryBlockHtml || ''}
    ${config.instructionHtml ? `<div class="note">${config.instructionHtml}</div>` : ''}
    <table><thead><tr>${heads}</tr></thead><tbody>${rows}</tbody></table>
    <div class="signs" style="grid-template-columns:repeat(${signatories.length},1fr)">${signatories.map((s) => `<div><div class="who">${s.name ? escapeHtml(s.name) : '&nbsp;'}</div><div class="line"></div><div class="label">${escapeHtml(s.role)}</div></div>`).join('')}</div>
  </div>`;
}

/** Office papers as one document. Each paper starts on a new page. */
export function officePaperHtml(papers: readonly OfficePrintableConfig[]): string {
  const across = papers[0]?.orientation === 'landscape';
  const printedOn = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${across ? 1120 : 800}" />
  <title>${escapeHtml([papers[0]?.title, papers.length === 1 ? papers[0]?.schoolName : ''].filter(Boolean).join(', '))}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4 ${across ? 'landscape' : 'portrait'}; margin: 11mm; }
    body { font: 12.5px/1.4 'Segoe UI', Inter, system-ui, Arial, sans-serif; color: #0f172a; background: #f1f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bar { position: sticky; top: 0; z-index: 9; padding: 12px; text-align: center; background: #fff; border-bottom: 1px solid #cbd5e1; }
    .bar button { min-height: 48px; padding: 0 26px; border: 0; border-radius: 10px; background: #1d4ed8; color: #fff; font: 700 18px system-ui, sans-serif; cursor: pointer; }
    .sheet { max-width: ${across ? '277mm' : '190mm'}; margin: 18px auto; background: #fff; padding: 10mm; }
    .sheet + .sheet { break-before: page; }
    .top { display: flex; align-items: center; gap: 12px; padding-bottom: 8px; border-bottom: 2px solid #1d4ed8; margin-bottom: 10px; }
    .grow { flex: 1; min-width: 0; }
    .logo { width: 46px; height: 46px; object-fit: contain; }
    .org { font-size: 18px; font-weight: 800; }
    .school { text-align: right; font-size: 15px; font-weight: 700; max-width: 45%; }
    .label { display: block; font-size: 11.5px; font-weight: 400; color: #475569; }
    h1 { font-size: 20px; line-height: 1.2; }
    .sub { color: #334155; margin-top: 2px; }
    .meta { display: flex; flex-wrap: wrap; gap: 4px 28px; margin: 8px 0; }
    .kpis { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; margin: 8px 0; }
    .kpis > div { padding: 6px 10px; border: 1px solid; border-radius: 6px; }
    .kpis b { font-size: 18px; line-height: 1.25; }
    .grades { margin: 8px 0; }
    .grades span { display: inline-block; margin-right: 14px; }
    .note { background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 6px 10px; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    thead { display: table-header-group; }
    th { padding: 6px; font-size: 12px; line-height: 1.2; background: #e0e7ff; border: 1px solid #94a3b8; }
    td { padding: 5px 6px; border: 1px solid #cbd5e1; vertical-align: middle; }
    tbody tr { break-inside: avoid; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody tr.group { background: #f1f5f9; break-after: avoid; }
    .group td { padding: 8px 6px 5px; border-top: 2px solid #64748b; }
    .group b { font-size: 15px; margin-right: 8px; }
    .group span { margin-right: 14px; color: #334155; }
    .c { text-align: center; }
    .none { text-align: center; padding: 26px; color: #475569; }
    .signs { display: grid; gap: 24px; margin-top: 22px; text-align: center; break-inside: avoid; }
    .who { min-height: 18px; margin-bottom: 20px; }
    .line { border-bottom: 1.5px solid #0f172a; width: 85%; margin: 0 auto 4px; }
    @media print { body { background: #fff; } .bar { display: none; } .sheet { max-width: none; margin: 0; padding: 0; } }
  </style>
</head>
<body>
  <div class="bar"><button type="button" onclick="window.print()">Print or save as PDF</button></div>
  ${papers.map((paper) => sheetHtml(paper, printedOn)).join('')}
</body>
</html>`;
}

/** Prints an office paper through the one print helper, so a phone that blocks new tabs still prints. */
export function openOfficialOfficePrintable(config: OfficePrintableConfig | readonly OfficePrintableConfig[], win?: Window | null): boolean {
  if (typeof window === 'undefined') return false;
  printHtml(officePaperHtml('title' in config ? [config] : config), { win });
  return true;
}

export interface BroadsheetStudentRow {
  id: string;
  full_name: string;
  student_grade?: string | null;
  class_label?: string | null;
  school_name?: string | null;
  report?: any | null;
}

/** Classes under their own headings, or everyone in one list from A to Z with the class in a column. */
export type SheetLayout = 'grouped' | 'list';
export type SheetLook = { layout?: SheetLayout; /** Say which results are published and which are drafts. Shown unless switched off. */ showStatus?: boolean };

export interface ClassBroadsheet extends SheetLook {
  /** The whole class. Positions and averages are worked out from everyone here. */
  students: BroadsheetStudentRow[];
  /** The learners to list, when not all of them. */
  only?: ReadonlySet<string> | null;
  term?: string | null;
  academicYear?: string | null;
  className?: string | null;
  courseName?: string | null;
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  orgLogoUrl?: string | null;
  orgName?: string | null;
  instructorName?: string | null;
  scoringMode?: 'rillcod_weighted' | 'host_papers';
}

/** One class, or several with each class on its own page. */
export function printClassMasterBroadsheet(classes: ClassBroadsheet | readonly ClassBroadsheet[], win?: Window | null): boolean {
  return openOfficialOfficePrintable(('students' in classes ? [classes] : classes).map(classBroadsheet), win);
}

/** The line above a class when one sheet holds several. */
const groupRow = (span: number, name: string, count: number, scores: readonly number[], about = '') => `<tr class="group"><td colspan="${span}"><b>${escapeHtml(name)}</b>${about ? ` <span>${escapeHtml(about)}</span>` : ''} <span>${count} ${count === 1 ? 'learner' : 'learners'}${scores.length ? `, average ${Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}%` : ''}</span></td></tr>`;

const STATUS = { published: ['Published', '#047857'], draft: ['Draft', '#92400e'], none: ['No result yet', '#475569'] } as const;
export const statusWord = (kind: keyof typeof STATUS) => `<b style="color:${STATUS[kind][1]}">${STATUS[kind][0]}</b>`;

/** Every mark of a class side by side, with positions, the average and how many got each grade. */
export function classBroadsheet(params: ClassBroadsheet): OfficePrintableConfig {
  const autoDetectedHost = params.students.some((s) => !!hostSchoolScoreboard(s.report?.engagement_metrics));
  const isHost = params.scoringMode === 'host_papers' || autoDetectedHost;
  // One Rillcod section can hold several school classes. Each class is kept together, in school order,
  // and a position is a place among children of the same class.
  const gradeOf = (s: BroadsheetStudentRow) => resolveReportClassIdentity({ studentGrade: s.student_grade ?? s.report?.student_grade, sectionClass: s.class_label ?? s.report?.section_class }).classLabel ?? '';
  const byClass = new Map<string, BroadsheetStudentRow[]>();
  for (const s of params.students) byClass.set(gradeOf(s), [...(byClass.get(gradeOf(s)) ?? []), s]);
  const classes = [...byClass].sort(([a], [b]) => Number(!a) - Number(!b) || compareClassNames(a, b));
  const oneGrade = classes.length === 1 ? classes[0][0] : '';
  const inList = params.layout === 'list';
  const showStatus = params.showStatus !== false;
  const rows = classes.flatMap(([, learners]) => learners);
  if (inList) rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
  const classCell = (s: BroadsheetStudentRow) => (inList ? `<td>${escapeHtml(gradeOf(s) || 'Not known')}</td>` : '');

  const hostRowByStudentId = new Map((isHost ? classes : []).flatMap(([, learners]) => buildBroadsheet(
    learners.map((s) => ({ studentId: s.id, studentName: s.full_name, metrics: s.report?.engagement_metrics ?? null })),
  ).rows).map((r) => [r.studentId, r]));

  // Equal scores share a place, and the next place is skipped.
  const rillcodRankById = new Map<string, number>();
  for (const [, learners] of isHost ? [] : classes) {
    const scored = learners.flatMap((s) => {
      const raw = s.report?.overall_score;
      return raw != null && raw !== '' && !Number.isNaN(Number(raw)) ? [{ id: s.id, score: Math.round(Number(raw)) }] : [];
    });
    for (const one of scored) rillcodRankById.set(one.id, 1 + scored.filter((other) => other.score > one.score).length);
  }
  /** Scores of each class, for the line above it. */
  const classScores = new Map<string, number[]>();
  let listedHere = 0;

  const scoredScores: number[] = [];
  const gradeCounts: Record<string, number> = {};
  let publishedCount = 0;
  let draftCount = 0;
  let awaitingPapersCount = 0;
  let listed = 0;

  const rowOf = (s: BroadsheetStudentRow): string => {
      const show = !params.only || params.only.has(s.id);
      if (show) { listed += 1; listedHere += 1; }
      const keep = (score: number) => { scoredScores.push(score); classScores.set(gradeOf(s), [...(classScores.get(gradeOf(s)) ?? []), score]); };
      const r = s.report;
      const em = r?.engagement_metrics ?? {};

      if (r?.is_published) publishedCount++;
      else if (r) draftCount++;

      if (isHost) {
        const hb = hostRowByStudentId.get(s.id);
        const papers = hb?.papers ?? hostPapersFromMetrics(em);
        const partTotal = hostSchoolTotal(papers);
        const complete = Boolean(hb?.complete);
        const totalMark = hb?.total ?? (complete ? partTotal : null);
        const overallNum =
          totalMark?.percent ??
          (complete && r?.overall_score != null && !Number.isNaN(Number(r.overall_score))
            ? Math.round(Number(r.overall_score))
            : null);
        const waec = overallNum != null ? getWAECGrade(overallNum) : null;
        const gradeCode = complete ? (hb?.grade || r?.overall_grade || waec?.code || '—') : '—';

        if (complete && overallNum != null) {
          keep(overallNum);
          gradeCounts[gradeCode] = (gradeCounts[gradeCode] || 0) + 1;
        } else if (partTotal) {
          awaitingPapersCount++;
        }

        const learning = r ? hostLearningEvidence(r) : null;
        const taughtVals = learning
          ? [learning.classwork, learning.practical, learning.assignments, learning.attendance].filter(
              (v): v is number => v !== null,
            )
          : [];
        const taughtAvg =
          taughtVals.length > 0
            ? `${Math.round(taughtVals.reduce((a, b) => a + b, 0) / taughtVals.length)}%`
            : '—';

        const statusBadge = !complete && partTotal && !r?.is_published
          ? `<b style="color:#92400e">${3 - (hb?.missing.length ?? 0)} of 3 papers</b>`
          : statusWord(r?.is_published ? 'published' : r ? 'draft' : 'none');

        const pos = hb?.position;
        return !show ? '' : `
        <tr>
          <td class="c">${listedHere}</td>
          <td>
            <b>${escapeHtml(s.full_name)}</b>
          </td>${classCell(s)}
          <td class="c">${escapeHtml(formatHostMark(papers.first_test))}</td>
          <td class="c">${escapeHtml(formatHostMark(papers.second_test))}</td>
          <td class="c">${escapeHtml(formatHostMark(papers.examination))}</td>
          <td class="c" style="font-weight:800">${
            totalMark
              ? escapeHtml(formatHostTotalWithPercent(totalMark))
              : partTotal
                ? `<span style="color:#92400e;">${escapeHtml(formatHostTotalWithPercent(partTotal))} (part)</span>`
                : '—'
          }</td>
          <td class="c">${escapeHtml(taughtAvg)}</td>
          <td class="c" style="font-weight:800">${escapeHtml(gradeCode)}</td>
          <td class="c" style="font-weight:800">${pos ?? '—'}</td>
          ${showStatus ? `<td class="c">${statusBadge}</td>` : ''}
        </tr>`;
      }

      const overallNum =
        r?.overall_score != null && r.overall_score !== '' && !Number.isNaN(Number(r.overall_score))
          ? Math.round(Number(r.overall_score))
          : null;
      const waec = overallNum != null ? getWAECGrade(overallNum) : null;
      const gradeCode = r?.overall_grade || waec?.code || '—';
      if (overallNum != null) {
        keep(overallNum);
        gradeCounts[gradeCode] = (gradeCounts[gradeCode] || 0) + 1;
      }

      const statusBadge = statusWord(r?.is_published ? 'published' : r ? 'draft' : 'none');

      const theory = r?.theory_score ?? '—';
      const classwork = em.classwork_score ?? '—';
      const practical = r?.practical_score ?? '—';
      const assignments = r?.attendance_score ?? '—';
      const attendance = r?.participation_score ?? '—';
      const assessment = em.assessment_score ?? '—';
      const pos = rillcodRankById.get(s.id);

      return !show ? '' : `
      <tr>
        <td class="c">${listedHere}</td>
        <td>
          <b>${escapeHtml(s.full_name)}</b>
        </td>${classCell(s)}
        <td class="c">${escapeHtml(theory)}</td>
        <td class="c">${escapeHtml(classwork)}</td>
        <td class="c">${escapeHtml(practical)}</td>
        <td class="c">${escapeHtml(assignments)}</td>
        <td class="c">${escapeHtml(attendance)}</td>
        <td class="c">${escapeHtml(assessment)}</td>
        <td class="c" style="font-weight:800">${overallNum != null ? `${overallNum}%` : '—'}</td>
        <td class="c" style="font-weight:800">${escapeHtml(gradeCode)}</td>
        <td class="c" style="font-weight:800">${pos ?? '—'}</td>
        ${showStatus ? `<td class="c">${statusBadge}</td>` : ''}
      </tr>`;
  };
  const rowsHtml = inList ? rows.map(rowOf).join('') : classes.map(([name, learners]) => {
    listedHere = 0;
    const body = learners.map(rowOf).join('');
    if (classes.length === 1 || !listedHere) return body;
    const scores = classScores.get(name) ?? [];
    return groupRow((isHost ? 9 : 11) + Number(showStatus), name || 'Class not known', learners.length, scores) + body;
  }).join('');

  const avgScore =
    scoredScores.length > 0
      ? Math.round(scoredScores.reduce((a, b) => a + b, 0) / scoredScores.length)
      : null;
  const maxScore = scoredScores.length > 0 ? Math.max(...scoredScores) : null;
  const passCount = scoredScores.filter((v) => v >= 50).length;
  const passRate = scoredScores.length > 0 ? Math.round((passCount / scoredScores.length) * 100) : null;
  const noResult = rows.length - publishedCount - draftCount;
  const part = listed < rows.length;

  // Each report keeps the marks split it was worked out with. The heading shows it only when they all agree.
  const splits = rows.filter((s) => s.report).map((s) => scoreWeightsFromReportMetrics(s.report.engagement_metrics));
  const outOf = (key: keyof (typeof splits)[number]) => {
    const shares = new Set(splits.map((split) => scoreWeightPercent(split, key)));
    return shares.size === 1 ? ` (${[...shares][0]}%)` : '';
  };
  const mark = (label: string, width = '78px') => ({ label, align: 'center' as const, width });

  return {
    title: 'Class broadsheet',
    subtitle: [classes.length > 1 ? (inList ? 'Position is the place in the learner’s own class.' : 'Each class is ranked on its own.') : '', part ? `${listed} of ${rows.length} learners listed. Positions and averages count everyone in the class.` : ''].filter(Boolean).join(' '),
    orientation: 'landscape',
    schoolName: params.schoolName,
    schoolLogoUrl: params.schoolLogoUrl,
    orgLogoUrl: params.orgLogoUrl,
    orgName: params.orgName,
    metaItems: [
      { label: classes.length > 1 ? 'Classes' : 'Class', value: classes.length > 1 ? classes.map(([name]) => name).filter(Boolean).join(', ') : oneGrade },
      { label: 'Section', value: params.className || '' },
      { label: 'Course', value: params.courseName || '' },
      { label: 'Term', value: [params.term, params.academicYear].filter(Boolean).join(' ') },
      { label: 'Teacher', value: params.instructorName || '' },
    ],
    kpis: [
      { label: 'Learners', value: rows.length, sub: !showStatus ? undefined : `${publishedCount} published, ${draftCount} ${draftCount === 1 ? 'draft' : 'drafts'}` },
      { label: classes.length > 1 ? 'Average of all' : 'Class average', value: avgScore != null ? `${avgScore}%` : '—', sub: `${scoredScores.length} with a full score`, tone: 'indigo' },
      { label: 'Highest', value: maxScore != null ? `${maxScore}%` : '—', tone: 'emerald' },
      { label: '50% or more', value: passRate != null ? `${passRate}%` : '—', sub: `${passCount} of ${scoredScores.length}`, tone: 'emerald' },
      ...(awaitingPapersCount > 0 ? [{ label: 'Papers not complete', value: awaitingPapersCount, tone: 'amber' as const }] : []),
      ...(noResult > 0 ? [{ label: 'No result yet', value: noResult, tone: 'rose' as const }] : []),
    ],
    summaryBlockHtml: gradeLine(gradeCounts),
    headers: [
      mark('No.', '38px'),
      { label: 'Learner' },
      ...(inList ? [{ label: 'Class', width: '76px' }] : []),
      ...(isHost
        ? [mark('First Test'), mark('Second Test'), mark('Examination', '92px'), mark('School Paper Total', '118px'), mark('Class work average', '92px')]
        : [mark(`Examination${outOf('theory')}`, '92px'), mark(`Classwork${outOf('classwork')}`, '82px'), mark(`Practical${outOf('practical')}`), mark(`Assignments${outOf('assignments')}`, '92px'), mark(`Attendance${outOf('attendance')}`, '86px'), mark(`Test${outOf('assessment')}`), mark('Total')]),
      mark('Grade', '56px'),
      mark('Position', '66px'),
      ...(showStatus ? [mark('Result', '96px')] : []),
    ],
    rowsHtml,
    signatories: [
      { role: 'Teacher, signature and date', name: params.instructorName },
      { role: 'Rillcod office' },
      { role: 'Head of school, signature and stamp' },
    ],
  };
}

const gradeLine = (counts: Record<string, number>) => {
  const list = Object.entries(counts).sort(([a], [b]) => a.localeCompare(b));
  return list.length ? `<p class="grades"><b>Grades:</b> ${list.map(([code, n]) => `<span><b>${escapeHtml(code)}</b> ${n}</span>`).join('')}</p>` : '';
};

export type SummaryLine = { name: string; /** The school class, such as Basic 5. */ grade_class: string; /** The Rillcod class. */ section: string; schoolName: string; course: string; score: string; percent: number | null; grade: string | null; status: 'published' | 'draft' | 'none'; code: string | null };

/** One line for each result: the short sheet for a file or a head teacher. */
export function resultsSummary({ lines, term, preparedBy, orgLogoUrl, orgName, layout = 'grouped', showStatus = true }: SheetLook & { lines: readonly SummaryLine[]; term: string; preparedBy?: string | null; orgLogoUrl?: string | null; orgName?: string | null }): OfficePrintableConfig {
  const one = (pick: (line: SummaryLine) => string) => { const all = new Set(lines.map(pick)); return all.size === 1 ? [...all][0] : ''; };
  const school = one((l) => l.schoolName), level = one((l) => l.grade_class), section = one((l) => l.section), course = one((l) => l.course);
  const showCourse = !course && lines.some((l) => l.course && !l.section.toLowerCase().includes(l.course.toLowerCase()));
  // Learners of one class stay together under a line that names the class, its section and its school.
  const groups = new Map<string, SummaryLine[]>();
  for (const l of lines) { const id = [l.schoolName, l.section, l.grade_class].join('|'); groups.set(id, [...(groups.get(id) ?? []), l]); }
  const ordered = [...groups.values()].sort(([a], [b]) => a.schoolName.localeCompare(b.schoolName) || compareClassNames(a.grade_class || a.section, b.grade_class || b.section) || a.section.localeCompare(b.section));
  const inList = layout === 'list';
  const place = (l: SummaryLine) => [section ? '' : school ? shortClass(l.section) : l.section, school ? '' : l.schoolName].filter(Boolean).join(', ');
  const showPlace = inList && (!section || !school);
  const span = 5 + Number(showCourse) + Number(showStatus);
  const line = (l: SummaryLine, i: number) => `<tr><td class="c">${i + 1}</td><td><b>${escapeHtml(l.name)}</b></td>${inList ? `<td>${escapeHtml(l.grade_class || 'Not known')}</td>` : ''}${showPlace ? `<td>${escapeHtml(place(l))}</td>` : ''}${showCourse ? `<td>${escapeHtml(l.course)}</td>` : ''}<td class="c"><b>${escapeHtml(l.score)}</b></td><td class="c"><b>${escapeHtml(l.grade ?? '—')}</b></td>${showStatus ? `<td class="c">${statusWord(l.status)}</td>` : ''}<td style="white-space:nowrap">${escapeHtml(l.code ?? '')}</td></tr>`;
  const scores = lines.flatMap((l) => (l.percent == null ? [] : [l.percent]));
  const counts: Record<string, number> = {};
  for (const l of lines) if (l.grade) counts[l.grade] = (counts[l.grade] ?? 0) + 1;
  const of = (status: SummaryLine['status']) => lines.filter((l) => l.status === status).length;
  const high = scores.filter((n) => n >= 50).length;
  return {
    title: 'Results summary',
    subtitle: '',
    orientation: showPlace ? 'landscape' : 'portrait',
    schoolName: school, orgLogoUrl, orgName,
    metaItems: [{ label: 'Term', value: term }, { label: 'Class', value: level }, { label: 'Section', value: section }, { label: 'Course', value: course }],
    kpis: [
      { label: 'Results', value: of('published') + of('draft'), sub: !showStatus ? undefined : `${of('published')} published, ${of('draft')} ${of('draft') === 1 ? 'draft' : 'drafts'}` },
      { label: 'Average', value: scores.length ? `${Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}%` : '—', tone: 'indigo' },
      { label: '50% or more', value: scores.length ? `${Math.round((high / scores.length) * 100)}%` : '—', sub: `${high} of ${scores.length}`, tone: 'emerald' },
      ...(of('none') ? [{ label: 'No result yet', value: of('none'), tone: 'rose' as const }] : []),
    ],
    summaryBlockHtml: gradeLine(counts),
    headers: [
      { label: 'No.', align: 'center', width: '36px' }, { label: 'Learner' },
      ...(inList ? [{ label: 'Class', width: '66px' }] : []),
      ...(showPlace ? [{ label: 'Section', width: '24%' }] : []),
      ...(showCourse ? [{ label: 'Course', width: showPlace ? '15%' : '24%' }] : []),
      { label: 'Score', align: 'center', width: '62px' }, { label: 'Grade', align: 'center', width: '52px' },
      ...(showStatus ? [{ label: 'Result', align: 'center' as const, width: '92px' }] : []), { label: 'RC code', width: '104px' },
    ],
    rowsHtml: inList
      ? [...lines].sort((x, y) => x.name.localeCompare(y.name)).map(line).join('')
      : ordered.map((group) => (ordered.length === 1 ? '' : groupRow(span, group[0].grade_class || 'Class not known', group.length, group.flatMap((l) => (l.percent == null ? [] : [l.percent])), [section ? '' : `Section: ${school ? shortClass(group[0].section) : group[0].section}`, school ? '' : group[0].schoolName].filter(Boolean).join(', '))) + group.map(line).join('')).join(''),
    signatories: [
      { role: 'Prepared by, signature and date', name: preparedBy },
      { role: 'Rillcod office' },
      { role: 'Head of school, signature and stamp' },
    ],
  };
}

/**
 * Prints an empty mark sheet (A4 across)
 * so teachers can record scores on paper in the classroom or exam hall and enter or upload them later.
 */
export interface BlankMarkSheetPaperScheme {
  scope?: 'three_papers' | 'one_test_exam' | 'exam_only' | 'one_test_only' | 'auto';
  firstTestMax?: number;
  secondTestMax?: number;
  examMax?: number;
}

export function printBlankClassMarkSheet(params: {
  students: Array<{ id: string; full_name: string; grade?: string | null; section_class?: string | null }>;
  className?: string | null;
  courseName?: string | null;
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  term?: string | null;
  academicYear?: string | null;
  instructorName?: string | null;
  scoringMode?: 'rillcod_weighted' | 'host_papers';
  paperScheme?: BlankMarkSheetPaperScheme | null;
}): boolean {
  const scope = params.paperScheme?.scope ?? 'three_papers';
  const isExamOnly = scope === 'exam_only';
  const isOneTestOnly = scope === 'one_test_only';
  const isOneTestExam = scope === 'one_test_exam';
  const firstTestMax = Math.max(1, Math.min(100, Math.round(params.paperScheme?.firstTestMax ?? (isOneTestExam ? 30 : 20))));
  const secondTestMax = Math.max(1, Math.min(100, Math.round(params.paperScheme?.secondTestMax ?? 20)));
  const examMax = Math.max(1, Math.min(100, Math.round(params.paperScheme?.examMax ?? (isExamOnly ? 100 : isOneTestExam ? 70 : 60))));
  const paperTotalMax = isExamOnly
    ? examMax
    : isOneTestOnly
      ? firstTestMax
      : isOneTestExam
        ? firstTestMax + examMax
        : firstTestMax + secondTestMax + examMax;

  const schemeLabel = isExamOnly
    ? `Exam Only (/${examMax})`
    : isOneTestOnly
      ? `Test Only (/${firstTestMax})`
      : isOneTestExam
        ? `Test (/${firstTestMax}) + Exam (/${examMax}) = /${paperTotalMax}`
        : `1st Test (/${firstTestMax}) · 2nd Test (/${secondTestMax}) · Exam (/${examMax}) = /${paperTotalMax}`;

  const coreHeaders: Array<{ label: string; align?: 'left' | 'center' | 'right'; width?: string }> = isExamOnly
    ? [
        { label: `Examination (/${examMax})`, align: 'center', width: '96px' },
        { label: 'Grade', align: 'center', width: '54px' },
      ]
    : isOneTestOnly
      ? [
          { label: `Test / CA (/${firstTestMax})`, align: 'center', width: '96px' },
          { label: 'Grade', align: 'center', width: '54px' },
        ]
      : isOneTestExam
      ? [
          { label: `Test / CA (/${firstTestMax})`, align: 'center', width: '86px' },
          { label: `Exam (/${examMax})`, align: 'center', width: '84px' },
          { label: `Total (/${paperTotalMax})`, align: 'center', width: '80px' },
          { label: 'Grade', align: 'center', width: '52px' },
        ]
      : [
          { label: `1st Test (/${firstTestMax})`, align: 'center', width: '76px' },
          { label: `2nd Test (/${secondTestMax})`, align: 'center', width: '76px' },
          { label: `Exam (/${examMax})`, align: 'center', width: '74px' },
          { label: `Total (/${paperTotalMax})`, align: 'center', width: '74px' },
          { label: 'Grade', align: 'center', width: '48px' },
        ];

  const qualifierHeaders: Array<{ label: string; align?: 'left' | 'center' | 'right'; width?: string }> = [
    { label: 'Classwork %', align: 'center', width: '68px' },
    { label: 'Practical %', align: 'center', width: '66px' },
    { label: 'Assign. %', align: 'center', width: '64px' },
    { label: 'Attend. %', align: 'center', width: '64px' },
    { label: 'Remark' },
  ];

  const headers: Array<{ label: string; align?: 'left' | 'center' | 'right'; width?: string }> = [
    { label: 'No.', align: 'center', width: '38px' },
    { label: 'Learner', width: '190px' },
    { label: 'Class', align: 'center', width: '62px' },
    ...coreHeaders,
    ...qualifierHeaders,
  ];

  const blankCellCount = coreHeaders.length + qualifierHeaders.length;
  const blankCellsHtml = Array.from({ length: blankCellCount }, () => '<td>&nbsp;</td>').join('');

  const classOf = (s: (typeof params.students)[number]) => { const own = resolveReportClassIdentity({ studentGrade: s.grade, sectionClass: s.section_class || params.className }); return own.classLabel || own.combinedLabel; };
  const rowsHtml = [...params.students].sort((a, b) => compareClassNames(classOf(a), classOf(b)))
    .map((s, idx) => {
      const clsIdentity = resolveReportClassIdentity({
        studentGrade: s.grade,
        sectionClass: s.section_class || params.className,
      });
      return `
      <tr>
        <td class="c" style="height:32px">${idx + 1}</td>
        <td><b>${escapeHtml(s.full_name)}</b></td>
        <td class="c">${escapeHtml(clsIdentity.classLabel || clsIdentity.combinedLabel)}</td>
        ${blankCellsHtml}
      </tr>`;
    })
    .join('');

  return openOfficialOfficePrintable({
    title: 'Empty mark sheet',
    subtitle: '',
    orientation: 'landscape',
    schoolName: params.schoolName,
    schoolLogoUrl: params.schoolLogoUrl,
    instructionHtml: 'Write the marks each learner got. Leave a column empty if your school does not use it. Class work, practical, assignments and attendance are out of 100.',
    metaItems: [
      { label: 'Class', value: params.className || '' },
      { label: 'Course', value: params.courseName || '' },
      { label: 'Term', value: [params.term, params.academicYear].filter(Boolean).join(' ') },
      { label: 'Marks', value: schemeLabel },
      { label: 'Teacher', value: params.instructorName || '' },
      { label: 'Learners', value: String(params.students.length) },
    ],
    headers,
    rowsHtml,
    signatories: [
      { role: 'Teacher, signature and date', name: params.instructorName },
      { role: 'Class teacher, signature and date' },
      { role: 'School, signature and stamp' },
    ],
  });
}

export interface ParsedMarkSheetEntry {
  studentId: string;
  studentName: string;
  first_test_earned?: number;
  second_test_earned?: number;
  examination_earned?: number;
  theory_score?: number;
  classwork_score?: number;
  practical_score?: number;
  participation_score?: number;
  attendance_score?: number;
  assessment_score?: number;
  key_strengths?: string;
}

/**
 * Parses text extracted from an uploaded .PDF or .TXT score sheet and matches rows
 * against the active class roster by student name.
 * Supports lines like:
 *   "1. Adaobi Okafor | 85 | 90 | 88 | 92 | 95 | 84 | Strong logic and debugging"
 *   "Adaobi Okafor: 85, 90, 88, 92, 95, 84"
 *   "Adaobi Okafor 88" (single overall score applied across unset components)
 */
export function parseMarkSheetTextForRoster(
  rawText: string,
  roster: Array<{ id: string; full_name: string }>,
): ParsedMarkSheetEntry[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 2);

  const normalizeName = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const matchedByStudent = new Map<string, ParsedMarkSheetEntry>();

  for (const student of roster) {
    const normFull = normalizeName(student.full_name || '');
    if (!normFull) continue;
    const tokens = normFull.split(' ').filter((t) => t.length >= 2);
    if (tokens.length === 0) continue;

    // Find a line that contains either the full normalized name or at least first + last name tokens
    const matchingLine = lines.find((line) => {
      const normLine = normalizeName(line);
      if (normLine.includes(normFull)) return true;
      if (tokens.length >= 2) {
        return tokens.every((tok) => normLine.includes(tok));
      }
      return false;
    });

    if (!matchingLine) continue;

    // Strip leading serial number like "1." or "01)" or "1 -"
    const withoutSerial = matchingLine.replace(/^\s*\d+[\.\)\-\s]+/, '');
    // Extract all valid 0-100 numbers in the line after the student's name
    const numbers = Array.from(withoutSerial.matchAll(/\b(100|[1-9]?\d(?:\.\d+)?)\b/g))
      .map((m) => Math.round(Number(m[1])))
      .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 100);

    if (numbers.length === 0) continue;

    // Extract any trailing text remark (words after the last number)
    const lastNumMatch = Array.from(withoutSerial.matchAll(/\b(100|[1-9]?\d(?:\.\d+)?)\b/g)).pop();
    let remarkText = '';
    if (lastNumMatch && lastNumMatch.index != null) {
      const tail = withoutSerial
        .slice(lastNumMatch.index + lastNumMatch[0].length)
        .replace(/^[\s\|,;:\-–%]+/, '')
        .trim();
      if (tail.length >= 8 && /[a-zA-Z]{3,}/.test(tail)) {
        remarkText = tail;
      }
    }

    const entry: ParsedMarkSheetEntry = {
      studentId: student.id,
      studentName: student.full_name,
    };

    if (numbers.length >= 6) {
      entry.theory_score = numbers[0];
      entry.classwork_score = numbers[1];
      entry.practical_score = numbers[2];
      entry.participation_score = numbers[3];
      entry.attendance_score = numbers[4];
      entry.assessment_score = numbers[5];
    } else if (numbers.length === 4) {
      // Examination, Practical, Attendance, Assignments
      entry.theory_score = numbers[0];
      entry.practical_score = numbers[1];
      entry.participation_score = numbers[2];
      entry.attendance_score = numbers[3];
    } else if (numbers.length === 3) {
      if (numbers[0] <= 20 && numbers[1] <= 20 && numbers[2] <= 60) {
        // School paper format: 1st Test (/20) · 2nd Test (/20) · Exam (/60)
        entry.first_test_earned = numbers[0];
        entry.second_test_earned = numbers[1];
        entry.examination_earned = numbers[2];
        entry.assessment_score = Math.round(((numbers[0] + numbers[1]) / 40) * 100);
        entry.theory_score = Math.round((numbers[2] / 60) * 100);
      } else {
        entry.classwork_score = numbers[0];
        entry.assessment_score = numbers[1];
        entry.theory_score = numbers[2];
      }
    } else if (numbers.length === 2) {
      if (numbers[0] <= 20 && numbers[1] <= 60) {
        // 1st Test (/20) + Exam (/60)
        entry.first_test_earned = numbers[0];
        entry.examination_earned = numbers[1];
        entry.assessment_score = Math.round((numbers[0] / 20) * 100);
        entry.theory_score = Math.round((numbers[1] / 60) * 100);
      } else {
        // Test % + Exam %
        entry.assessment_score = numbers[0];
        entry.theory_score = numbers[1];
      }
    } else if (numbers.length === 1) {
      // Single score = Examination-only record (never invent fake Classwork/Practical/Attendance!)
      entry.theory_score = numbers[0];
    }

    if (remarkText) {
      entry.key_strengths = remarkText;
    }

    matchedByStudent.set(student.id, entry);
  }

  return Array.from(matchedByStudent.values());
}

