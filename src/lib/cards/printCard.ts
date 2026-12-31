// Shared card print utilities — single source of truth for card config + HTML generation.
// Used by the card studio, the learner list and bulk register.

import { printInFrame } from '@/lib/print/print-document';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { buildCardConfig, DEFAULT_TYPO } from './card-config';
import { compareClassNames, compareSectionNames } from '@/lib/cards/exportRoster';
import { qrDataUrls } from '@/lib/cards/qr';
import { HD_QR_PRINT_PX } from '@/lib/qr/hd-qr';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { normalizeRillcodTempPassword } from '@/lib/utils/password';

export interface CardFieldConfig {
  key: string;
  visible: boolean;
  label?: string;
}

export interface CardTypoStyle {
  /** Such as 2.5mm. */
  fontSize?: string;
  fontWeight?: string;
  color?: string;
  fontFamily?: string;
}

export interface CardConfig {
  accentColor: string;
  headerStyle: 'band' | 'border' | 'minimal';
  orgName: string;
  orgWebsite: string;
  cardLabel: string;
  footerLeft: string;
  footerRight: string;
  bgColor?: string;
  showLogo?: boolean;
  showPhotoSlot?: boolean;
  /** Show the header badge (default true). */
  showCardLabel?: boolean;
  /** What the header badge shows: the card label, the holder's class, or custom text. */
  badgeMode?: 'class' | 'label' | 'custom';
  badgeText?: string;
  cornerRadius?: 'sharp' | 'rounded' | 'pill';
  /** CR80 dimensions from Card Studio (e.g. '54mm' × '85.6mm'). */
  width?: string;
  height?: string;
  /** QR size regulator from Card Studio (0.85 = compact, 1 = standard, 1.35 = large). */
  qrScale?: number;
  /** Logo + header size regulators (1 = default). */
  logoScale?: number;
  headerScale?: number;
  /** The RC code under the QR, and the line saying how to check the card. */
  codeScale?: number;
  showCode?: boolean;
  checkNote?: string;
  showCheckNote?: boolean;
  /** Sizes, weights, colours and letters chosen in Card Studio. */
  typo?: Record<string, CardTypoStyle>;
  fields: CardFieldConfig[];
}

/** Color chosen in the Card Studio typography panel, with a safe fallback. */
export function typoColor(cfg: CardConfig, key: string, fallback: string): string {
  return cfg.typo?.[key]?.color || fallback;
}

export function cardRadiusPx(cfg: CardConfig): number {
  return cfg.cornerRadius === 'pill' ? 24 : cfg.cornerRadius === 'rounded' ? 12 : 0;
}

export interface CardHolder {
  id: string;
  full_name: string;
  email?: string | null;
  school_name?: string | null;
  /** Canonical grade level (JSS 1, Basic 5 …) — separate from section/cohort. */
  grade?: string | null;
  /** Section / cohort label — separate from grade level. */
  section_class?: string | null;
  card_number?: string | null;
  expires_at?: string | null;
  verification_code?: string | null;
  /** The RC-XXXXXXXX code to print/encode. Defaults to the deterministic student code. */
  card_code?: string | null;
  avatar_url?: string | null;
  programme?: string | null;
  /** Actual temp password to print (login slips); omitted → "Set on first login". */
  temp_password?: string | null;
  /** e.g. Student / Teacher / Parent — shown under the name when provided. */
  role_label?: string | null;
  /** Small accent badge (e.g. "3 children", class name) for manage prints. */
  badge?: string | null;
}

const FALLBACK_CONFIG: CardConfig = {
  accentColor: '#1A3A8F',
  headerStyle: 'band',
  orgName: 'RILLCOD TECHNOLOGIES',
  orgWebsite: 'www.rillcod.com',
  cardLabel: 'Student Access Card',
  footerLeft: '',
  footerRight: 'Student ID',
  bgColor: '#ffffff',
  showLogo: true,
  fields: [],
};

export async function fetchCardConfig(type = 'student'): Promise<CardConfig> {
  try {
    const res = await fetch(`/api/admin/settings?type=${type}`, { cache: 'no-store' });
    if (!res.ok) return FALLBACK_CONFIG;
    const data = await res.json();
    const kind = type === 'parent' || type === 'teacher' ? type : 'student';
    return buildCardConfig(data.config, kind) as unknown as CardConfig;
  } catch {
    return FALLBACK_CONFIG;
  }
}

