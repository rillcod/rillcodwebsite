// Shared card print utilities — single source of truth for card config + HTML generation.
// Used by: students/page, students/bulk-register, students/card-builder, identity-cards.

import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { compareClassNames, compareSectionNames } from '@/lib/cards/exportRoster';
import { qrDataUrl, qrDataUrls } from '@/lib/cards/qr';
import { HD_QR_PRINT_PX } from '@/lib/qr/hd-qr';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { normalizeRillcodTempPassword } from '@/lib/utils/password';

export interface CardFieldConfig {
  key: string;
  visible: boolean;
  label?: string;
}

export interface CardTypoStyle {
  fontSize?: number;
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
  /** Typography from the Card Studio design tab — colors are applied to prints. */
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
    return data.config ? { ...FALLBACK_CONFIG, ...data.config } : FALLBACK_CONFIG;
  } catch {
    return FALLBACK_CONFIG;
  }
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

const LEGACY_FOOTER_LEFT = 'rillcod.com/login';

/** Full URL encoded in the card QR (result-check). */
export function cardVerifyUrl(originUrl: string, holder: CardHolder): string {
  const origin = originUrl.replace(/\/$/, '');
  const code = holder.card_code || holderCode(holder.id);
  return `${origin}/result-check/${encodeURIComponent(code)}?via=qr`;
}

/** Compact URL for the card footer (no protocol). */
export function displayCardUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}

/** Footer left text — defaults to the QR URL unless a custom label is saved. */
export function cardFooterLeft(cfg: CardConfig, verifyUrl: string): string {
  const custom = (cfg.footerLeft || '').trim();
  if (custom && custom !== LEGACY_FOOTER_LEFT) return custom;
  return displayCardUrl(verifyUrl);
}