/** One writing style from the design, as CSS. Only plain values pass. */
export function typoCss(cfg: CardConfig, key: keyof typeof DEFAULT_TYPO, scale = 1): string {
  const usual = DEFAULT_TYPO[key];
  const own = cfg.typo?.[key] ?? {};
  const size = mmOf(own.fontSize, mmOf(usual.fontSize, 2)) * scale;
  const weight = /^\d{3}$/.test(own.fontWeight ?? '') ? own.fontWeight : usual.fontWeight;
  const family = (own.fontFamily ?? usual.fontFamily) === 'mono' ? 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace' : 'inherit';
  return `font-size:${Math.min(8, Math.max(1, size)).toFixed(2)}mm;font-weight:${weight};font-family:${family};`;
}

export function fieldVisible(cfg: CardConfig, key: string): boolean {
  if (!cfg.fields || cfg.fields.length === 0) return true;
  return cfg.fields.find(f => f.key === key)?.visible ?? false;
}

export function fieldLabel(cfg: CardConfig, key: string, fallback: string): string {
  return cfg.fields.find(f => f.key === key)?.label || fallback;
}

export function holderCode(id: string): string {
  return accessCardCodeForStudent(id);
}

/** Canonical class/grade shown on cards (`className` field). */
export function holderGradeLevel(h: CardHolder): string | null {
  const { classLabel } = resolveReportClassIdentity({
    studentGrade: h.grade ?? null,
    sectionClass: h.section_class ?? null,
  });
  return classLabel || null;
}

/** Section / cohort shown on cards (`section` field — omitted when identical to grade). */
export function holderSection(h: CardHolder): string | null {
  const { sectionLabel } = resolveReportClassIdentity({
    studentGrade: h.grade ?? null,
    sectionClass: h.section_class ?? null,
  });
  return sectionLabel || null;
}

/** Full URL encoded in the card QR (result-check). */
export function cardVerifyUrl(originUrl: string, holder: CardHolder): string {
  const origin = originUrl.replace(/\/$/, '');
  const code = holder.card_code || holderCode(holder.id);
  return `${origin}/result-check/${encodeURIComponent(code)}?via=qr`;
}

/** One card on its own sheet, the same card as in a class print. */
export function buildSingleCardHtml(holder: CardHolder, cfg: CardConfig, originUrl: string): Promise<string> {
  return buildBulkPrintHtml([holder], cfg, originUrl, { fixedSize: true, large: true, qrHint: 'Scan to verify', title: `Card of ${holder.full_name}` });
}

export interface BulkPrintOptions {
  /** Use the exact card dimensions from the config (Card Studio manage prints). */
  fixedSize?: boolean;
  /** Small hint line under the QR (e.g. "Scan to check result"). */
  qrHint?: string;
  /** Document / print job title. */
  title?: string;
  /** Page-break groups: grade = class (JSS 1), section = cohort within school. */
  groupBy?: 'none' | 'grade' | 'section';
  /** When true and groupBy omitted, auto-split if multiple grades exist. */
  autoGroupByGrade?: boolean;
  /** Records exports already have an explicit user-selected sort order. */
  preserveOrder?: boolean;
  /** Make each card as large as it can be without using one more sheet. */
  large?: boolean;
  /** To look at on the screen: the first card alone, or the first sheet. No buttons and no printing. */
  look?: 'card' | 'sheet';
  onProgress?: (completed: number, total: number) => void;
}

const mmOf = (val: string | undefined, fallback: number): number => {
  const m = /^\s*([\d.]+)\s*mm\s*$/i.exec(val || '');
  return m ? parseFloat(m[1]) : fallback;
};

const PAPER_W = 196; // A4 (210mm) - 2 × 7mm margins
const PAPER_H = 276; // A4 (297mm) - 2 × 7mm margins - safe buffer
const STRIP_H = 5;

/** How the cards sit on an A4 sheet. */
export function cardSheet(cfg: Pick<CardConfig, 'width' | 'height'>, opts: { fixedSize?: boolean; large?: boolean } = {}) {
  const fixed = Boolean(opts.fixedSize && cfg.width && cfg.height);
  const gap = fixed ? 4.5 : 6;
  const width = fixed ? mmOf(cfg.width, 85.6) : 92;
  const height = fixed ? mmOf(cfg.height, 54) : 60;
  const cols = fixed ? Math.max(1, Math.floor((PAPER_W + gap) / (width + gap))) : 2;
  const rows = Math.max(1, Math.floor((PAPER_H - STRIP_H + gap) / (height + gap)));
  const room = Math.min((PAPER_W - gap * (cols - 1)) / cols / width, (PAPER_H - STRIP_H - gap * (rows - 1)) / rows / height);
  const zoom = fixed && opts.large ? Math.max(1, Math.floor(room * 100) / 100) : 1;
  return { fixed, gap, width, height, cols, rows, zoom, perSheet: cols * rows };
}

export type CardPrintGroup = { label: string; holders: CardHolder[] };

/** Sort holders class → section → name (matches roster + manage list order). */
export function sortCardHolders(holders: CardHolder[]): CardHolder[] {
  return [...holders].sort((a, b) => {
    const gc = compareClassNames((a.grade ?? '').trim() || 'zzz', (b.grade ?? '').trim() || 'zzz');
    if (gc !== 0) return gc;
    const sc = compareSectionNames((a.section_class ?? '').trim() || 'zzz', (b.section_class ?? '').trim() || 'zzz');
    if (sc !== 0) return sc;
    return (a.full_name ?? '').localeCompare(b.full_name ?? '');
  });
}

export function groupCardHolders(holders: CardHolder[], mode: 'grade' | 'section'): CardPrintGroup[] {
  const sorted = sortCardHolders(holders);
  const map = new Map<string, CardHolder[]>();
  sorted.forEach((h) => {
    const key = mode === 'grade'
      ? ((h.grade ?? '').trim() || '— No Class —')
      : ((h.section_class ?? '').trim() || '— No Section —');
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(h);
  });
  const entries = Array.from(map.entries());
  if (mode === 'grade') entries.sort(([a], [b]) => compareClassNames(a, b));
  else entries.sort(([a], [b]) => compareSectionNames(a, b));
  return entries.map(([label, groupHolders]) => ({ label, holders: groupHolders }));
}

function resolvePrintGroups(holders: CardHolder[], opts: BulkPrintOptions): CardPrintGroup[] {
  if (opts.preserveOrder) return [{ label: '', holders: [...holders] }];
  const sorted = sortCardHolders(holders);
  let mode = opts.groupBy ?? 'none';
  if (mode === 'none' && opts.autoGroupByGrade !== false) {
    const grades = new Set(sorted.map((h) => (h.grade ?? '').trim()).filter(Boolean));
    if (grades.size > 1) mode = 'grade';
  }
  if (mode === 'none') return [{ label: '', holders: sorted }];
  return groupCardHolders(sorted, mode);
}

const esc = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Long names push the rest down. The details are made a little smaller on that card, and the login only when that is not enough, so a password is never cut off. */
const FIT_CARDS = "function fitCards(){document.querySelectorAll('.mail').forEach(function(line){var z=1;line.style.zoom=1;while(line.scrollWidth>line.clientWidth+1&&z>0.55){z-=0.04;line.style.zoom=z}});document.querySelectorAll('.left').forEach(function(box){[[box.querySelector('.top'),0.72],[box.firstElementChild,0.5]].forEach(function(step){var z=1;step[0].style.zoom=1;while(box.scrollHeight>box.clientHeight+1&&z>step[1]){z-=0.04;step[0].style.zoom=z}})})}";