// Builds print HTML for a single card (opens in a new window and prints).
// Async: QR codes are generated locally as data URLs (offline-safe).
export async function buildSingleCardHtml(
  holder: CardHolder,
  cfg: CardConfig,
  originUrl: string,
): Promise<string> {
  const acc = cfg.accentColor;
  const hs = cfg.headerStyle;
  const fv = (k: string) => fieldVisible(cfg, k);
  const fl = (k: string, fb: string) => fieldLabel(cfg, k, fb);
  const tc = (k: string, fb: string) => typoColor(cfg, k, fb);

  // RC-XXXXXXXX is the single canonical card code — deterministically derived from the
  // student's unique id (accessCardCodeForStudent). It is the default student ID and the
  // only source of uniqueness we print/encode; card_number (CARD-…) and the random
  // verification_code are never used on the card.
  const code = holder.card_code || holderCode(holder.id);
  const verifyCode = formatAccessCardCodeDisplay(code);
  const qrData = cardVerifyUrl(originUrl, holder);
  const footerLeft = cardFooterLeft(cfg, qrData);
  const qrSrc = fv('qr') ? await qrDataUrl(qrData, HD_QR_PRINT_PX) : '';
  const qrScale = cfg.qrScale ?? 1;
  const qrPx = Math.round(150 * qrScale);
  const qrpPx = qrPx + 34;
  const logoScale = cfg.logoScale ?? 1;
  const headerScale = cfg.headerScale ?? 1;
  const expiryVal = holder.expires_at
    ? new Date(holder.expires_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';
  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const logoUrl = `${originUrl}/logo.png`;

  const badgeMode = cfg.badgeMode ?? 'label';
  const gradeLevel = holderGradeLevel(holder);
  const section = holderSection(holder);
  const badgeVal = badgeMode === 'class' ? (gradeLevel || '') : badgeMode === 'custom' ? (cfg.badgeText || '') : cfg.cardLabel;
  const showBadge = cfg.showCardLabel !== false && !!badgeVal;
  const badgeColor = tc('cardLabel', '#fff');

  const hdrBand = `
    <div class="chdr">
      <img src="${logoUrl}" class="logo" />
      <div><div class="org-name">${cfg.orgName}</div><div class="org-web">${cfg.orgWebsite}</div></div>
      ${showBadge ? `<div class="cbadge" style="color:${badgeColor}">${badgeVal}</div>` : ''}
    </div>`;
  const hdrBorder = `
    <div class="bhdr">
      <img src="${logoUrl}" class="logo" />
      <div><div class="org-name-b">${cfg.orgName}</div><div class="org-web-b">${cfg.orgWebsite}</div></div>
      ${showBadge ? `<div class="bbadge" style="color:${badgeColor}">${badgeVal}</div>` : ''}
    </div>`;
  const hdrMin = `
    <div class="mhdr">
      <img src="${logoUrl}" class="logo-m" />
      <div class="org-name-m">${cfg.orgName}</div>
      ${showBadge ? `<div class="mbadge" style="color:${badgeColor}">${badgeVal}</div>` : ''}
    </div>`;

  const hdr = hs === 'band' ? hdrBand : hs === 'border' ? hdrBorder : hdrMin;

  const displayPassword = holder.temp_password
    ? normalizeRillcodTempPassword(holder.temp_password)
    : 'Set on first login';
  const infoRows = [
    fv('school') && holder.school_name ? `<div class="field"><div class="lbl">${fl('school','School')}</div><div class="val-a" style="color:${acc}">${holder.school_name}</div></div>` : '',
    fv('className') && gradeLevel && badgeMode !== 'class' ? `<div class="field"><div class="lbl">${fl('className','Class')}</div><div class="val-pill">${gradeLevel}</div></div>` : '',
    fv('section') && section ? `<div class="field"><div class="lbl">${fl('section','Section')}</div><div class="val">${section}</div></div>` : '',
    fv('email') && holder.email ? `<div class="field"><div class="lbl">${fl('email','Login Email')}</div><div class="val">${holder.email}</div></div>` : '',
    fv('password') ? `<div class="field"><div class="lbl">${fl('password','Temp Password')}</div><div class="val-a">${displayPassword}</div></div>` : '',
    fv('studentId') ? `<div class="field"><div class="lbl">${fl('studentId','Card No.')}</div><div class="val-a">${code}</div></div>` : '',
    fv('expiry') ? `<div class="field"><div class="lbl">${fl('expiry','Expiry Date')}</div><div class="val-a">${expiryVal}</div></div>` : '',
  ].filter(Boolean).join('');

  const photoHtml = cfg.showPhotoSlot
    ? holder.avatar_url
      ? `<img src="${holder.avatar_url}" class="photo" crossorigin="anonymous" />`
      : `<div class="photo photo-empty">PHOTO</div>`
    : '';

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access Card — ${holder.full_name}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family:'Inter','Segoe UI',system-ui,sans-serif; color:#0f172a; background:#f1f5f9; min-height:100vh; display:flex; flex-direction:column; align-items:center; padding:16px 12px 32px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .print-toolbar { width:100%; max-width:500px; display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:14px; padding:10px 12px; background:#fff; border:1px solid #cbd5e1; border-radius:12px; box-shadow:0 2px 8px rgba(15,23,42,.06); }
    .print-toolbar-title { font-size:12px; font-weight:800; color:#0f172a; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .print-toolbar-actions { display:flex; gap:8px; flex-shrink:0; }
    .pt-btn { appearance:none; border:1px solid #cbd5e1; background:#fff; color:#0f172a; font-family:inherit; font-size:12px; font-weight:800; padding:8px 14px; border-radius:9px; cursor:pointer; }
    .pt-btn-primary { background:${acc}; border-color:${acc}; color:#fff; }
    .card { border:1.5px solid #cbd5e1; ${hs === 'border' ? `border-left:5px solid ${acc};` : ''} border-radius:${cardRadiusPx(cfg) || 12}px; width:100%; max-width:500px; display:flex; flex-direction:column; overflow:hidden; background:${cfg.bgColor || '#fff'}; box-shadow:0 8px 24px rgba(15,23,42,.08); }
    .chdr { background:linear-gradient(135deg, ${acc}, ${acc}dd); padding:${(13*headerScale).toFixed(1)}px 18px; display:flex; align-items:center; gap:10px; }
    .bhdr { display:flex; align-items:center; gap:10px; padding:${(11*headerScale).toFixed(1)}px 16px; border-bottom:1px solid #e2e8f0; background:#f8fafc; }
    .mhdr { display:flex; align-items:center; gap:10px; padding:${(11*headerScale).toFixed(1)}px 16px; border-bottom:2.5px solid ${acc}; }
    .logo { width:${(32*logoScale).toFixed(1)}px; height:${(32*logoScale).toFixed(1)}px; object-fit:contain; flex-shrink:0; border-radius:6px; background:rgba(255,255,255,.12); padding:2px; }
    .logo-m { width:${(28*logoScale).toFixed(1)}px; height:${(28*logoScale).toFixed(1)}px; object-fit:contain; flex-shrink:0; }
    .org-name { font-size:14px; font-weight:900; color:#fff; text-transform:uppercase; letter-spacing:.4px; line-height:1.05; }
    .org-web  { font-size:9px; color:rgba(255,255,255,.85); font-weight:700; margin-top:3px; }
    .org-name-b { font-size:13px; font-weight:900; color:#0f172a; text-transform:uppercase; letter-spacing:.3px; line-height:1.05; }
    .org-web-b  { font-size:8.5px; color:${acc}; font-weight:700; margin-top:2px; }
    .org-name-m { font-size:13px; font-weight:900; color:#0f172a; text-transform:uppercase; }
    .cbadge { margin-left:auto; background:rgba(15,23,42,.26); color:#fff; padding:5px 11px; border-radius:999px; font-size:8.5px; font-weight:900; text-transform:uppercase; letter-spacing:.5px; flex-shrink:0; }
    .bbadge { margin-left:auto; background:${acc}; color:#fff; padding:4px 10px; border-radius:999px; font-size:8.5px; font-weight:900; text-transform:uppercase; letter-spacing:.4px; flex-shrink:0; }
    .mbadge { margin-left:auto; font-size:9px; font-weight:900; color:${acc}; text-transform:uppercase; flex-shrink:0; }
    .cbody { display:flex; min-height:172px; }
    .info { flex:1; padding:18px 20px; display:flex; flex-direction:column; gap:10px; border-right:1px solid #e2e8f0; overflow:hidden; }
    .sname { font-size:21px; font-weight:900; color:#0f172a; text-transform:uppercase; letter-spacing:-.2px; line-height:1.15; }
    .sep { height:1px; background:#e2e8f0; }
    .field { display:flex; flex-direction:column; gap:2.5px; }
    .srole { font-size:9.5px; font-weight:800; color:${acc}; text-transform:uppercase; letter-spacing:1px; margin-top:3px; }
    .lbl { font-size:7.5px; font-weight:800; color:${tc('fieldLabel','#64748b')}; text-transform:uppercase; letter-spacing:.9px; }
    .val { font-size:12.5px; font-weight:700; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:${tc('fieldValue','#0f172a')}; word-break:break-all; }
    .val-pill { display:inline-block; align-self:flex-start; font-size:11.5px; font-weight:900; color:${acc}; background:${acc}14; border:1px solid ${acc}38; padding:2px 8px; border-radius:6px; letter-spacing:.3px; }
    .val-a { font-size:12.5px; font-weight:800; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:${tc('accentValue', acc)}; word-break:break-all; }
    .qrp { width:${qrpPx}px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:18px 14px; background:#f8fafc; flex-shrink:0; }
    .qr  { width:${qrPx}px; height:${qrPx}px; border:1.5px solid #cbd5e1; border-radius:8px; background:#fff; padding:4px; display:block; }
    .qrl { font-size:7px; color:#64748b; text-transform:uppercase; letter-spacing:.8px; text-align:center; font-weight:700; }
    .qrc { font-size:9.5px; font-weight:900; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:${acc}; background:${acc}12; border:1px solid ${acc}33; padding:3px 8px; border-radius:6px; text-align:center; word-break:break-all; }
    .photo { width:64px; height:80px; object-fit:cover; border:1.5px solid #cbd5e1; border-radius:8px; flex-shrink:0; }
    .photo-empty { display:flex; align-items:center; justify-content:center; background:#f1f5f9; color:#94a3b8; font-size:8px; font-weight:900; letter-spacing:1px; }
    .name-row { display:flex; align-items:flex-start; gap:12px; }
    .cftr { display:flex; justify-content:space-between; align-items:center; padding:8px 18px; border-top:1px solid #e2e8f0; font-size:7.5px; color:#64748b; font-weight:700; background:#f8fafc; }
    .cftr-id { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:#334155; font-weight:900; font-size:8px; }
    @media screen and (max-width: 480px) {
      .cbody { flex-direction:column; }
      .info { border-right:none; border-bottom:1px solid #e2e8f0; padding:14px; }
      .qrp { width:100%; padding:14px; flex-direction:row; justify-content:space-between; }
    }
    @media print { body { background:#fff; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .print-toolbar { display:none !important; } .card { box-shadow:none; } }
  </style>
  </head><body>
  <div class="print-toolbar">
    <span class="print-toolbar-title">${holder.full_name}</span>
    <div class="print-toolbar-actions">
      <button type="button" class="pt-btn pt-btn-primary" onclick="window.print()">Print / Save PDF</button>
      <button type="button" class="pt-btn" onclick="window.close()">Close</button>
    </div>
  </div>
  <div class="card">
    ${hdr}
    <div class="cbody">
      <div class="info">
        <div class="name-row">
          ${photoHtml}
          <div>
            <div class="sname">${holder.full_name}</div>
            ${holder.role_label ? `<div class="srole">${holder.role_label}</div>` : ''}
          </div>
        </div>
        <div class="sep"></div>
        ${infoRows}
      </div>
      ${fv('qr') ? `
      <div class="qrp">
        <img src="${qrSrc}" class="qr" />
        <div class="qrl">${footerLeft}</div>
        <div class="qrc">${verifyCode}</div>
      </div>` : ''}
    </div>
    <div class="cftr">
      <span>${footerLeft} · Keep this card safe</span>
      <span class="cftr-id">Issued: ${dateStr}</span>
    </div>
  </div>
  <script>window.onload = () => { const imgs=[...document.images]; Promise.all(imgs.map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))).then(()=>{ setTimeout(()=>{ window.print(); },200); }); }</script>
  </body></html>`;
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
  onProgress?: (completed: number, total: number) => void;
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

function groupHeaderHtml(label: string, count: number, mode: 'grade' | 'section' | 'none'): string {
  if (!label) return '';
  const prefix = mode === 'grade' ? 'Class' : 'Section';
  return `<div class="group-header"><span class="group-title">${prefix}: ${label}</span><span class="group-count">${count} card${count === 1 ? '' : 's'}</span></div>`;
}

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
  const groupMode: 'grade' | 'section' | 'none' = opts.groupBy === 'section'
    ? 'section'
    : (groups.length > 1 || opts.groupBy === 'grade' ? 'grade' : 'none');
  const docTitle = (opts.title || 'Access Cards').replace(/</g, '');

  // RC-XXXXXXXX is the single code we encode/print (per-holder card_code, else the
  // deterministic student code).
  const allSorted = groups.flatMap((g) => g.holders);
  const qrPayload = (h: CardHolder) => cardVerifyUrl(originUrl, h);
  const qrMap = fv('qr') ? await qrDataUrls(allSorted.map(qrPayload), HD_QR_PRINT_PX, opts.onProgress) : new Map<string, string>();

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
      : 'Set on first login';
    const rows = [
      fv('school') && h.school_name ? `<div class="row"><div class="lbl">${fl('school','School')}</div><div class="val-a">${h.school_name}</div></div>` : '',
      fv('className') && gradeLevel && badgeMode !== 'class' ? `<div class="row"><div class="lbl">${fl('className','Class')}</div><div class="val-pill">${gradeLevel}</div></div>` : '',
      fv('section') && section ? `<div class="row"><div class="lbl">${fl('section','Section')}</div><div class="val">${section}</div></div>` : '',
      fv('email') && h.email ? `<div class="row"><div class="lbl">${fl('email','Email')}</div><div class="val">${h.email}</div></div>` : '',
      fv('password') ? `<div class="row"><div class="lbl">${fl('password','Password')}</div><div class="val-a">${displayPassword}</div></div>` : '',
      fv('studentId') ? `<div class="row"><div class="lbl">${fl('studentId','Card No.')}</div><div class="val-a">${code}</div></div>` : '',
      fv('expiry') && h.expires_at ? `<div class="row"><div class="lbl">${fl('expiry','Expiry')}</div><div class="val-a">${new Date(h.expires_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}</div></div>` : '',
    ].filter(Boolean).join('');

    const verifyUrl = qrPayload(h);
    const footerLeft = cardFooterLeft(cfg, verifyUrl);
    return `<div class="card">
      <div class="${hdrClass}">
        ${cfg.showLogo !== false ? `<img class="logo" src="${logoUrl}" />` : ''}
        <div><div class="org">${cfg.orgName}</div><div class="web">${cfg.orgWebsite}</div></div>
        ${showBadge ? `<div class="cbadge" style="color:${tc('cardLabel', '#fff')}">${badgeVal}</div>` : ''}
      </div>
      <div class="body">
        <div class="left">
          <div class="name">${h.full_name}</div>
          ${h.role_label ? `<div class="role">${h.role_label}</div>` : ''}
          <div class="sep"></div>
          ${rows}
          ${h.badge && h.badge !== gradeLevel && h.badge !== section ? `<div class="hbadge">${h.badge}</div>` : ''}
        </div>
        ${fv('qr') ? `<div class="right"><img class="qr" src="${qrSrc}" />${opts.qrHint ? `<div class="qrhint">${opts.qrHint}</div>` : ''}<div class="code">${verifyCode}</div></div>` : ''}
      </div>
      <div class="ftr"><span>${footerLeft}</span><span>${code}</span></div>
    </div>`;
  };

  const qrScale = cfg.qrScale ?? 1;
  const qrMm = (20 * qrScale).toFixed(1);
  const rightMm = (parseFloat(qrMm) + 6).toFixed(1);
  const logoScale = cfg.logoScale ?? 1;
  const headerScale = cfg.headerScale ?? 1;
  const hdrPadMm = (2.2 * headerScale).toFixed(2);
  const logoMm = (5 * logoScale).toFixed(2);

  const parseMm = (val?: string, fallback = 54): number => {
    const m = /^\s*([\d.]+)\s*mm\s*$/i.exec(val || '');
    return m ? parseFloat(m[1]) : fallback;
  };

  const fixed = Boolean(opts.fixedSize && cfg.width && cfg.height);
  const gapMm = fixed ? 4.5 : 6;
  const printableW = 196; // A4 (210mm) - 2 × 7mm margins
  const printableH = 276; // A4 (297mm) - 2 × 7mm margins - safe buffer
  const cardW = fixed ? parseMm(cfg.width, 54) : 92;
  const cardH = fixed ? parseMm(cfg.height, 85.6) : 60;
  const cols = fixed
    ? Math.max(1, Math.floor((printableW + gapMm) / (cardW + gapMm)))
    : 2;

  const gridCss = fixed
    ? `display:grid; grid-template-columns:repeat(${cols},${cardW}mm); gap:${gapMm}mm; justify-content:center;`
    : `display:grid; grid-template-columns:repeat(2,1fr); gap:${gapMm}mm;`;
  const cardSizeCss = fixed ? `width:${cardW}mm; height:${cardH}mm;` : `min-height:${cardH}mm;`;

  // Deterministic A4 page-packer: packs cards row-by-row into explicit A4 pages so
  // Chrome/Safari/Mobile Print-to-PDF NEVER scatters 2 cards onto half-empty pages.
  const pages: string[][] = [[]];
  let usedH = opts.title ? 9 : 0;
  const headerH = 9.5;
  const rowStepH = cardH + gapMm;

  const startNewPage = () => {
    if (pages[pages.length - 1].length > 0) {
      pages.push([]);
      usedH = 0;
    }
  };

  groups.forEach((group) => {
    const hasHeader = Boolean(group.label);
    const neededForFirstRow = (hasHeader ? headerH : 0) + rowStepH;
    if (usedH > 0 && usedH + neededForFirstRow > printableH) {
      startNewPage();
    }

    let offset = 0;
    let firstChunkOfGroup = true;
    while (offset < group.holders.length) {
      const hdrCost = firstChunkOfGroup && hasHeader ? headerH : 0;
      const remainingH = Math.max(0, printableH - usedH - hdrCost);
      let rowsFit = Math.floor((remainingH + gapMm) / rowStepH);
      if (rowsFit < 1) {
        startNewPage();
        const freshRemaining = Math.max(0, printableH - hdrCost);
        rowsFit = Math.max(1, Math.floor((freshRemaining + gapMm) / rowStepH));
      }

      const takeCount = rowsFit * cols;
      const chunk = group.holders.slice(offset, offset + takeCount);
      const actualRows = Math.ceil(chunk.length / cols);
      const chunkHeader = hasHeader
        ? groupHeaderHtml(
            firstChunkOfGroup ? group.label : `${group.label} (cont.)`,
            firstChunkOfGroup ? group.holders.length : chunk.length,
            groupMode,
          )
        : '';

      pages[pages.length - 1].push(
        `<section class="print-group">${chunkHeader}<div class="grid">${chunk.map((h) => cardHtml(h)).join('')}</div></section>`,
      );

      usedH += (hasHeader ? headerH : 0) + actualRows * rowStepH + 3;
      offset += chunk.length;
      firstChunkOfGroup = false;
    }
  });

  const nonEmptyPages = pages.filter((p) => p.length > 0);
  const pageBlocks = nonEmptyPages.map((blocks, idx) => `
    <div class="print-page${idx > 0 ? ' print-page-break' : ''}">
      ${idx === 0 && opts.title ? `<h1 class="doc-title">${docTitle}</h1>` : ''}
      ${blocks.join('')}
    </div>
  `).join('');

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
    .doc-title { font-size:3.8mm; font-weight:900; text-transform:uppercase; letter-spacing:.3mm; color:${acc}; margin:0 0 3mm; }
    .print-group { margin-bottom:3mm; }
    .print-group:last-child { margin-bottom:0; }
    .group-header { display:flex; align-items:baseline; justify-content:space-between; gap:3mm; margin:0 0 2.5mm; padding-bottom:1mm; border-bottom:.4mm solid ${acc}33; }
    .group-title { font-size:3mm; font-weight:900; text-transform:uppercase; letter-spacing:.2mm; color:#111; }
    .group-count { font-size:2.3mm; font-weight:700; color:#6b7280; }
    .grid { ${gridCss} }
    .card { ${cardSizeCss} border:1px solid #cbd5e1; ${hs === 'border' ? `border-left:3.5mm solid ${acc};` : ''} border-radius:${cardRadiusPx(cfg) || 8}px; display:flex; flex-direction:column; overflow:hidden; background:${cfg.bgColor || '#fff'}; break-inside:avoid; page-break-inside:avoid; }
    .hdr-band   { background:linear-gradient(135deg, ${acc}, ${acc}dd); color:#fff; padding:${hdrPadMm}mm 3mm; display:flex; align-items:center; gap:2mm; }
    .hdr-border { padding:${hdrPadMm}mm 3mm; display:flex; align-items:center; gap:2mm; border-bottom:1px solid #e2e8f0; background:#f8fafc; }
    .hdr-min    { border-bottom:2px solid ${acc}; padding:${hdrPadMm}mm 3mm; display:flex; align-items:center; gap:2mm; }
    .logo { width:${logoMm}mm; height:${logoMm}mm; object-fit:contain; border-radius:1mm; }
    .org  { font-weight:900; font-size:2.5mm; text-transform:uppercase; letter-spacing:.15mm; line-height:1.05; }
    .web  { font-size:1.75mm; opacity:.85; margin-top:.4mm; }
    .cbadge { margin-left:auto; background:rgba(15,23,42,.26); color:#fff; padding:.6mm 1.8mm; border-radius:999px; font-size:1.55mm; font-weight:900; text-transform:uppercase; letter-spacing:.15mm; }
    .body { display:flex; flex:1; overflow:hidden; }
    .left { flex:1; padding:2.5mm 3mm; border-right:1px solid #e2e8f0; overflow:hidden; }
    .name { font-size:3.5mm; font-weight:900; color:#0f172a; text-transform:uppercase; line-height:1.18; margin-bottom:.5mm; }
    .role { font-size:1.8mm; font-weight:800; color:${acc}; text-transform:uppercase; letter-spacing:.2mm; margin-bottom:1mm; }
    .sep  { height:.3mm; background:#e2e8f0; margin-bottom:1.5mm; }
    .row  { margin:.65mm 0; }
    .lbl  { color:${tc('fieldLabel','#64748b')}; font-size:1.45mm; font-weight:800; text-transform:uppercase; letter-spacing:.15mm; }
    .val  { font-size:2mm; font-weight:700; color:${tc('fieldValue','#0f172a')}; word-break:break-word; }
    .val-pill { display:inline-block; margin-top:.3mm; font-size:1.85mm; font-weight:900; color:${acc}; background:${acc}14; border:.25mm solid ${acc}38; padding:.35mm 1.3mm; border-radius:1mm; }
    .val-a { font-size:2mm; font-weight:800; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:${tc('accentValue', acc)}; word-break:break-word; }
    .hbadge { display:inline-block; background:${acc}15; border:1px solid ${acc}40; color:${acc}; font-size:1.7mm; font-weight:800; padding:.6mm 1.4mm; border-radius:1mm; margin-top:1mm; }
    .right { width:${rightMm}mm; background:#f8fafc; padding:2mm; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:1mm; }
    .qr   { width:${qrMm}mm; height:${qrMm}mm; border:.35mm solid #cbd5e1; border-radius:1.4mm; background:#fff; padding:.7mm; }
    .qrhint { font-size:1.35mm; color:#64748b; text-transform:uppercase; font-weight:900; text-align:center; line-height:1.2; }
    .code { color:${acc}; background:${acc}12; border:.25mm solid ${acc}33; padding:.35mm 1.2mm; border-radius:1mm; font-size:1.5mm; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:900; text-align:center; word-break:break-all; }
    .ftr  { border-top:1px solid #e2e8f0; background:#f8fafc; color:#64748b; display:flex; justify-content:space-between; padding:1.2mm 3mm; font-size:1.5mm; font-weight:700; }
    @media screen and (max-width: 640px) {
      body { padding:8px; }
      .print-page { padding:10px; border-radius:8px; }
      .grid { grid-template-columns:1fr !important; gap:12px !important; }
      .card { width:100% !important; max-width:340px; height:auto !important; min-height:0 !important; margin:0 auto !important; }
    }
    @media print {
      body { background:#fff; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
      .print-toolbar { display:none !important; }
      .sheet { max-width:none; gap:0; }
      .print-page { padding:0; box-shadow:none; border-radius:0; }
      .print-page-break { break-before:page; page-break-before:always; }
    }
  </style></head><body>
  <div class="print-toolbar">
    <div>
      <span class="print-toolbar-meta">${docTitle}</span>
      <span class="print-toolbar-sub">(${allSorted.length} card${allSorted.length === 1 ? '' : 's'} · ${nonEmptyPages.length} A4 page${nonEmptyPages.length === 1 ? '' : 's'})</span>
    </div>
    <div class="print-toolbar-actions">
      <button type="button" class="pt-btn pt-btn-primary" onclick="window.print()">Print / Save PDF</button>
      <button type="button" class="pt-btn" onclick="window.close()">Close</button>
    </div>
  </div>
  <div class="sheet">
  ${pageBlocks}
  </div>
  <script>window.onload=()=>{const imgs=[...document.images];Promise.all(imgs.map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))).then(()=>{setTimeout(()=>{window.print();},200);});};</script>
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
  // Mobile / PWA / pop-up-blocked fallback: print cleanly via a temporary hidden iframe
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);
  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  };
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // ignore
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html.replace(/<script>[\s\S]*?<\/script>/i, '');
}