// Builds print HTML for a batch of cards (2-up grid, A4).
// Async: QR codes are generated locally as data URLs (offline-safe).
export async function buildBulkPrintHtml(
  holders: CardHolder[],
  cfg: CardConfig,
  originUrl: string,
  opts: BulkPrintOptions = {},
): Promise<string> {
  const acc = cfg.accentColor;
  const hs = cfg.headerStyle;
  const fv = (k: string) => fieldVisible(cfg, k);
  const fl = (k: string, fb: string) => fieldLabel(cfg, k, fb);
  const tc = (k: string, fb: string) => typoColor(cfg, k, fb);
  const logoUrl = `${originUrl}/logo.png`;
  const groups = resolvePrintGroups(holders, opts);
  const docTitle = (opts.title || 'Access Cards').replace(/</g, '');

  // RC-XXXXXXXX is the single code we encode/print (per-holder card_code, else the
  // deterministic student code).
  const allSorted = groups.flatMap((g) => g.holders);
  const qrPayload = (h: CardHolder) => cardVerifyUrl(originUrl, h);
  const plan = cardSheet(cfg, opts);
  const qrMap = fv('qr') ? await qrDataUrls((opts.look ? allSorted.slice(0, opts.look === 'card' ? 1 : plan.perSheet) : allSorted).map(qrPayload), HD_QR_PRINT_PX, opts.onProgress) : new Map<string, string>();

  const badgeMode = cfg.badgeMode ?? 'label';
  const cardHtml = (h: CardHolder) => {
    const code = h.card_code || holderCode(h.id);
    const verifyCode = formatAccessCardCodeDisplay(code);
    const qrSrc = qrMap.get(qrPayload(h)) || '';
    const hdrClass = hs === 'band' ? 'hdr-band' : hs === 'border' ? 'hdr-border' : 'hdr-min';
    const gradeLevel = holderGradeLevel(h);
    const section = holderSection(h);
    const badgeVal = badgeMode === 'class' ? (gradeLevel || '') : badgeMode === 'custom' ? (cfg.badgeText || '') : cfg.cardLabel;
    const showBadge = cfg.showCardLabel !== false && !!badgeVal;
    const displayPassword = h.temp_password
      ? normalizeRillcodTempPassword(h.temp_password)
      : h.role_label === 'Student' ? 'Ask your teacher' : 'Set on first login';
    const fact = (key: string, usual: string, value: string | null | undefined, wide = false, cls = 'val') => (fv(key) && value
      ? `<div class="fact${wide ? ' wide' : ''}"><div class="lbl">${esc(fl(key, usual))}</div><div class="${cls}">${esc(value)}</div></div>` : '');
    const programme = h.programme && !(section ?? '').toLowerCase().includes(h.programme.toLowerCase()) ? h.programme : null;
    const codeByScan = fv('qr') && cfg.showCode !== false;
    const facts = [
      fact('school', 'School', h.school_name, !gradeLevel || badgeMode === 'class' || !fv('className'), 'val school'),
      badgeMode === 'class' ? '' : fact('className', 'Class', gradeLevel, !fv('school') || !h.school_name),
      fact('section', 'Section', section, true),
      fact('programme', 'Programme', programme, true),
      codeByScan ? '' : fact('studentId', 'Card No.', verifyCode),
      fact('expiry', 'Expiry', h.expires_at ? new Date(h.expires_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : null),
    ].join('');
    const login = [fact('email', 'Email', h.email, true, 'val-a mail'), fact('password', 'Password', displayPassword, true, 'val-a')].join('');
    const note = cfg.showCheckNote !== false ? (cfg.checkNote || '').trim() : '';
    const footRight = cfg.footerRight && !/ID$/.test(cfg.footerRight) ? cfg.footerRight : codeByScan || fv('studentId') ? '' : verifyCode;
    const footLeft = (cfg.footerLeft || '').trim();
    // "Student" under the name says nothing new when the header already says Student Access Card.
    const role = h.role_label && !(showBadge && String(badgeVal).toLowerCase().includes(h.role_label.toLowerCase())) ? h.role_label : '';
    return `<div class="card">
      <div class="${hdrClass}">
        ${cfg.showLogo !== false ? `<img class="logo" src="${logoUrl}" alt="" />` : ''}
        <div class="who"><div class="org">${esc(cfg.orgName)}</div><div class="web">${esc(cfg.orgWebsite)}</div></div>
        ${showBadge ? `<div class="cbadge">${esc(badgeVal)}</div>` : ''}
      </div>
      <div class="body">
        <div class="left"><div>
          <div class="top">
            ${cfg.showPhotoSlot ? (h.avatar_url ? `<img class="photo" src="${esc(h.avatar_url)}" alt="" />` : '<div class="photo">Photo</div>') : ''}
            <div class="who"><div class="name">${esc(h.full_name)}</div>${role ? `<div class="role">${esc(role)}</div>` : ''}<div class="facts">${facts}</div></div>
          </div>
          ${login ? `<div class="login">${login}</div>` : ''}
          ${h.badge && h.badge !== gradeLevel && h.badge !== section ? `<div class="hbadge">${esc(h.badge)}</div>` : ''}
        </div></div>
        ${fv('qr') ? `<div class="right"><img class="qr" src="${qrSrc}" alt="" /><div class="scan">${opts.qrHint ? `<div class="qrhint">${esc(opts.qrHint)}</div>` : ''}${codeByScan ? `${fv('studentId') ? `<div class="lbl">${esc(fl('studentId', 'Card No.'))}</div>` : ''}<div class="code">${esc(verifyCode)}</div>` : ''}</div></div>` : ''}
      </div>
      ${note || footLeft || footRight ? `<div class="ftr">${note ? `<div class="note">${esc(note)}</div>` : ''}${footLeft || footRight ? `<div class="ends${footLeft && footRight ? '' : ' one'}"><span>${esc(footLeft)}</span><span>${esc(footRight)}</span></div>` : ''}</div>` : ''}
    </div>`;
  };

  const qrScale = cfg.qrScale ?? 1;
  // The scan code may not push the writing off the card, whatever size was chosen.
  const qrMm = Math.min(20 * qrScale, plan.width * 0.42, plan.height * (plan.width > plan.height ? 0.52 : 0.36)).toFixed(1);
  const logoScale = cfg.logoScale ?? 1;
  const headerScale = cfg.headerScale ?? 1;
  const hdrPadMm = (2.2 * headerScale).toFixed(2);
  const logoMm = (5 * logoScale).toFixed(2);

  const { fixed, gap: gapMm, width: cardW, height: cardH, cols, zoom, perSheet: perPage } = plan;
  // A card lying down has the width for two facts side by side, and not the height for one under another.
  const lying = cardW > cardH;

  const gridCss = fixed
    ? `display:grid; grid-template-columns:repeat(${cols},${(cardW * zoom).toFixed(2)}mm); gap:${gapMm}mm; justify-content:center;`
    : `display:grid; grid-template-columns:repeat(2,1fr); gap:${gapMm}mm;`;
  const cardSizeCss = fixed ? `width:${cardW}mm; height:${cardH}mm;${zoom > 1 ? ` zoom:${zoom};` : ''}` : `min-height:${cardH}mm;`;

  // Cards are cut out and each one names its class, so they run on without a gap
  // between classes: every sheet is full except the last. The strip on top says
  // which classes are on the sheet.
  const stripH = STRIP_H;
  const flow = groups.flatMap((g) => g.holders.map((holder) => ({ holder, label: g.label })));
  const sheets: Array<typeof flow> = [];
  for (let i = 0; i < flow.length; i += perPage) sheets.push(flow.slice(i, i + perPage));
  const pageBlocks = opts.look === 'card' ? (flow[0] ? cardHtml(flow[0].holder) : '') : (opts.look ? sheets.slice(0, 1) : sheets).map((sheet, idx) => {
    const labels = [...new Set(sheet.map((s) => s.label).filter(Boolean))].join(', ');
    return `
    <div class="print-page${idx > 0 ? ' print-page-break' : ''}">
      <div class="strip"><span>${esc(labels || docTitle)}</span><span>${idx + 1} / ${sheets.length}</span></div>
      <div class="grid">${sheet.map((s) => cardHtml(s.holder)).join('')}</div>
    </div>`;
  }).join('');

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${docTitle}</title>
  <style>
    @page { size: A4 portrait; margin: 7mm; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:Inter,system-ui,sans-serif; color:#111827; background:#f1f5f9; padding:12px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .print-toolbar { position:sticky; top:8px; z-index:50; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; margin:0 auto 14px; max-width:210mm; padding:10px 14px; background:#fff; border:1px solid #cbd5e1; border-radius:12px; box-shadow:0 4px 16px rgba(15,23,42,.08); }
    .print-toolbar-meta { font-size:12px; font-weight:800; color:#0f172a; }
    .print-toolbar-sub { font-size:11px; font-weight:600; color:#64748b; margin-left:6px; }
    .print-toolbar-actions { display:flex; gap:8px; }
    .pt-btn { appearance:none; border:1px solid #cbd5e1; background:#fff; color:#0f172a; font-family:inherit; font-size:12px; font-weight:800; padding:8px 14px; border-radius:9px; cursor:pointer; }
    .pt-btn-primary { background:${acc}; border-color:${acc}; color:#fff; }
    .sheet { max-width:210mm; margin:0 auto; display:flex; flex-direction:column; gap:14px; }
    .print-page { background:#fff; padding:6mm; border-radius:10px; box-shadow:0 2px 12px rgba(15,23,42,.06); }
    .strip { display:flex; justify-content:space-between; gap:3mm; height:${stripH}mm; font-size:2.6mm; line-height:3.4mm; font-weight:700; color:#4b5563; overflow:hidden; white-space:nowrap; }
    .grid { ${gridCss} }
    .card { ${cardSizeCss} border:1px solid #cbd5e1; ${hs === 'border' ? `border-left:3.5mm solid ${acc};` : ''} border-radius:${cfg.cornerRadius ? cardRadiusPx(cfg) : 8}px; display:flex; flex-direction:column; overflow:hidden; background:${cfg.bgColor || '#fff'}; break-inside:avoid; page-break-inside:avoid; }
    .hdr-band, .hdr-border, .hdr-min { display:flex; align-items:center; gap:2.2mm; padding:${hdrPadMm}mm 3.2mm; flex-shrink:0; }
    .hdr-band   { background:linear-gradient(135deg, ${acc}, ${acc}dd); color:${tc('orgName', '#fff')}; }
    .hdr-border { border-bottom:.3mm solid #e2e8f0; background:#f8fafc; color:#0f172a; }
    .hdr-min    { border-bottom:.6mm solid ${acc}; background:#fff; color:#0f172a; }
    .logo { width:${logoMm}mm; height:${logoMm}mm; object-fit:contain; border-radius:1mm; flex-shrink:0; }
    .who  { min-width:0; }
    .org  { ${typoCss(cfg, 'orgName')} text-transform:uppercase; line-height:1.1; }
    .web  { ${typoCss(cfg, 'orgWebsite')} margin-top:.3mm; line-height:1.2; }
    .hdr-band .web { color:${tc('orgWebsite', 'rgba(255,255,255,.85)')}; }
    .cbadge { margin-left:auto; flex-shrink:0; max-width:38%; ${typoCss(cfg, 'cardLabel')} text-align:right; text-transform:uppercase; line-height:1.25; }
    .hdr-band .cbadge { background:rgba(15,23,42,.26); color:${tc('cardLabel', '#fff')}; padding:.7mm 2mm; border-radius:99mm; text-align:center; }
    .hdr-border .cbadge, .hdr-min .cbadge { color:${acc}; }
    ${lying ? '' : '.hdr-band, .hdr-border, .hdr-min { flex-wrap:wrap; } .hdr-band .who, .hdr-border .who, .hdr-min .who { flex:1; } .card .cbadge { flex-basis:100%; max-width:none; margin:0; text-align:center; }'}
    .body { display:flex; flex:1; min-height:0; ${lying ? '' : 'flex-direction:column;'} }
    .left { flex:1; min-width:0; min-height:0; padding:2.2mm 3.2mm; overflow:hidden; }
    .top  { display:flex; gap:2.4mm; }
    .top .who { flex:1; }
    .photo { width:13mm; height:16mm; flex-shrink:0; object-fit:cover; border:.25mm dashed #94a3b8; border-radius:1mm; display:flex; align-items:center; justify-content:center; font-size:1.8mm; color:#64748b; }
    .name { ${typoCss(cfg, 'studentName')} color:${tc('studentName', '#0f172a')}; line-height:1.1; overflow-wrap:anywhere; }
    .role { font-size:1.9mm; font-weight:700; color:${acc}; margin-top:.4mm; }
    .facts { margin-top:1.2mm; display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:1mm 2.4mm; }
    .fact { min-width:0; }
    .wide { grid-column:1 / -1; }
    .lbl  { ${typoCss(cfg, 'fieldLabel')} color:${tc('fieldLabel', '#64748b')}; line-height:1.2; }
    .val, .val-a { line-height:1.18; overflow-wrap:anywhere; }
    .val   { ${typoCss(cfg, 'fieldValue')} font-family:inherit; color:${tc('fieldValue', '#0f172a')}; }
    .school { ${typoCss(cfg, 'school')} color:${tc('school', acc)}; }
    .val-a { ${typoCss(cfg, 'accentValue')} color:${tc('accentValue', acc)}; }
    .mail  { white-space:nowrap; min-width:0; }
    .login { margin-top:1.5mm; padding:1.1mm 1.8mm; display:grid; gap:.8mm; background:${acc}0f; border:.25mm solid ${acc}40; border-radius:1.2mm; }
    .hbadge { display:inline-block; background:${acc}15; border:.25mm solid ${acc}40; color:${acc}; font-size:1.9mm; font-weight:700; padding:.6mm 1.4mm; border-radius:1mm; margin-top:1mm; }
    .right { flex-shrink:0; display:flex; align-items:center; justify-content:center; gap:1mm; padding:2mm; ${lying ? 'flex-direction:column; border-left:.25mm solid #e2e8f0;' : 'gap:2.4mm; border-top:.25mm solid #e2e8f0;'} }
    .scan { text-align:center; }
    .qr   { width:${qrMm}mm; height:${qrMm}mm; border:.25mm solid #cbd5e1; border-radius:1.2mm; background:#fff; padding:.6mm; }
    .qrhint { font-size:1.6mm; font-weight:600; color:#475569; line-height:1.3; }
    .code { ${typoCss(cfg, 'accentValue', cfg.codeScale ?? 1)} color:${tc('accentValue', acc)}; line-height:1.2; white-space:nowrap; }
    .ftr  { flex-shrink:0; border-top:.25mm solid #e2e8f0; padding:.8mm 3.2mm; ${typoCss(cfg, 'footer')} color:${tc('footer', '#475569')}; line-height:1.3; }
    .note { text-align:center; }
    .ends { display:flex; justify-content:space-between; gap:2mm; }
    .one  { justify-content:center; }
    ${opts.look === 'card' ? 'body { padding:0; background:transparent; overflow:hidden; }' : ''}
    ${opts.look === 'sheet' ? 'body { padding:0; } .print-page { padding:7mm; border-radius:0; box-shadow:none; }' : ''}
    ${opts.look ? '' : `@media screen and (max-width: 640px) {
      body { padding:8px; }
      .print-page { padding:10px; border-radius:8px; }
      .grid { grid-template-columns:1fr !important; gap:12px !important; }
      .card { width:100% !important; max-width:340px; height:auto !important; min-height:0 !important; margin:0 auto !important; }
    }`}
    @media print {
      body { background:#fff; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
      .print-toolbar { display:none !important; }
      .sheet { max-width:none; gap:0; }
      .print-page { padding:0; box-shadow:none; border-radius:0; break-inside:avoid; }
      .print-page-break { break-before:page; page-break-before:always; }
    }
  </style></head><body>
  ${opts.look ? '' : `<div class="print-toolbar">
    <div>
      <span class="print-toolbar-meta">${docTitle}</span>
      <span class="print-toolbar-sub">(${allSorted.length} card${allSorted.length === 1 ? '' : 's'} · ${sheets.length} A4 page${sheets.length === 1 ? '' : 's'})</span>
    </div>
    <div class="print-toolbar-actions">
      <button type="button" class="pt-btn pt-btn-primary" onclick="window.print()">Print / Save PDF</button>
      <button type="button" class="pt-btn" onclick="window.close()">Close</button>
    </div>
  </div>`}
  ${opts.look === 'card' ? pageBlocks : `<div class="sheet">
  ${pageBlocks}
  </div>`}
  <script>${FIT_CARDS}window.onload=()=>{Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))).then(()=>{fitCards();${opts.look ? '' : 'setTimeout(()=>{window.print();},200);'}});};</script>
  </body></html>`;
}

export function openPrintWindow(html: string, reservedWindow?: Window): void {
  const win = reservedWindow && !reservedWindow.closed ? reservedWindow : window.open('', '_blank');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }
  printInFrame(html);
}

