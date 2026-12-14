'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useSearchParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import Link from 'next/link';
import {
  PaintBrushIcon, CreditCardIcon, PrinterIcon, ArrowDownTrayIcon,
  CheckCircleIcon, ArrowUpIcon, ArrowDownIcon, MagnifyingGlassIcon,
  ChevronDownIcon, ChevronUpIcon, ArrowPathIcon, UserGroupIcon,
  UserPlusIcon, SparklesIcon, TrashIcon, ClipboardIcon, DocumentTextIcon,
} from '@/lib/icons';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import {
  buildStudentRosterRows,
  buildRosterClassGroups,
  buildRosterPdfGroups,
  compareClassNames,
  compareSectionNames,
  downloadStudentRosterPdf,
  ROSTER_EDUCATOR_HEADING,
  ROSTER_EDUCATOR_NOTE,
  ROSTER_EDUCATOR_STEPS,
  ROSTER_PARENT_HEADING,
  ROSTER_PARENT_STEPS,
  ROSTER_LEGACY_NOTE,
  formatRosterSectionDisplay,
  type StudentRosterRow,
} from '@/lib/cards/exportRoster';
import { mapRecordsToRosterInput } from '@/lib/rosters/map-to-roster-input';
import {
  buildHierarchyGroups,
  countHierarchy,
  listHierarchyGrades,
  listHierarchySchools,
  listHierarchySections,
  matchesHierarchyFilter,
  sortBySchoolHierarchy,
  type HierarchyFilterState,
  type HierarchyItemFields,
} from '@/lib/cards/cardHierarchy';
import { buildBulkPrintHtml, openPrintWindow, sortCardHolders, type CardHolder as PrintCardHolder, type CardConfig as PrintCardConfig } from '@/lib/cards/printCard';
import { downloadClassCredentialsPdf } from '@/lib/classes/print-credentials-sheet';
import { LocalQr } from '@/components/cards/LocalQr';
import { HD_QR_EMBED_PX } from '@/lib/qr/hd-qr';
import { cardPreviewPage } from '@/lib/cards/preview-page';
import { cardActionScope } from '@/lib/cards/action-scope';
import { readCardResponse } from '@/lib/cards/read-response';
import { reportBucket, matchesReportFilter, type ReportFilter, type ReportStatusInput } from '@/lib/cards/report-status';
import { permanentWipePortalUserClient, bulkPermanentWipeStudentsClient, wipeFailureMessage } from '@/lib/students/permanent-wipe-client';

// ─── Shared Types ────────────────────────────────────────────────────────────

type TabId = 'design' | 'manage';
type CardType = 'student' | 'parent' | 'teacher';
type StatusFilter = 'all' | 'active' | 'unissued' | 'revoked' | 'expired';
type GroupMode = 'none' | 'grade' | 'section' | 'hierarchy';
type ManageSortMode = 'hierarchy' | 'name_asc' | 'name_desc' | 'status_unissued' | 'status_active' | 'report_ready' | 'rc_code';

type DesignStudent = ReportStatusInput & {
  id: string;
  full_name?: string | null;
  email?: string | null;
  school_name?: string | null;
  grade?: string | null;
  section_class?: string | null;
  is_hidden?: boolean;
};

function reportCountsFrom<T extends ReportStatusInput>(items: readonly T[]) {
  let published = 0;
  let draft = 0;
  let noReport = 0;
  items.forEach((s) => {
    const bucket = reportBucket(s);
    if (bucket === 'published') published += 1;
    else if (bucket === 'draft') draft += 1;
    else noReport += 1;
  });
  return { total: items.length, published, draft, noReport };
}

function reportDotClass(s: ReportStatusInput): string {
  const bucket = reportBucket(s);
  if (bucket === 'published') return 'bg-emerald-400';
  if (bucket === 'draft') return 'bg-sky-400';
  return 'bg-amber-400';
}

function reportDotTitle(s: ReportStatusInput): string {
  const bucket = reportBucket(s);
  if (bucket === 'published') return 'Progress report published this term';
  if (bucket === 'draft') return 'Report drafted, not published — needs attention';
  return 'No report this term — needs attention';
}

function designHierarchyPick(s: DesignStudent): HierarchyItemFields {
  return {
    school: s.school_name,
    grade: s.grade,
    section: s.section_class,
    name: s.full_name,
  };
}

const manageHierarchyPick = (r: {
  school?: string;
  gradeLevel?: string;
  sectionClass?: string;
  name?: string;
}): HierarchyItemFields => ({
  school: r.school,
  grade: r.gradeLevel,
  section: r.sectionClass,
  name: r.name,
});

function sectionFilterLabel(value: string): string {
  return value === '__NONE__' ? 'No section' : value;
}

async function shareHolderCard(opts: {
  name: string;
  rcNumber: string;
  rcDisplay: string;
  className?: string | null;
  school?: string | null;
}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rillcod.com';
  const verifyUrl = `${origin}/result-check/${encodeURIComponent(opts.rcNumber)}`;
  const meta = [opts.className, opts.school].filter(Boolean).join(' · ');
  const text = [
    `Hello! Here is ${opts.name}’s Rillcod Result Access Card${meta ? ` (${meta})` : ''}:`,
    `• RC Result Code: ${opts.rcDisplay}`,
    `• Check Result Online: ${verifyUrl}`,
    '',
    'Open the link or enter the RC Code at rillcod.com/result-check — no password needed.',
  ].join('\n');

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `${opts.name} — Rillcod RC Card`,
        text,
        url: verifyUrl,
      });
      return;
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
  }
  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
}

async function shareRosterClass(className: string, rows: StudentRosterRow[]) {
  if (!rows.length) return;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rillcod.com';
  const lines = rows.map((row, i) => `${i + 1}. ${row.name} — ${row.rcDisplay}`);
  const text = [
    `Rillcod Result Access Codes — ${className} (${rows.length} student${rows.length === 1 ? '' : 's'})`,
    '',
    ...lines,
    '',
    `Parents can check results anytime at ${origin}/result-check (no password needed).`,
  ].join('\n');

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: `RC Roster — ${className}`, text });
      return;
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${className} RC list (${rows.length}) — opening WhatsApp…`);
    } catch { /* ignore */ }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}
type FieldKey = 'school' | 'className' | 'section' | 'email' | 'password' | 'programme' | 'studentId' | 'qr' | 'expiry';

interface FieldConfig { key: FieldKey; label: string; visible: boolean; }
interface TypoStyle { fontSize: string; fontWeight: string; color: string; fontFamily: string; }

interface CardConfig {
  accentColor: string; headerStyle: 'band' | 'border' | 'minimal';
  orgName: string; orgWebsite: string; cardLabel: string;
  footerLeft: string; footerRight: string;
  cornerRadius: 'sharp' | 'rounded' | 'pill';
  bgColor: string; showLogo: boolean; showPhotoSlot: boolean;
  cardOrientation: 'portrait' | 'landscape';
  width: string; height: string; qrScale?: number; logoScale?: number; headerScale?: number; codeScale?: number; showCardLabel?: boolean;
  /** The printed RC code beside the QR. Hide it when the QR alone is enough. */
  showCode?: boolean;
  /** Plain-English "how to check this card" line printed on the back, under the code. */
  checkNote?: string; showCheckNote?: boolean;
  badgeMode?: 'class' | 'label' | 'custom'; badgeText?: string;
  fields: FieldConfig[];
  typo: {
    orgName: TypoStyle; orgWebsite: TypoStyle; studentName: TypoStyle;
    school: TypoStyle; fieldLabel: TypoStyle; fieldValue: TypoStyle;
    accentValue: TypoStyle; footer: TypoStyle; cardLabel: TypoStyle;
  };
}

type PortalUser = { id: string; full_name: string; email: string | null; role: string; school_name?: string | null; grade?: string | null; section_class?: string | null; };
type DbCard = { id: string; card_number: string; verification_code: string; status: string; issued_at: string | null; expires_at: string | null; holder_id: string; holder_type: string; };
type CardRecord = { id: string; name: string; email: string; tempPassword?: string | null; roleLabel: string; school: string; badge: string; gradeLevel: string; sectionClass: string; classId?: string | null; profileUrl: string; schoolId: string | null; isHidden?: boolean; has_published_report?: boolean; has_draft_report?: boolean };

// ─── Constants ───────────────────────────────────────────────────────────────

const DEFAULT_FIELDS: FieldConfig[] = [
  { key: 'school',    label: 'School',            visible: true  },
  { key: 'className', label: 'Class',             visible: true  },
  { key: 'section',   label: 'Section',           visible: true  },
  { key: 'email',     label: 'Email',              visible: true  },
  { key: 'password',  label: 'Temporary Password', visible: true  },
  { key: 'programme', label: 'Programme',          visible: false },
  { key: 'studentId', label: 'Student ID',         visible: true  },
  { key: 'expiry',    label: 'Expiry Date',        visible: false },
  { key: 'qr',        label: 'QR Code',            visible: true  },
];

const DEFAULT_TYPO: CardConfig['typo'] = {
  orgName:     { fontSize: '2.5mm', fontWeight: '900', color: '#ffffff',              fontFamily: 'sans' },
  orgWebsite:  { fontSize: '1.6mm', fontWeight: '700', color: 'rgba(255,255,255,0.85)', fontFamily: 'sans' },
  studentName: { fontSize: '3.8mm', fontWeight: '900', color: '#111827',              fontFamily: 'sans' },
  school:      { fontSize: '1.9mm', fontWeight: '900', color: '#1A3A8F',              fontFamily: 'sans' },
  fieldLabel:  { fontSize: '1.5mm', fontWeight: '700', color: '#C41E3A',              fontFamily: 'sans' },
  fieldValue:  { fontSize: '2.1mm', fontWeight: '700', color: '#111827',              fontFamily: 'mono' },
  accentValue: { fontSize: '2.2mm', fontWeight: '800', color: '#1A3A8F',              fontFamily: 'mono' },
  footer:      { fontSize: '1.5mm', fontWeight: '600', color: '#9ca3af',              fontFamily: 'sans' },
  cardLabel:   { fontSize: '1.6mm', fontWeight: '900', color: '#ffffff',              fontFamily: 'sans' },
};

const DEFAULT_CONFIG: CardConfig = {
  accentColor: '#1A3A8F', headerStyle: 'band',
  orgName: 'RILLCOD TECHNOLOGIES', orgWebsite: 'www.rillcod.com',
  cardLabel: 'Student Access Card', footerLeft: 'rillcod.com/login', footerRight: 'Student ID',
  cornerRadius: 'sharp', bgColor: '#ffffff', showLogo: true, showPhotoSlot: false, showCardLabel: true,
  badgeMode: 'label', badgeText: '', logoScale: 1, headerScale: 1, codeScale: 1, showCode: true,
  checkNote: 'Scan the QR or enter this code at rillcod.com/result-check to confirm this card.',
  showCheckNote: true,
  cardOrientation: 'portrait', width: '54mm', height: '85.6mm',
  fields: DEFAULT_FIELDS, typo: DEFAULT_TYPO,
};

const ROLE_PRESETS: Record<'student'|'parent'|'teacher', Partial<CardConfig>> = {
  student: { cardLabel: 'Student Access Card', footerRight: 'Student ID' },
  parent: {
    cardLabel: 'Parent Access Card', footerRight: 'Parent ID',
    fields: DEFAULT_FIELDS.map(f => {
      if (f.key === 'password')  return { ...f, visible: true, label: 'Temporary Password' };
      if (f.key === 'studentId') return { ...f, visible: true, label: 'Parent ID' };
      if (f.key === 'programme') return { ...f, visible: false };
      if (f.key === 'className') return { ...f, visible: false };
      if (f.key === 'section')   return { ...f, visible: false };
      if (f.key === 'school')    return { ...f, visible: true, label: 'Home School' };
      return f;
    }),
  },
  teacher: {
    cardLabel: 'Teacher Access Card', footerRight: 'Staff ID',
    fields: DEFAULT_FIELDS.map(f => {
      if (f.key === 'password')  return { ...f, visible: true, label: 'Temporary Password' };
      if (f.key === 'studentId') return { ...f, visible: true, label: 'Staff ID' };
      if (f.key === 'programme') return { ...f, visible: true, label: 'Department' };
      if (f.key === 'className') return { ...f, visible: true, label: 'Role' };
      if (f.key === 'section')   return { ...f, visible: false };
      return f;
    }),
  },
};

// Single source of truth for turning a saved config (or nothing) into a complete CardConfig.
// Used by BOTH the Design tab and the Manage tab so their cards render identically — the
// Manage tab previously used a stripped fallback, which made its cards diverge from Design.
function buildCardConfig(rawConfig: any, type: CardType): CardConfig {
  const preset = ROLE_PRESETS[type];
  if (!rawConfig) {
    return { ...DEFAULT_CONFIG, ...preset, fields: (preset.fields as FieldConfig[]) ?? DEFAULT_FIELDS };
  }
  const parsed: any = { ...rawConfig };
  if (parsed.fields) {
    parsed.fields = DEFAULT_FIELDS.map((def) => {
      const stored = parsed.fields.find((f: FieldConfig) => f.key === def.key);
      if (!stored) return def;
      // Saved designs from the brief "Grade Level" label → restore "Class".
      const label = stored.key === 'className' && stored.label === 'Grade Level' ? 'Class' : stored.label;
      return { ...def, ...stored, label };
    });
  }
  if (parsed.typo) parsed.typo = { ...DEFAULT_TYPO, ...parsed.typo };
  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    ...Object.fromEntries(Object.entries(preset).filter(([k]) => !parsed[k])),
  } as CardConfig;
}

const TEMPLATES = [
  { name: 'Navy Band',     color: '#1A3A8F', style: 'band'    as const },
  { name: 'Indigo',        color: '#4f46e5', style: 'band'    as const },
  { name: 'Emerald',       color: '#059669', style: 'band'    as const },
  { name: 'Crimson',       color: '#C41E3A', style: 'band'    as const },
  { name: 'Violet',        color: '#7c3aed', style: 'band'    as const },
  { name: 'Slate Dark',    color: '#1e293b', style: 'band'    as const },
  { name: 'Royal Blue',    color: '#1d4ed8', style: 'band'    as const },
  { name: 'Teal Border',   color: '#0f766e', style: 'border'  as const },
  { name: 'Navy Border',   color: '#1A3A8F', style: 'border'  as const },
  { name: 'Minimal Slate', color: '#374151', style: 'minimal' as const },
  { name: 'Minimal Navy',  color: '#1A3A8F', style: 'minimal' as const },
  { name: 'Gold',          color: '#b45309', style: 'band'    as const },
];

const PRESET_COLORS = [
  '#1A3A8F','#C41E3A','#4f46e5','#059669','#e11d48',
  '#1e293b','#d97706','#7c3aed','#0f766e','#15803d','#b45309','#1d4ed8',
];

const SAMPLE = {
  name: 'ADAEZE OKONKWO', school: 'KEY TO SUCCESS EDUCATION CENTRE',
  email: 'adaeze.okonkwo@rillcod.com', password: 'Abc@12345',
  programme: 'Advanced STEM Track', gradeLevel: 'JSS 1', section: 'Alpha · Teen Dev',
  id: 'RC-A1B2C3D4',
};

const STATUS_META: Record<string,{label:string;color:string;bar:string}> = {
  active:   { label:'Active',     color:'text-emerald-900 bg-emerald-100 border-emerald-300 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-500/25', bar:'bg-emerald-500' },
  revoked:  { label:'Revoked',    color:'text-rose-900 bg-rose-100 border-rose-300 dark:text-rose-300 dark:bg-rose-500/15 dark:border-rose-500/25',          bar:'bg-rose-500'   },
  expired:  { label:'Expired',    color:'text-amber-950 bg-amber-100 border-amber-300 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/25',       bar:'bg-amber-500'  },
  unissued: { label:'Not issued', color:'text-muted-foreground bg-muted border-border',             bar:'bg-border'  },
};

// ─── Helper Components ────────────────────────────────────────────────────────

function QrPlaceholder({ size = 60, color = '#374151' }: { size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} style={{ display:'block' }}>
      <rect x="5"  y="5"  width="38" height="38" fill="none" stroke={color} strokeWidth="5"/>
      <rect x="15" y="15" width="18" height="18" fill={color}/>
      <rect x="57" y="5"  width="38" height="38" fill="none" stroke={color} strokeWidth="5"/>
      <rect x="67" y="15" width="18" height="18" fill={color}/>
      <rect x="5"  y="57" width="38" height="38" fill="none" stroke={color} strokeWidth="5"/>
      <rect x="15" y="67" width="18" height="18" fill={color}/>
      <rect x="57" y="57" width="8"  height="8"  fill={color}/>
      <rect x="70" y="57" width="8"  height="8"  fill={color}/>
      <rect x="83" y="57" width="8"  height="8"  fill={color}/>
      <rect x="57" y="70" width="8"  height="8"  fill={color}/>
      <rect x="83" y="70" width="8"  height="8"  fill={color}/>
      <rect x="57" y="83" width="8"  height="8"  fill={color}/>
      <rect x="70" y="83" width="8"  height="8"  fill={color}/>
      <rect x="83" y="83" width="8"  height="8"  fill={color}/>
    </svg>
  );
}

function SidebarSection({ title, icon, children, open, onToggle }: {
  title: string; icon?: React.ReactNode; children: React.ReactNode; open: boolean; onToggle: () => void;
}) {
  return (
    <div className="border-b border-border">
      <button onClick={onToggle} className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-muted/50 transition-colors">
        {icon && <span className="text-muted-foreground/60">{icon}</span>}
        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex-1">{title}</span>
        {open ? <ChevronUpIcon className="w-3.5 h-3.5 text-muted-foreground/40" /> : <ChevronDownIcon className="w-3.5 h-3.5 text-muted-foreground/40" />}
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </div>
  );
}

// ─── Card Preview (Design tab live preview) ───────────────────────────────────

function CardPreview({ cfg, scale = 1.25 }: { cfg: CardConfig; scale?: number }) {
  const acc = cfg.accentColor;
  const vis = (key: FieldKey) => cfg.fields.find(f => f.key === key)?.visible ?? false;
  const lbl = (key: FieldKey) => cfg.fields.find(f => f.key === key)?.label ?? key;
  // Class (canonical grade) shows as a body field — except when the header badge already shows it.
  const infoFields = cfg.fields.filter(f => f.visible && f.key !== 'qr' && !(f.key === 'className' && (cfg.badgeMode ?? 'label') === 'class'));
  const expDate = new Date(Date.now() + 365*24*60*60*1000).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
  const sampleVal = (key: FieldKey): string => ({school:SAMPLE.school,className:SAMPLE.gradeLevel,section:SAMPLE.section,email:SAMPLE.email,password:SAMPLE.password,programme:SAMPLE.programme,studentId:SAMPLE.id,qr:'',expiry:expDate}[key]??'');
  const t = cfg.typo;
  const badgeMode = cfg.badgeMode ?? 'label';
  const badge = badgeMode==='class' ? SAMPLE.gradeLevel : badgeMode==='custom' ? (cfg.badgeText||'') : cfg.cardLabel;
  const showBadge = cfg.showCardLabel!==false && !!badge;
  const badgeColor = cfg.typo?.cardLabel?.color;
  const logoScale = cfg.logoScale ?? 1;
  const headerScale = cfg.headerScale ?? 1;
  const ff = (fam: string) => fam === 'mono' ? 'monospace' : "'Inter','Segoe UI',system-ui,sans-serif";
  /** Scale a CSS length that carries its unit, e.g. '2.5mm' * 1.6 -> '4mm'. */
  const scaleLen = (value: string, factor: number) => {
    const m = /^\s*([\d.]+)\s*([a-z%]*)\s*$/i.exec(value);
    return m ? `${Math.round(parseFloat(m[1]) * factor * 100) / 100}${m[2]}` : value;
  };
  const ts = (s: TypoStyle, extra?: React.CSSProperties): React.CSSProperties => ({
    fontSize:s.fontSize, fontWeight:parseInt(s.fontWeight), color:s.color, fontFamily:ff(s.fontFamily), ...extra,
  });
  const isAccentField = (k: FieldKey) => ['password','studentId','programme','expiry'].includes(k);

  const Header = () => {
    if (cfg.headerStyle === 'band') return (
      <div style={{background:acc,padding:`${8*headerScale}px 12px`,display:'flex',alignItems:'center',gap:7}}>
        <div style={{width:18*logoScale,height:18*logoScale,background:'rgba(255,255,255,0.3)',borderRadius:2,flexShrink:0}}/>
        <div>
          <div style={ts(t.orgName,{textTransform:'uppercase',lineHeight:1})}>{cfg.orgName}</div>
          <div style={ts(t.orgWebsite,{marginTop:2})}>{cfg.orgWebsite}</div>
        </div>
        {showBadge && <div style={{marginLeft:'auto',background:'rgba(0,0,0,0.22)',color:badgeColor||'#fff',padding:'2px 7px',fontSize:8,fontWeight:900,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
      </div>
    );
    if (cfg.headerStyle === 'border') return (
      <div style={{display:'flex',alignItems:'center',gap:7,padding:`${7*headerScale}px 10px`,borderBottom:'1px solid #f3f4f6'}}>
        <div style={{width:16*logoScale,height:16*logoScale,background:'#e5e7eb',borderRadius:2,flexShrink:0}}/>
        <div>
          <div style={ts(t.orgName,{textTransform:'uppercase',lineHeight:1,color:'#111'})}>{cfg.orgName}</div>
          <div style={ts(t.orgWebsite,{marginTop:1,color:acc})}>{cfg.orgWebsite}</div>
        </div>
        {showBadge && <div style={{marginLeft:'auto',background:acc,color:badgeColor||'#fff',padding:'2px 7px',fontSize:7,fontWeight:900,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
      </div>
    );
    return (
      <div style={{display:'flex',alignItems:'center',gap:7,padding:`${7*headerScale}px 10px`,borderBottom:`2px solid ${acc}`}}>
        <div style={{width:14*logoScale,height:14*logoScale,background:'#e5e7eb',borderRadius:2,flexShrink:0}}/>
        <div style={ts(t.orgName,{textTransform:'uppercase',color:'#111'})}>{cfg.orgName}</div>
        {showBadge && <div style={{marginLeft:'auto',fontSize:7,fontWeight:900,color:badgeColor||acc,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
      </div>
    );
  };

  const radius = cfg.cornerRadius === 'pill' ? 24 : cfg.cornerRadius === 'rounded' ? 12 : 0;

  return (
    <div style={{border:'1px solid #d1d5db',borderLeft:cfg.headerStyle==='border'?`4px solid ${acc}`:'1px solid #d1d5db',borderRadius:radius,width:cfg.width,height:cfg.height,display:'flex',flexDirection:'column',overflow:'hidden',background:cfg.bgColor||'#fff',color:'#111827',boxShadow:'0 20px 40px rgba(0,0,0,0.15)',margin:'0 auto',transform:`scale(${scale})`,transformOrigin:'center center'}}>
      <Header />
      <div style={{display:'flex',flex:1,overflow:'hidden'}}>
        <div style={{flex:1,padding:'10px 12px',display:'flex',flexDirection:'column',gap:5,borderRight:vis('qr')?'1px solid #f3f4f6':'none',overflow:'hidden'}}>
          <div style={{display:'flex',alignItems:'flex-start',gap:8}}>
            {cfg.showPhotoSlot && (
              <div style={{width:38,height:48,background:'#f3f4f6',border:'1px solid #e5e7eb',borderRadius:3,display:'flex',alignItems:'center',justifyContent:'center',fontSize:6,fontWeight:900,color:'#9ca3af',letterSpacing:0.5,flexShrink:0}}>PHOTO</div>
            )}
            <div style={ts(t.studentName,{textTransform:'uppercase',lineHeight:1.15})}>{SAMPLE.name}</div>
          </div>
          <div style={{height:1,background:'#f3f4f6'}}/>
          <div style={{display:'flex',flexDirection:'column',gap:4,overflow:'hidden'}}>
            {infoFields.map(f => (
              <div key={f.key} style={{display:'flex',flexDirection:'column',gap:1}}>
                <div style={ts(t.fieldLabel,{textTransform:'uppercase',letterSpacing:0.5})}>{f.label}</div>
                <div style={ts(isAccentField(f.key)?t.accentValue:f.key==='school'?t.school:t.fieldValue,{wordBreak:'break-all',lineHeight:1.1})}>{sampleVal(f.key)}</div>
              </div>
            ))}
          </div>
        </div>
        {vis('qr') && (
          <div style={{width:'30%',minWidth:'25mm',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:5,padding:'10px 8px',background:'#fafafa',flexShrink:0}}>
            <QrPlaceholder size={Math.round(54*(cfg.qrScale??1))} color={acc}/>
            <div style={ts(t.footer,{textTransform:'uppercase',letterSpacing:0.5,textAlign:'center'})}>Scan to verify</div>
            {cfg.showCode!==false && (
              <div style={ts(t.accentValue,{textAlign:'center',fontSize:scaleLen(t.accentValue.fontSize,cfg.codeScale??1),lineHeight:1.15,wordBreak:'break-all'})}>{SAMPLE.id}</div>
            )}
          </div>
        )}
      </div>
      {cfg.showCheckNote!==false && !!cfg.checkNote && (
        <div style={{padding:'3px 12px',borderTop:'1px solid #f3f4f6',background:'#fafafa',textAlign:'center'}}>
          <span style={ts(t.footer,{lineHeight:1.3})}>{cfg.checkNote}</span>
        </div>
      )}
      <div style={{display:'flex',justifyContent:'space-between',padding:'4px 12px',borderTop:'1px solid #f3f4f6',background:'#fafafa'}}>
        <span style={ts(t.footer)}>{cfg.footerLeft}</span>
        <span style={ts(t.footer,{fontFamily:'monospace',fontWeight:700,color:'#374151'})}>{cfg.footerRight==='Student ID'?SAMPLE.id:cfg.footerRight}</span>
      </div>
    </div>
  );
}

// ─── Manage Tab – Roster table (name + class + RC) ───────────────────────────

function RosterClassInstructions({ className }: { className?: string }) {
  const label = className ? `Distribution guide — ${className}` : 'Distribution guide';
  return (
    <div className="border-b border-border/60 bg-muted/20 overflow-hidden">
      <p className="text-[9px] font-black uppercase tracking-widest text-foreground text-center py-2 border-b border-border/60 bg-muted/40">{label}</p>
      <div className="grid grid-cols-2 text-[11px] text-muted-foreground">
        <div className="border-r border-border/60 bg-indigo-50/40 dark:bg-indigo-950/20">
          <p className="text-[9px] font-black uppercase tracking-widest text-indigo-900 dark:text-indigo-200 px-3 py-1.5 border-b border-border/50 bg-indigo-100/80 dark:bg-indigo-900/30">{ROSTER_EDUCATOR_HEADING}</p>
          <div className="px-3 py-2">
            <p className="text-[10px] italic text-muted-foreground mb-2 leading-relaxed">{ROSTER_EDUCATOR_NOTE}</p>
            <ol className="list-decimal list-inside space-y-1 leading-relaxed">
              {ROSTER_EDUCATOR_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
        <div className="bg-emerald-50/30 dark:bg-emerald-950/15">
          <p className="text-[9px] font-black uppercase tracking-widest text-emerald-900 dark:text-emerald-200 px-3 py-1.5 border-b border-border/50 bg-emerald-100/80 dark:bg-emerald-900/30">{ROSTER_PARENT_HEADING}</p>
          <div className="px-3 py-2">
            <ol className="list-decimal list-inside space-y-1 leading-relaxed">
              {ROSTER_PARENT_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

function ManageRosterTable({
  rows,
  className,
  hideClassColumn = false,
  compact = false,
}: {
  rows: StudentRosterRow[];
  className?: string;
  hideClassColumn?: boolean;
  compact?: boolean;
}) {
  if (!rows.length) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
        No student RC numbers in this selection.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border overflow-hidden bg-card shadow-sm">
      {className && !compact && (
        <div className="border-b border-primary/20 bg-primary/5 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[9px] font-black uppercase tracking-[0.14em] text-primary shrink-0">Official RC Roster</span>
            <span className="text-[10px] font-black uppercase tracking-widest text-foreground truncate">Class: {className}</span>
            <span className="text-[10px] text-muted-foreground ml-auto shrink-0">{rows.length} student{rows.length === 1 ? '' : 's'}</span>
          </div>
        </div>
      )}
      {!compact && <RosterClassInstructions className={className} />}
      <ul className="sm:hidden divide-y divide-border">
        {rows.map((row, index) => (
          <li key={`${row.rcNumber}-${index}`} className="p-3.5 space-y-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 text-[11px] font-black text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold leading-snug text-foreground">{row.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {[row.className, formatRosterSectionDisplay(row.section)].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pl-8">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(row.rcNumber);
                  toast.success(`Copied ${row.rcDisplay}`);
                }}
                title="Tap to copy RC number"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 font-mono text-xs font-black tracking-wide text-primary active:scale-[0.98]"
              >
                <span>{row.rcDisplay}</span>
                <ClipboardIcon className="h-3.5 w-3.5 opacity-75" />
              </button>
              <button
                type="button"
                onClick={() => void shareHolderCard({
                  name: row.name,
                  rcNumber: row.rcNumber,
                  rcDisplay: row.rcDisplay,
                  className: row.className,
                })}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1 text-xs font-bold text-white shadow-sm transition-colors"
              >
                Send
              </button>
            </div>
          </li>
        ))}
      </ul>
      {/* pan-x+y so mobile can scroll the page vertically while still swiping the wide table sideways */}
      <div className="hidden sm:block overflow-x-auto scrollbar-thin touch-pan-x touch-pan-y">
        <table className="w-full min-w-[600px] sm:min-w-[640px] text-left text-sm">
          <thead className="bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-widest">
            <tr>
              <th className={`${compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'} w-12 text-center`}>#</th>
              <th className={compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'}>Student Name</th>
              {!hideClassColumn && <th className={compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'}>Class</th>}
              <th className={compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'}>Section</th>
              <th className={`${compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'} text-center`}>RC Number</th>
              <th className={`${compact ? 'px-2.5 py-2 sm:px-3 sm:py-2' : 'px-3 py-2.5 sm:px-4 sm:py-3'} text-right`}>Share</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((row, index) => (
              <tr key={`${row.name}-${row.rcNumber}-${index}`} className={`hover:bg-muted/30 ${index % 2 === 1 ? 'bg-muted/20' : ''}`}>
                <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} text-center text-muted-foreground font-semibold text-xs`}>{index + 1}</td>
                <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} font-semibold text-foreground text-xs`}>{row.name}</td>
                {!hideClassColumn && <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} text-foreground text-xs`}>{row.className || '—'}</td>}
                <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} text-muted-foreground text-xs text-center font-semibold whitespace-nowrap`}>{formatRosterSectionDisplay(row.section)}</td>
                <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} text-center`}>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(row.rcNumber);
                      toast.success(`Copied ${row.rcDisplay}`);
                    }}
                    title="Click to copy RC code"
                    className="inline-flex items-center gap-1 font-mono font-bold tracking-wider text-primary bg-primary/10 hover:bg-primary/20 px-2 py-0.5 rounded text-[11px] transition-colors"
                  >
                    {row.rcDisplay}
                    <ClipboardIcon className="w-3 h-3 opacity-70" />
                  </button>
                </td>
                <td className={`${compact ? 'px-2.5 py-1.5 sm:px-3 sm:py-1.5' : 'px-3 py-2 sm:px-4 sm:py-3'} text-right`}>
                  <button
                    type="button"
                    onClick={() => void shareHolderCard({
                      name: row.name,
                      rcNumber: row.rcNumber,
                      rcDisplay: row.rcDisplay,
                      className: row.className,
                    })}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 transition-colors"
                  >
                    Send
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!compact && (
      <div className="border-t border-border/60 px-3 py-2 text-[10px] italic text-muted-foreground leading-relaxed">
        {ROSTER_LEGACY_NOTE}
      </div>
      )}
    </div>
  );
}

// ─── Manage Tab – Mini Card Preview ──────────────────────────────────────────

function ManageCardPreview({ r, config, dbCardsMap, selectedIds, toggleSelected, issueCard, updateCardStatus, reissueCard, isIssuingIds, isRevokingIds, printSingle, canDelete, permanentlyDeleteHolder, isDeletingIds }: {
  r: CardRecord; config: any; dbCardsMap: Map<string,DbCard>; selectedIds: Set<string>;
  toggleSelected: (id:string)=>void; issueCard: (r:CardRecord)=>void;
  updateCardStatus: (r:CardRecord,c:DbCard,s:'active'|'revoked')=>void;
  reissueCard: (r:CardRecord,c:DbCard)=>void;
  isIssuingIds: Set<string>; isRevokingIds: Set<string>; printSingle: (r:CardRecord)=>void;
  canDelete: boolean; permanentlyDeleteHolder: (r: CardRecord) => void; isDeletingIds: Set<string>;
}) {
  const dbCard = dbCardsMap.get(r.id);
  const status = dbCard ? dbCard.status : 'unissued';
  const sm = STATUS_META[status] || STATUS_META.unissued;
  const isSelected = selectedIds.has(r.id);
  const isIssuing  = isIssuingIds.has(r.id);
  const isRevoking = isRevokingIds.has(r.id);
  const isDeleting = isDeletingIds.has(r.id);
  const acc = config.accentColor || '#1A3A8F';
  const hStyle = config.headerStyle || 'band';
  const badgeMode = config.badgeMode ?? 'label';
  const badge = badgeMode==='class' ? (r.gradeLevel||'') : badgeMode==='custom' ? (config.badgeText||'') : config.cardLabel;
  const showBadge = config.showCardLabel!==false && !!badge;
  const gradeField = config.fields?.find((f: FieldConfig) => f.key === 'className');
  const sectionField = config.fields?.find((f: FieldConfig) => f.key === 'section');
  const showGrade = gradeField?.visible !== false && r.gradeLevel && badgeMode !== 'class';
  const showSection = sectionField?.visible !== false && r.sectionClass;
  const badgeColor = config.typo?.cardLabel?.color;
  // RC-XXXXXXXX is the one canonical card code — students use the deterministic student
  // code, others use their card's RC verification_code. Never CARD-…/card_number.
  const code  = r.roleLabel==='Student' ? accessCardCodeForStudent(r.id) : (dbCard?.verification_code ?? accessCardCodeForStudent(r.id));
  const verifyUrl = `${window.location.origin}/result-check/${code}?via=qr`;

  return (
    <div className={`flex flex-col rounded-xl overflow-hidden border transition-all bg-card ${isSelected?'border-primary ring-1 ring-primary/40':'border-border hover:border-muted-foreground/30'}`}>
      <div className={`h-1 w-full ${sm.bar}`}/>
      <div className="flex-1 bg-white text-[#111827] max-w-full overflow-hidden" style={{fontFamily:'Inter,system-ui,sans-serif',backgroundColor:config.bgColor||'#fff'}}>
        {hStyle==='band'&&(
          <div style={{background:acc,padding:'7px 10px',display:'flex',alignItems:'center',gap:6}}>
            <div style={{width:18,height:18,background:'rgba(255,255,255,0.25)',borderRadius:2,flexShrink:0}}/>
            <div style={{flex:1,overflow:'hidden'}}>
              <div style={{fontSize:8,fontWeight:900,color:'#fff',textTransform:'uppercase',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{config.orgName}</div>
              <div style={{fontSize:6,color:'rgba(255,255,255,0.8)',fontWeight:700,marginTop:1}}>{config.orgWebsite}</div>
            </div>
            {showBadge && <div style={{background:'rgba(0,0,0,0.22)',color:badgeColor||'#fff',padding:'2px 6px',fontSize:6,fontWeight:900,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
          </div>
        )}
        {hStyle==='border'&&(
          <div style={{borderLeft:`3px solid ${acc}`,padding:'6px 10px',display:'flex',alignItems:'center',gap:6,borderBottom:'1px solid #f3f4f6'}}>
            <div style={{flex:1}}>
              <div style={{fontSize:8,fontWeight:900,color:'#111',textTransform:'uppercase'}}>{config.orgName}</div>
              <div style={{fontSize:6,color:acc,fontWeight:700,marginTop:1}}>{config.orgWebsite}</div>
            </div>
            {showBadge && <div style={{background:acc,color:badgeColor||'#fff',padding:'2px 6px',fontSize:6,fontWeight:900,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
          </div>
        )}
        {hStyle==='minimal'&&(
          <div style={{borderBottom:`2px solid ${acc}`,padding:'6px 10px',display:'flex',alignItems:'center',gap:6}}>
            <div style={{flex:1,fontSize:8,fontWeight:900,color:'#111',textTransform:'uppercase',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{config.orgName}</div>
            {showBadge && <div style={{fontSize:7,fontWeight:900,color:badgeColor||acc,textTransform:'uppercase',flexShrink:0}}>{badge}</div>}
          </div>
        )}
        <div style={{display:'flex',minHeight:80}}>
          <div style={{flex:1,padding:'8px 10px',display:'flex',flexDirection:'column',gap:3,borderRight:'1px solid #f3f4f6',overflow:'hidden'}}>
            <div style={{fontSize:12,fontWeight:900,color:'#111',textTransform:'uppercase',lineHeight:1.2,wordBreak:'break-word'}}>{r.name}{r.isHidden && <span style={{marginLeft:4,fontSize:7,color:'#be123c'}}>(hidden)</span>}</div>
            <div style={{fontSize:7,fontWeight:700,color:acc,textTransform:'uppercase',letterSpacing:0.5}}>{r.roleLabel}</div>
            <div style={{height:1,background:'#f3f4f6',margin:'2px 0'}}/>
            <div><div style={{fontSize:6,color:'#9ca3af',textTransform:'uppercase',fontWeight:700}}>School</div>
              <div style={{fontSize:8,fontWeight:800,fontFamily:'monospace',color:acc,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{r.school}</div>
            </div>
            {showGrade&&<div><div style={{fontSize:6,color:'#9ca3af',textTransform:'uppercase',fontWeight:700}}>{gradeField?.label||'Class'}</div>
              <div style={{fontSize:8,fontWeight:700,color:'#111'}}>{r.gradeLevel}</div>
            </div>}
            {showSection&&<div><div style={{fontSize:6,color:'#9ca3af',textTransform:'uppercase',fontWeight:700}}>{sectionField?.label||'Section'}</div>
              <div style={{fontSize:8,fontWeight:700,color:'#111'}}>{r.sectionClass}</div>
            </div>}
            {r.badge&&r.badge!==r.gradeLevel&&r.badge!==r.sectionClass&&<div style={{marginTop:2,display:'inline-block',background:`${acc}18`,border:`1px solid ${acc}40`,color:acc,fontSize:6,fontWeight:800,padding:'1px 5px',textTransform:'uppercase'}}>{r.badge}</div>}
          </div>
          <div style={{width:Math.max(60,Math.round(42*(config.qrScale??1))+18,Math.round(48*(config.codeScale??1))),display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:3,padding:'6px 4px',background:'#fafafa',flexShrink:0}}>
            <LocalQr data={verifyUrl} size={HD_QR_EMBED_PX} style={{width:Math.round(42*(config.qrScale??1)),height:Math.round(42*(config.qrScale??1)),border:'1px solid #e5e7eb'}}/>
            {config.showCode!==false && <div style={{fontSize:Math.round(6*(config.codeScale??1)*10)/10,lineHeight:1.15,fontWeight:900,fontFamily:'monospace',color:acc,textAlign:'center',wordBreak:'break-all'}}>{code}</div>}
          </div>
        </div>
        {config.showCheckNote!==false && !!config.checkNote && (
          /* How to verify, in plain words — so the card explains itself without training. */
          <div style={{padding:'3px 10px',borderTop:'1px solid #f3f4f6',fontSize:5.5,lineHeight:1.3,color:'#6b7280',fontWeight:600,background:'#fafafa',textAlign:'center'}}>
            {config.checkNote}
          </div>
        )}
        <div style={{display:'flex',justifyContent:'space-between',padding:'4px 10px',borderTop:'1px solid #f3f4f6',fontSize:6,color:'#9ca3af',fontWeight:600,background:'#fafafa'}}>
          <span>{config.footerLeft}</span>
          <span style={{fontFamily:'monospace',color:'#374151',fontWeight:900}}>{config.cardLabel}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 p-2 bg-muted/50 border-t border-border">
        <button onClick={()=>toggleSelected(r.id)} title={isSelected?'Deselect':'Select'}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${isSelected?'bg-primary border-primary text-primary-foreground':'border-border text-muted-foreground hover:border-primary/50 hover:text-primary bg-background'}`}>
          <svg width="11" height="11" viewBox="0 0 10 10" fill="none">
            {isSelected&&<path d="M2 5l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>}
            {!isSelected&&<rect x="1" y="1" width="8" height="8" rx="1" stroke="currentColor" strokeWidth="1"/>}
          </svg>
        </button>
        <button onClick={()=>printSingle(r)} title="Print this card"
          className="w-8 h-8 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center shrink-0 transition-colors bg-background">
          <PrinterIcon className="w-4 h-4"/>
        </button>
        <button
          type="button"
          onClick={() => void shareHolderCard({
            name: r.name,
            rcNumber: code,
            rcDisplay: formatAccessCardCodeDisplay(code),
            className: r.gradeLevel || r.roleLabel,
            school: r.school,
          })}
          title="Send RC card & result link via WhatsApp or Share"
          className="px-2.5 h-8 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase tracking-wide flex items-center justify-center shrink-0 transition-colors"
        >
          Send
        </button>
        <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1.5 rounded-md border shrink-0 ${sm.color}`}>{sm.label}</span>
        <div className="flex items-center gap-1.5 ml-auto">
          {!dbCard&&(
            <button onClick={()=>issueCard(r)} disabled={isIssuing}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-wide hover:bg-primary/90 disabled:opacity-50 transition-colors shrink-0">
              {isIssuing?<span className="w-2.5 h-2.5 border border-primary-foreground border-t-transparent rounded-full animate-spin"/>:'+'}
              Issue
            </button>
          )}
          {dbCard?.status==='revoked'&&(
            <button onClick={()=>updateCardStatus(r,dbCard,'active')} disabled={isRevoking}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase tracking-wide hover:bg-emerald-500/25 disabled:opacity-50 transition-colors shrink-0">
              {isRevoking?<span className="w-2.5 h-2.5 border border-emerald-500 border-t-transparent rounded-full animate-spin"/>:'↑'}
              Restore
            </button>
          )}
          {dbCard?.status==='active'&&(
            <>
              <button onClick={()=>{if(confirm(`Reissue card for ${r.name}? The current card stops working and a new card number + QR code are generated (e.g. for a lost or damaged card).`))reissueCard(r,dbCard)}} disabled={isRevoking}
                title="Replace lost/damaged card — old codes stop verifying"
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase tracking-wide hover:bg-amber-500/20 disabled:opacity-50 transition-colors shrink-0">
                {isRevoking?<span className="w-2.5 h-2.5 border border-amber-500 border-t-transparent rounded-full animate-spin"/>:'↻'}
                Reissue
              </button>
              <button onClick={()=>{if(confirm(`Revoke card for ${r.name}?`))updateCardStatus(r,dbCard,'revoked')}} disabled={isRevoking}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[10px] font-black uppercase tracking-wide hover:bg-rose-500/20 disabled:opacity-50 transition-colors shrink-0">
                {isRevoking?<span className="w-2.5 h-2.5 border border-rose-500 border-t-transparent rounded-full animate-spin"/>:'×'}
                Revoke
              </button>
            </>
          )}
          {canDelete && (
            <button onClick={()=>permanentlyDeleteHolder(r)} disabled={isDeleting} title="Permanently delete this account and all records"
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600/15 border border-rose-600/35 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase tracking-wide hover:bg-rose-600/25 disabled:opacity-50 transition-colors shrink-0">
              {isDeleting ? <span className="w-2.5 h-2.5 border border-rose-600 border-t-transparent rounded-full animate-spin"/> : <TrashIcon className="w-3.5 h-3.5"/>}
              Wipe
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Manage Tab – modern compact LIST row (default view; grid is opt-in) ──────
function ManageCardRow({ r, dbCardsMap, selectedIds, toggleSelected, issueCard, updateCardStatus, reissueCard, isIssuingIds, isRevokingIds, printSingle, canDelete, permanentlyDeleteHolder, isDeletingIds }: {
  r: CardRecord; dbCardsMap: Map<string,DbCard>; selectedIds: Set<string>;
  toggleSelected: (id:string)=>void; issueCard: (r:CardRecord)=>void;
  updateCardStatus: (r:CardRecord,c:DbCard,s:'active'|'revoked')=>void;
  reissueCard: (r:CardRecord,c:DbCard)=>void;
  isIssuingIds: Set<string>; isRevokingIds: Set<string>; printSingle: (r:CardRecord)=>void;
  canDelete: boolean; permanentlyDeleteHolder: (r: CardRecord) => void; isDeletingIds: Set<string>;
}) {
  const dbCard = dbCardsMap.get(r.id);
  const status = dbCard ? dbCard.status : 'unissued';
  const sm = STATUS_META[status] || STATUS_META.unissued;
  const isSelected = selectedIds.has(r.id);
  const isIssuing = isIssuingIds.has(r.id);
  const isRevoking = isRevokingIds.has(r.id);
  const isDeleting = isDeletingIds.has(r.id);
  const rcCode = r.roleLabel === 'Student'
    ? accessCardCodeForStudent(r.id)
    : (dbCard?.verification_code ?? accessCardCodeForStudent(r.id));
  const initials = (r.name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || '?';

  return (
    <div className={`group flex flex-col gap-2.5 px-3.5 py-3 transition-colors sm:flex-row sm:items-center sm:gap-3 ${isSelected ? 'bg-primary/5' : ''} ${r.isHidden ? 'bg-rose-500/5' : ''} hover:bg-muted/35`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={() => toggleSelected(r.id)}
          aria-label={isSelected ? `Deselect ${r.name}` : `Select ${r.name}`}
          className={`w-5 h-5 rounded-md border flex-shrink-0 flex items-center justify-center transition-all ${isSelected ? 'bg-primary border-primary shadow-sm' : 'border-border hover:border-primary/60 bg-background'}`}
        >
          {isSelected && <span className="text-primary-foreground text-[9px] font-black">✓</span>}
        </button>
        <div className="hidden xs:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/15 text-[11px] font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-bold text-foreground break-words leading-snug">
              {r.name}
              {r.isHidden && <span className="ml-1.5 text-[9px] font-black uppercase tracking-wide text-rose-600 dark:text-rose-400">Hidden</span>}
            </p>
            {r.roleLabel === 'Student' && (
              <span
                title={reportDotTitle(r)}
                className={`w-2 h-2 rounded-full flex-shrink-0 ${reportDotClass(r)}`}
              />
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <span className="truncate">{[r.gradeLevel, r.sectionClass, r.school].filter(Boolean).join(' · ') || r.roleLabel}</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(rcCode);
                toast.success(`Copied ${rcCode}`);
              }}
              title="Click to copy RC code"
              className="inline-flex items-center gap-1 rounded-md border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary hover:bg-primary/15 transition-colors"
            >
              {formatAccessCardCodeDisplay(rcCode)}
              <ClipboardIcon className="w-3 h-3 opacity-70" />
            </button>
          </div>
          <span className={`mt-1.5 inline-flex sm:hidden text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${sm.color}`}>{sm.label}</span>
        </div>
        <span className={`hidden sm:inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${sm.color}`}>{sm.label}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-8 sm:pl-0 sm:flex-shrink-0">
        <button
          type="button"
          onClick={() => printSingle(r)}
          title="Print card"
          aria-label={`Print card for ${r.name}`}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted hover:border-primary/40 transition-colors"
        >
          <PrinterIcon className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Print</span>
        </button>
        <button
          type="button"
          onClick={() => void shareHolderCard({
            name: r.name,
            rcNumber: rcCode,
            rcDisplay: formatAccessCardCodeDisplay(rcCode),
            className: r.gradeLevel || r.roleLabel,
            school: r.school,
          })}
          title="Send RC card & result link via WhatsApp or Share"
          aria-label={`Send RC card for ${r.name}`}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition-colors"
        >
          Send
        </button>
        {r.roleLabel === 'Student' && (
          <>
            {r.classId && (
              <Link
                href={`/dashboard/classes/${r.classId}?operation=roster`}
                title={`Open class ${r.sectionClass || ''}`}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-[11px] font-semibold text-foreground hover:bg-muted transition-colors"
              >
                Class
              </Link>
            )}
            <Link
              href={`/dashboard/reports/builder?student=${r.id}${r.classId ? `&class_id=${r.classId}` : ''}`}
              title="Open student in Result Builder"
              aria-label={`Open result builder for ${r.name}`}
              className="p-1.5 rounded-lg border border-border bg-background text-primary hover:bg-primary/10 transition-colors"
            >
              <DocumentTextIcon className="w-4 h-4" />
            </Link>
          </>
        )}
        {!dbCard && (
          <button type="button" onClick={() => issueCard(r)} disabled={isIssuing} className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold hover:bg-primary/90 disabled:opacity-50 transition-colors shadow-sm">{isIssuing ? '…' : 'Issue'}</button>
        )}
        {dbCard?.status === 'revoked' && (
          <button type="button" onClick={() => updateCardStatus(r, dbCard, 'active')} disabled={isRevoking} className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold disabled:opacity-50 transition-colors">Restore</button>
        )}
        {dbCard?.status === 'active' && (
          <>
            <button type="button" onClick={() => { if (confirm(`Reissue card for ${r.name}? The current card stops working and a new card number + QR code are generated.`)) reissueCard(r, dbCard); }} disabled={isRevoking} title="Replace lost/damaged card" className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-bold hover:bg-amber-500/20 disabled:opacity-50 transition-colors">Reissue</button>
            <button type="button" onClick={() => { if (confirm(`Revoke card for ${r.name}?`)) updateCardStatus(r, dbCard, 'revoked'); }} disabled={isRevoking} className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] font-bold hover:bg-rose-500/20 disabled:opacity-50 transition-colors">Revoke</button>
          </>
        )}
        {canDelete && (
          <button type="button" onClick={() => permanentlyDeleteHolder(r)} disabled={isDeleting} title="Permanently wipe account and all records" aria-label={`Wipe ${r.name}`}
            className="p-1.5 rounded-lg border border-rose-600/30 bg-background text-rose-600 dark:text-rose-400 hover:bg-rose-600/10 disabled:opacity-50 transition-colors">
            {isDeleting ? <span className="w-3.5 h-3.5 border-2 border-rose-500 border-t-transparent rounded-full animate-spin inline-block" /> : <TrashIcon className="w-4 h-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Main Page Component ──────────────────────────────────────────────────────

export default function CardStudioPage() {
  const { profile, isLoading } = useAuth() as any;
  const searchParams = useSearchParams();
  const router = useRouter();

  // ── Tab state ──────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    (searchParams.get('tab') === 'design' ? 'design' : 'manage')
  );

  const switchTab = (t: TabId) => {
    setActiveTab(t);
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.set('tab', t);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  // ── Card type (shared between tabs) ───────────────────────────────────────
  const [cardType, setCardType] = useState<CardType>(() => {
    const t = (searchParams.get('type') || 'student').toLowerCase() as CardType;
    return ['student','parent','teacher'].includes(t) ? t : 'student';
  });

  const applyCardType = (t: CardType) => {
    setCardType(t);
    setSelectedIds(new Set()); setDesignSelectedIds(new Set()); setSelectedRosterGrades(new Set()); setSelectedGrade('all'); setSelectedClass('all'); setReportFilter('all'); setManagePage(1);
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.set('type', t);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  // ── Access ─────────────────────────────────────────────────────────────────
  const isAdmin   = profile?.role === 'admin';
  const isTeacher = profile?.role === 'teacher';
  const isSchool  = profile?.role === 'school';
  const canAccess = isAdmin || isTeacher || isSchool;
  const canDesign = isAdmin || isTeacher;
  const canViewTeacherCards = isAdmin;
  const canDeleteAccounts = cardType === 'student' ? (isAdmin || isTeacher) : isAdmin;
  const schoolLock = isSchool ? String(profile?.school_name || '').trim() : '';

  // ══════════════════════════════════════════════════════════════════════════
  // DESIGN TAB STATE
  // ══════════════════════════════════════════════════════════════════════════
  const [cfg, setCfg] = useState<CardConfig>(DEFAULT_CONFIG);
  const [saved, setSaved] = useState(false);
  const [savingDesign, setSavingDesign] = useState(false);
  const [configError, setConfigError] = useState('');
  const [configLoading, setConfigLoading] = useState(true);
  const [configRetry, setConfigRetry] = useState(0);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [openSections, setOpenSections] = useState<Set<string>>(new Set(['templates','design','fields']));
  const [previewZoom, setPreviewZoom] = useState(1.0);
  const [designStudents, setDesignStudents] = useState<DesignStudent[]>([]);
  const [designStudentsLoading, setDesignStudentsLoading] = useState(false);
  const [designStudentsLoaded, setDesignStudentsLoaded] = useState(false);
  const [designSearch, setDesignSearch] = useState('');
  const [designSelectedIds, setDesignSelectedIds] = useState<Set<string>>(new Set());
  const [designSelectedSchool, setDesignSelectedSchool] = useState('all');
  const [designSelectedGrade, setDesignSelectedGrade] = useState('all');
  const [designSelectedClass, setDesignSelectedClass] = useState('all');
  const [designGroupMode, setDesignGroupMode] = useState<GroupMode>('hierarchy');
  const [designReportFilter, setDesignReportFilter] = useState<ReportFilter>('all');

  // Mobile layout state for design tab: settings panels, preview screen, or generate panel
  const [designSubTab, setDesignSubTab] = useState<'settings' | 'preview' | 'generate'>('preview');

  // Load design config
  useEffect(() => {
    if (!canAccess) return;
    let active = true;
    setConfigLoading(true);
    setConfigError('');
    setSaved(false);
    setLastSaved(null);
    readCardResponse(`/api/admin/settings?type=${cardType}`)
      .then(async r => {
        if (!r.ok) throw new Error('Could not load the saved design.');
        return r.json();
      })
      .then(data => {
        if (!active) return;
        setCfg(buildCardConfig(data?.config, cardType));
      }).catch(() => { if (active) setConfigError('Could not load the saved design. Please retry.'); })
      .finally(() => { if (active) setConfigLoading(false); });
    return () => { active = false; };
  }, [cardType, canAccess, configRetry]);

  const update = (patch: Partial<CardConfig>) => setCfg(prev => ({ ...prev, ...patch }));
  const toggleSection = (s: string) => setOpenSections(prev => {
    const n = new Set(prev);
    if (n.has(s)) n.delete(s); else n.add(s);
    return n;
  });
  const toggleField = (key: FieldKey) => setCfg(prev => ({ ...prev, fields: prev.fields.map(f => f.key === key ? { ...f, visible: !f.visible } : f) }));
  const updateFieldLabel = (key: FieldKey, label: string) => setCfg(prev => ({ ...prev, fields: prev.fields.map(f => f.key === key ? { ...f, label } : f) }));
  const moveField = (index: number, dir: -1|1) => {
    const next = index + dir;
    if (next < 0 || next >= cfg.fields.length) return;
    const arr = [...cfg.fields]; [arr[index], arr[next]] = [arr[next], arr[index]];
    setCfg(prev => ({ ...prev, fields: arr }));
  };
  const updateTypo = (elem: keyof CardConfig['typo'], patch: Partial<TypoStyle>) =>
    // Base on DEFAULT_TYPO so a style missing from an older saved config (e.g. cardLabel)
    // is always complete after an edit.
    setCfg(prev => ({ ...prev, typo: { ...prev.typo, [elem]: { ...DEFAULT_TYPO[elem], ...prev.typo[elem], ...patch } } }));

  const handleSave = async () => {
    if (!isAdmin || savingDesign || configLoading || configError) return;
    setSavingDesign(true);
    try {
      const response = await fetch('/api/admin/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ config:cfg, type:cardType }) });
      if (!response.ok) throw new Error('Design was not saved. Please try again.');
      setSaved(true); setLastSaved(new Date()); setTimeout(() => setSaved(false), 2500);
      toast.success('Design saved!');
    } catch { toast.error('Design was not saved. Your edits are still here.'); }
    finally { setSavingDesign(false); }
  };

  const handleReset = async () => {
    const preset = ROLE_PRESETS[cardType];
    const resetCfg = { ...DEFAULT_CONFIG, ...preset, fields: preset.fields ?? DEFAULT_FIELDS };
    setCfg(resetCfg);
    setSaved(false);
    toast.info('Defaults restored in this preview. The saved design has not changed.');
  };

  const handlePrintSample = async () => {
    const preview = window.open('', '_blank');
    const loadingToast = !preview ? toast.loading('Preparing sample card…') : null;
    if (preview) preview.document.body.textContent = 'Preparing your sample card...';
    try {
    // Use the exact same shared template as real prints so the sample reflects every
    // setting (badge mode, corners, logo/header/QR scale, card-label colour, etc.).
    const holder: PrintCardHolder = {
      id: 'sample',
      full_name: SAMPLE.name,
      email: SAMPLE.email,
      school_name: SAMPLE.school,
      grade: SAMPLE.gradeLevel,
      section_class: SAMPLE.section,
      temp_password: SAMPLE.password,
      card_code: SAMPLE.id,
    };
    const html = await buildBulkPrintHtml([holder], cfg as unknown as PrintCardConfig, window.location.origin, { fixedSize: true, qrHint: 'Scan to verify' });
    if (loadingToast) toast.dismiss(loadingToast);
    if (!preview || !preview.closed) openPrintWindow(html, preview ?? undefined);
    } catch {
      if (loadingToast) toast.dismiss(loadingToast);
      if (preview && !preview.closed) preview.close();
      toast.error('Could not prepare the sample card. Please try again.');
    }
  };

  // Design tab – load students for generate panel
  const loadDesignStudents = (force = false) => {
    if (designStudentsLoaded && !force) return;
    setDesignStudentsLoading(true);
    const hiddenQS = designShowHidden ? '&deleted_only=true' : '';
    readCardResponse('/api/portal-users?role=student&scoped=true&with_reports=1' + hiddenQS + '&t=' + Date.now())
      .then(async r => {
        if (!r.ok) throw new Error('Could not load students. Please retry.');
        return r.json();
      })
      .then(j => {
        setDesignStudents((j.data ?? []).map((s: any) => ({
          id: s.id,
          full_name: s.full_name,
          email: s.email ?? null,
          school_name: s.school_name ?? null,
          grade: s.grade ?? null,
          section_class: s.section_class ?? null,
          has_published_report: !!s.has_published_report,
          has_draft_report: !!s.has_draft_report,
          is_hidden: !!s.is_deleted,
        })));
        setDesignStudentsLoaded(true);
      }).catch(()=>{ toast.error('Could not load students. Please retry.'); }).finally(()=>setDesignStudentsLoading(false));
  };

  // Auto-load Design tab student roster so teachers can segment & print immediately without extra clicks
  useEffect(() => {
    if (activeTab === 'design' && canAccess && !designStudentsLoaded && !designStudentsLoading) {
      loadDesignStudents(false);
    }
  }, [activeTab, canAccess, designStudentsLoaded, designStudentsLoading]); // eslint-disable-line

  const designSchoolLock = isSchool ? String(profile?.school_name||'').trim() : '';
  const designSelectClass = 'w-full px-2 py-1.5 bg-background border border-border text-foreground text-[10px] focus:outline-none focus:border-primary rounded disabled:opacity-50 disabled:cursor-not-allowed';

  const designHierarchyPool = useMemo((): DesignStudent[] => {
    const q = designSearch.trim().toLowerCase();
    return designStudents.filter((s) => {
      const sch = s.school_name?.trim() || '—';
      if (designSchoolLock && sch !== designSchoolLock) return false;
      if (!matchesReportFilter(s, designReportFilter)) return false;
      if (!q) return true;
      return [s.full_name, s.email, s.school_name, s.grade, s.section_class].some((v: unknown) =>
        String(v || '').toLowerCase().includes(q),
      );
    });
  }, [designStudents, designSearch, designSchoolLock, designReportFilter]);

  const designMultiSchool = useMemo(() => {
    const set = new Set<string>();
    designHierarchyPool.forEach((s) => set.add(s.school_name?.trim() || '—'));
    return set.size > 1;
  }, [designHierarchyPool]);

  const showDesignSchoolFilter = !designSchoolLock && (isAdmin || isTeacher) && designMultiSchool;

  const designHierarchyFilter = useMemo((): HierarchyFilterState => ({
    schoolLock: designSchoolLock || undefined,
    school: showDesignSchoolFilter ? designSelectedSchool : 'all',
    grade: designSelectedGrade,
    section: designSelectedClass,
  }), [designSchoolLock, showDesignSchoolFilter, designSelectedSchool, designSelectedGrade, designSelectedClass]);

  const designHierarchySchools = useMemo(
    () => listHierarchySchools(designHierarchyPool, designHierarchyPick, designHierarchyFilter),
    [designHierarchyPool, designHierarchyFilter],
  );
  const designHierarchyGrades = useMemo(
    () => listHierarchyGrades(designHierarchyPool, designHierarchyPick, designHierarchyFilter),
    [designHierarchyPool, designHierarchyFilter],
  );
  const designHierarchySections = useMemo(
    () => listHierarchySections(designHierarchyPool, designHierarchyPick, designHierarchyFilter),
    [designHierarchyPool, designHierarchyFilter],
  );

  const designGradesNeedSchool = showDesignSchoolFilter && designSelectedSchool === 'all';
  const designSectionsNeedClass = designSelectedGrade === 'all' && designHierarchyGrades.length > 1;

  useEffect(() => {
    if (designSelectedGrade !== 'all' && !designHierarchyGrades.includes(designSelectedGrade)) {
      setDesignSelectedGrade('all');
      setDesignSelectedClass('all');
    }
  }, [designHierarchyGrades, designSelectedGrade]);

  useEffect(() => {
    if (
      designSelectedClass !== 'all'
      && designSelectedClass !== '__NONE__'
      && !designHierarchySections.includes(designSelectedClass)
    ) {
      setDesignSelectedClass('all');
    }
  }, [designHierarchySections, designSelectedClass]);

  const designReportCounts = useMemo(() => reportCountsFrom(designHierarchyPool), [designHierarchyPool]);
  const designFiltersActive = designReportFilter !== 'all'
    || designSelectedSchool !== 'all'
    || designSelectedGrade !== 'all'
    || designSelectedClass !== 'all'
    || designGroupMode !== 'hierarchy'
    || !!designSearch.trim();
  const resetDesignFilters = () => {
    setDesignReportFilter('all');
    setDesignSelectedSchool('all');
    setDesignSelectedGrade('all');
    setDesignSelectedClass('all');
    setDesignGroupMode('hierarchy');
    setDesignSearch('');
  };

  const visibleDesignStudents = useMemo((): DesignStudent[] => {
    const list = designHierarchyPool.filter((s) =>
      matchesHierarchyFilter<DesignStudent>(s, designHierarchyPick, designHierarchyFilter),
    );
    return sortBySchoolHierarchy<DesignStudent>(list, designHierarchyPick);
  }, [designHierarchyPool, designHierarchyFilter]);

  const designGroupedByGrade = useMemo((): [string, DesignStudent[]][] => {
    const groups = new Map<string, DesignStudent[]>();
    visibleDesignStudents.forEach((s) => {
      const g = (s.grade || '').trim() || '— No Class —';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(s);
    });
    return Array.from(groups.entries()).sort(([a], [b]) => compareClassNames(a, b));
  }, [visibleDesignStudents]);

  const designGroupedBySection = useMemo((): [string, DesignStudent[]][] => {
    const groups = new Map<string, DesignStudent[]>();
    visibleDesignStudents.forEach((s) => {
      const cls = (s.section_class || '').trim() || '— No Section —';
      if (!groups.has(cls)) groups.set(cls, []);
      groups.get(cls)!.push(s);
    });
    return Array.from(groups.entries()).sort(([a], [b]) => compareSectionNames(a, b));
  }, [visibleDesignStudents]);

  const designGroupedByHierarchy = useMemo(
    () => buildHierarchyGroups<DesignStudent>(visibleDesignStudents, designHierarchyPick),
    [visibleDesignStudents],
  );

  const designGrouped: [string, DesignStudent[]][] | null = designGroupMode === 'hierarchy'
    ? null
    : designGroupMode === 'grade'
      ? designGroupedByGrade
      : designGroupedBySection;

  const cardHoldersFromDesignStudents = (list: any[]): PrintCardHolder[] => list.map((s:any) => ({
    id: s.id,
    full_name: s.full_name || 'Unknown',
    email: s.email ?? null,
    school_name: s.school_name ?? null,
    grade: s.grade ?? null,
    section_class: s.section_class ?? null,
    card_code: accessCardCodeForStudent(s.id),
  }));

  const printDesignCards = async (list: any[], title = 'Access Cards', opts?: { groupBy?: 'none' | 'grade' | 'section' }) => {
    if(!list.length) return;
    const preview = window.open('', '_blank');
    const loadingToast = !preview ? toast.loading(`Preparing ${list.length} card${list.length === 1 ? '' : 's'}…`) : null;
    if (preview) preview.document.body.textContent = 'Preparing your cards...';
    try {
    const holders = sortCardHolders(cardHoldersFromDesignStudents(list));
    const grades = new Set(holders.map(h => (h.grade ?? '').trim()).filter(Boolean));
    const groupBy = opts?.groupBy ?? (grades.size > 1 ? 'grade' : 'none');
    const html = await buildBulkPrintHtml(holders, cfg as unknown as PrintCardConfig, window.location.origin, {
      fixedSize: true,
      qrHint: 'Scan for result',
      title,
      groupBy,
      onProgress: (done, total) => {
        if (preview) {
          if (preview.closed) throw new Error('Print cancelled');
          preview.document.body.textContent = done < total
            ? `Preparing scan codes: ${done} of ${total}. Please keep this window open.`
            : 'Scan codes ready. Arranging your printable cards...';
        }
      },
    });
    if (loadingToast) toast.dismiss(loadingToast);
    openPrintWindow(html, preview ?? undefined);
    } catch {
      if (loadingToast) toast.dismiss(loadingToast);
      if (preview && !preview.closed) preview.close();
      toast.error('Could not prepare the cards. Please try again.');
    }
  };

  // ══════════════════════════════════════════════════════════════════════════
  // MANAGE TAB STATE
  // ══════════════════════════════════════════════════════════════════════════
  const [manageConfig, setManageConfig] = useState<CardConfig>(() => buildCardConfig(null, 'student'));
  const [manageDesignError, setManageDesignError] = useState('');
  const [cardsError, setCardsError] = useState('');
  const [cardsLoading, setCardsLoading] = useState(true);
  const [manageDesignLoading, setManageDesignLoading] = useState(true);
  const manageDesignRequest = useRef(0);
  const cardsRequest = useRef(0);
  const holdersRequest = useRef(0);
  const [records, setRecords] = useState<CardRecord[]>([]);
  const [dbCardsMap, setDbCardsMap] = useState<Map<string,DbCard>>(new Map());
  const [manageLoading, setManageLoading] = useState(false);
  const [manageError, setManageError] = useState<string|null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isIssuingIds, setIsIssuingIds] = useState<Set<string>>(new Set());
  const [isRevokingIds, setIsRevokingIds] = useState<Set<string>>(new Set());
  const [bulkIssuing, setBulkIssuing] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{done:number;total:number}|null>(null);
  const [manageQuery, setManageQuery] = useState('');
  const [manageView, setManageView] = useState<'list'|'grid'|'roster'>(() =>
    searchParams.get('view') === 'roster' ? 'roster' : 'list',
  );
  const [selectedClass, setSelectedClass] = useState('all');
  const [selectedGrade, setSelectedGrade] = useState('all');
  const [selectedSchool, setSelectedSchool] = useState(() => searchParams.get('school') || 'all');
  /** Roster tab: tick which classes (grades) to include in one PDF print. */
  const [selectedRosterGrades, setSelectedRosterGrades] = useState<Set<string>>(new Set());
  const rosterExportBusy = useRef(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  /** Mobile: keep filters/actions collapsed so the student list always has room to scroll. */
  const [manageToolsOpen, setManageToolsOpen] = useState(false);
  const [reportFilter, setReportFilter] = useState<ReportFilter>('all');
  const [groupMode, setGroupMode] = useState<GroupMode>('hierarchy');
  const [manageSort, setManageSort] = useState<ManageSortMode>('hierarchy');
  const [collapsedClasses, setCollapsedClasses] = useState<Set<string>>(new Set());
  const [showHiddenAccounts, setShowHiddenAccounts] = useState(false);
  const [designShowHidden, setDesignShowHidden] = useState(false);
  const [isDeletingIds, setIsDeletingIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  // Card validity applied when issuing (0 = no expiry)
  const [issueValidityMonths, setIssueValidityMonths] = useState(0);

  const issueExpiresAt = useCallback((): string | null => {
    if (!issueValidityMonths) return null;
    const d = new Date();
    d.setMonth(d.getMonth() + issueValidityMonths);
    return d.toISOString();
  }, [issueValidityMonths]);

  const loadManageConfig = useCallback(async (type: CardType) => {
    const request = ++manageDesignRequest.current;
    setManageDesignLoading(true);
    setManageDesignError('');
    try {
      const res = await readCardResponse(`/api/admin/settings?type=${type}`,{cache:'no-store'});
      if (!res.ok) throw new Error('Could not load the saved card design.');
      const json = await res.json();
      if (request !== manageDesignRequest.current) return;
      // Same builder as the Design tab → Manage cards render identically to the design.
      setManageConfig(buildCardConfig(json?.config, type));
    } catch { if (request === manageDesignRequest.current) setManageDesignError('Could not load the saved card design. Please retry.'); }
    finally { if (request === manageDesignRequest.current) setManageDesignLoading(false); }
  },[]);

  const loadDbCards = useCallback(async (type: CardType, options?: { silent?: boolean }) => {
    const request = ++cardsRequest.current;
    if (!options?.silent) setCardsLoading(true);
    setCardsError('');
    try {
      const res = await readCardResponse(`/api/cards?holder_type=${type}&slim=true`,{cache:'no-store'});
      if(!res.ok){
        throw new Error('Could not load issued cards.');
      }
      const json = await res.json();
      if (request !== cardsRequest.current) return;
      const map = new Map<string,DbCard>();
      for(const c of json.data??[]) if(c.holder_id && !map.has(c.holder_id)) map.set(c.holder_id,c);
      setDbCardsMap(map);
    } catch (error) {
      // Without this trace an unreachable card service is indistinguishable from a
      // studio that legitimately has no saved cards.
      console.error('[card-studio] saved card lookup failed', { type, error });
      if (request === cardsRequest.current) setCardsError('Could not verify issued cards. Please retry before issuing or printing.');
    } finally { if (request === cardsRequest.current) setCardsLoading(false); }
  },[]);

  const loadRecords = useCallback(async (type: CardType, hiddenOnly = showHiddenAccounts) => {
    const request = ++holdersRequest.current;
    setManageLoading(true); setManageError(null);
    try {
      const hiddenQS = hiddenOnly ? '&deleted_only=true' : '';
      if(type==='parent') {
        const res = await readCardResponse(isSchool?'/api/portal-users?role=parent&scoped=true':'/api/parents/manage',{cache:'no-store'});
        const json = await res.json();
        if(!res.ok) throw new Error(json?.error||'Failed to load parents');
        if (request !== holdersRequest.current) return;
        setRecords((json?.data||[]).map((r:any)=>({
          id:r.id,name:r.full_name||'Unknown',email:r.email||'N/A',roleLabel:'Parent',
          school:r.children?.[0]?.school_name||(r as any).school_name||'Rillcod Technologies',
          badge:r.children?`${r.children.length} child${r.children.length===1?'':'ren'}`:'Parent',
          gradeLevel:'', sectionClass:'', profileUrl:`${window.location.origin}/dashboard/parent-feedback`,schoolId:null,
          isHidden: !!(r as any).is_deleted,
        })));
      } else {
        const reportQS = type === 'student' ? '&with_reports=1&with_credentials=1' : '&with_credentials=1';
        const res = await readCardResponse(`/api/portal-users?role=${type}&scoped=true${reportQS}${hiddenQS}`,{cache:'no-store'});
        const json = await res.json();
        if(!res.ok) throw new Error(json?.error||`Failed to load ${type}s`);
        if (request !== holdersRequest.current) return;
        setRecords((json?.data||[]).map((r:any)=>({
          id:r.id,name:r.full_name||'Unknown',email:r.email||'N/A',
          tempPassword: r.temp_password ?? null,
          roleLabel:type==='teacher'?'Teacher':'Student',
          school:r.school_name||'Rillcod Technologies',
          badge:type==='teacher'?'Staff':'',
          gradeLevel:r.grade||'',
          sectionClass:r.section_class||r.classes?.name||'',
          classId:r.class_id??null,
          profileUrl:`${window.location.origin}/dashboard/profile`,
          schoolId:(r as any).school_id??null,
          isHidden: !!r.is_deleted,
          has_published_report: type === 'student' ? !!r.has_published_report : undefined,
          has_draft_report: type === 'student' ? !!r.has_draft_report : undefined,
        })));
      }
    } catch(e:any) { if (request === holdersRequest.current) { setRecords([]); setManageError(e?.message||'Failed to load card holders'); } }
    finally { if (request === holdersRequest.current) setManageLoading(false); }
  },[isSchool, showHiddenAccounts]);

  // Load manage data when tab=manage or on card type change
  useEffect(()=>{
    if(!canAccess || activeTab!=='manage') return;
    loadManageConfig(cardType); loadRecords(cardType); loadDbCards(cardType);
    setSelectedIds(new Set()); setStatusFilter('all'); setReportFilter('all');
  },[cardType,canAccess,activeTab,showHiddenAccounts,loadManageConfig,loadRecords,loadDbCards]); // eslint-disable-line

  useEffect(()=>{ setSelectedIds(new Set()); },[manageQuery,selectedClass,selectedGrade,selectedSchool,statusFilter,reportFilter]);

  // Auto-select class & student when deep-linked from a Class Workspace (?class_id=...&student_id=...)
  const urlClassId = searchParams.get('class_id');
  const urlStudentId = searchParams.get('student_id');
  const appliedClassDeepLink = useRef(false);
  useEffect(() => {
    if (appliedClassDeepLink.current || (!urlClassId && !urlStudentId) || records.length === 0) return;
    appliedClassDeepLink.current = true;
    const matchByClass = urlClassId
      ? records.find((r) => r.classId === urlClassId || r.sectionClass === urlClassId)
      : null;
    const matchByStudent = urlStudentId
      ? records.find((r) => r.id === urlStudentId)
      : null;
    const target = matchByStudent || matchByClass;
    if (target) {
      if (target.school && !schoolLock) setSelectedSchool(target.school);
      if (target.gradeLevel) setSelectedGrade(target.gradeLevel);
      if (target.sectionClass) {
        setSelectedClass(target.sectionClass);
        setDesignSelectedClass(target.sectionClass);
      }
      if (urlStudentId && matchByStudent) {
        setSelectedIds(new Set([urlStudentId]));
      }
    }
  }, [urlClassId, urlStudentId, records, schoolLock]);

  useEffect(() => { setSelectedRosterGrades(new Set()); }, [selectedSchool, schoolLock]);

  // Card actions
  const issueCard = async (record: CardRecord) => {
    if (cardsLoading || cardsError || isIssuingIds.has(record.id)) {
      toast.error('Please wait for the cards to load, or choose Retry cards.');
      return;
    }
    setIsIssuingIds(prev=>new Set(prev).add(record.id));
    try {
      const res = await fetch('/api/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({holder_type:cardType,holder_id:record.id,school_id:record.schoolId,expires_at:issueExpiresAt()})});
      if(!res.ok){const j=await res.json();toast.error(j.error||'Failed to issue card');return;}
      toast.success(`Card issued for ${record.name}`); await loadDbCards(cardType, { silent: true });
    } catch(e:any){toast.error(e.message||'Error issuing card');}
    finally{setIsIssuingIds(prev=>{const s=new Set(prev);s.delete(record.id);return s;});}
  };

  const updateCardStatus = async (record: CardRecord, dbCard: DbCard, newStatus:'active'|'revoked') => {
    setIsRevokingIds(prev=>new Set(prev).add(record.id));
    try {
      const res = await fetch(`/api/cards/${dbCard.id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:newStatus})});
      if(!res.ok){const j=await res.json();toast.error(j.error||'Failed');return;}
      toast.success(newStatus==='revoked'?`Card revoked for ${record.name}`:`Card reactivated for ${record.name}`);
      await loadDbCards(cardType, { silent: true });
    } catch(e:any){toast.error(e.message||'Error');}
    finally{setIsRevokingIds(prev=>{const s=new Set(prev);s.delete(record.id);return s;});}
  };

  const reissueCard = async (record: CardRecord, dbCard: DbCard) => {
    setIsRevokingIds(prev=>new Set(prev).add(record.id));
    try {
      const res = await fetch(`/api/cards/${dbCard.id}/reissue`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:'reissued via Card Studio'})});
      if(!res.ok){const j=await res.json();toast.error(j.error||'Failed to reissue card');return;}
      toast.success(`New card issued for ${record.name} — reprint the card so the QR matches`);
      await loadDbCards(cardType, { silent: true });
    } catch(e:any){toast.error(e.message||'Error reissuing card');}
    finally{setIsRevokingIds(prev=>{const s=new Set(prev);s.delete(record.id);return s;});}
  };

  const removeRecordsLocally = (ids: string[]) => {
    const gone = new Set(ids);
    setRecords(prev => prev.filter(r => !gone.has(r.id)));
    setSelectedIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
    setDesignStudents(prev => prev.filter(s => !gone.has(s.id)));
    setDesignSelectedIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
  };

  const permanentlyDeleteHolder = async (record: CardRecord, confirmDestroy = false) => {
    if (!canDeleteAccounts) return;
    setIsDeletingIds(prev => new Set(prev).add(record.id));
    try {
      const result = await permanentWipePortalUserClient(record.id, record.name, confirmDestroy);
      const failure = wipeFailureMessage(result);
      if (failure) {
        toast.error(failure);
        return;
      }
      if (!result.ok) return;
      toast.success(`${record.name} permanently wiped — auth login and all records removed`);
      removeRecordsLocally([record.id]);
      await loadDbCards(cardType, { silent: true });
    } catch (e: any) {
      toast.error(e.message || 'Delete failed');
    } finally {
      setIsDeletingIds(prev => { const s = new Set(prev); s.delete(record.id); return s; });
    }
  };

  const bulkPermanentlyDelete = async (idsArg?: string[], confirmDestroy = false) => {
    const ids = idsArg ?? [...selectedIds];
    if (!canDeleteAccounts || ids.length === 0) return;
    if (!confirmDestroy && !confirm(`Permanently wipe ${ids.length} account(s) and all their records?\n\nThis cannot be undone.`)) return;
    setBulkDeleting(true);
    try {
      if (cardType === 'student') {
        const json = await bulkPermanentWipeStudentsClient(ids, confirmDestroy);
        if (Array.isArray(json.needsConfirmation) && json.needsConfirmation.length > 0) {
          const lines = json.needsConfirmation.map((n: any) => `• ${n.name}: ${n.valuables?.summary ?? 'has records'}`).join('\n');
          if (confirm(`${json.deleted?.length ?? 0} wiped.\n\nThese still have paid cards or published reports:\n\n${lines}\n\nWipe these too — permanently?`)) {
            await bulkPermanentlyDelete(json.needsConfirmation.map((n: any) => n.id), true);
            return;
          }
        }
        removeRecordsLocally(json.deleted ?? []);
        toast.success(`${json.deleted?.length ?? 0} account(s) permanently wiped`);
        if (json.blocked?.length) toast.error(`${json.blocked.length} could not be wiped`);
      } else {
        for (const id of ids) {
          const record = records.find(r => r.id === id);
          if (record) await permanentlyDeleteHolder(record, confirmDestroy);
        }
      }
      await loadDbCards(cardType, { silent: true });
    } catch (e: any) {
      toast.error(e.message || 'Bulk wipe failed');
    } finally {
      setBulkDeleting(false);
    }
  };

  const purgeAllHidden = async (confirmDestroy = false) => {
    if (!canDeleteAccounts) return;
    const count = records.filter(r => r.isHidden).length;
    if (!count) { toast.error('No hidden accounts in this list'); return; }
    if (!confirmDestroy && !confirm(`Permanently wipe ALL ${count} hidden ${cardType}(s) shown here?\n\nEvery owned record, card, and login is destroyed. This cannot be undone.`)) return;
    setBulkDeleting(true);
    try {
      const res = await fetch('/api/portal-users/purge-hidden', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: cardType, confirmDestroy, ids: records.filter(r => r.isHidden).map(r => r.id) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Purge failed');
      if (Array.isArray(json.needsConfirmation) && json.needsConfirmation.length > 0) {
        const lines = json.needsConfirmation.map((n: any) => `• ${n.name}: ${n.valuables?.summary ?? 'has records'}`).join('\n');
        if (confirm(`${json.deleted?.length ?? 0} wiped.\n\nStill blocked (paid card / published report):\n\n${lines}\n\nForce-wipe these too?`)) {
          const flaggedIds = json.needsConfirmation.map((n: any) => n.id);
          const retry = await fetch('/api/portal-users/purge-hidden', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: cardType, confirmDestroy: true, ids: flaggedIds }),
          });
          const retryJson = await retry.json();
          if (retry.ok) removeRecordsLocally(retryJson.deleted ?? []);
          toast.success(`${(json.deleted?.length ?? 0) + (retryJson.deleted?.length ?? 0)} hidden account(s) permanently wiped`);
          await loadDbCards(cardType, { silent: true });
          return;
        }
      }
      removeRecordsLocally(json.deleted ?? []);
      toast.success(`${json.deleted?.length ?? 0} hidden account(s) permanently wiped`);
      if (json.blocked?.length) toast.error(`${json.blocked.length} could not be wiped`);
      await loadDbCards(cardType, { silent: true });
    } catch (e: any) {
      toast.error(e.message || 'Purge failed');
    } finally {
      setBulkDeleting(false);
    }
  };

  const bulkIssueList = async (list: CardRecord[]) => {
    if(!list.length || bulkIssuing || cardsLoading || cardsError) return;
    setBulkIssuing(true); setBulkProgress(null);
    try {
      // The server decides who is actually missing a card and issues only those — we just
      // hand it the holder ids, so the browser never loads the full card set.
      const res = await fetch('/api/cards/issue-missing',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({holder_type:cardType,holder_ids:list.map(r=>r.id),expires_at:issueExpiresAt()})});
      const j = await res.json().catch(()=>({}));
      if(!res.ok){ toast.error(j.error||'Failed to issue cards'); }
      else {
        if(j.issued) toast.success(`${j.issued} card(s) issued`);
        if(j.failed) toast.error(`${j.failed} failed${j.failures?.[0]?.error?` — ${j.failures[0].error}`:''}`);
        if(!j.issued && !j.failed) toast.success('All cards already issued');
      }
      await loadDbCards(cardType, { silent: true });
    } catch(e:any){
      toast.error(e?.message||'Failed to issue cards');
    } finally {
      setBulkIssuing(false);
      setBulkProgress(null);
    }
  };

  const cardStatus = (r: CardRecord): string => { const c=dbCardsMap.get(r.id); return c?c.status:'unissued'; };

  const recordRcCode = useCallback((r: CardRecord): string => {
    const dbCard = dbCardsMap.get(r.id);
    return r.roleLabel === 'Student'
      ? accessCardCodeForStudent(r.id)
      : (dbCard?.verification_code ?? accessCardCodeForStudent(r.id));
  }, [dbCardsMap]);

  const manageHierarchyPool = useMemo(() => {
    const q = manageQuery.trim().toLowerCase();
    const qCompact = q.replace(/[^a-z0-9]/g, '');
    return records.filter((r) => {
      if (schoolLock && (r.school || '') !== schoolLock) return false;
      const rc = recordRcCode(r).toLowerCase();
      const rcCompact = rc.replace(/[^a-z0-9]/g, '');
      const matchQ = !q
        || [r.name, r.email, r.school, r.badge, r.gradeLevel, r.sectionClass, rc].some((v) =>
          (v || '').toLowerCase().includes(q),
        )
        || (qCompact.length >= 3 && rcCompact.includes(qCompact));
      const matchStatus = statusFilter === 'all' || cardStatus(r) === statusFilter;
      const matchReport = matchesReportFilter(r, reportFilter);
      return matchQ && matchStatus && matchReport;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, manageQuery, statusFilter, reportFilter, schoolLock, dbCardsMap, recordRcCode]);

  const manageHierarchyFilter = useMemo((): HierarchyFilterState => ({
    schoolLock: schoolLock || undefined,
    school: selectedSchool,
    grade: selectedGrade,
    section: selectedClass,
  }), [schoolLock, selectedSchool, selectedGrade, selectedClass]);

  const manageHierarchySchools = useMemo(
    () => listHierarchySchools(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter),
    [manageHierarchyPool, manageHierarchyFilter],
  );
  const manageHierarchyGrades = useMemo(
    () => listHierarchyGrades(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter),
    [manageHierarchyPool, manageHierarchyFilter],
  );
  const manageHierarchySections = useMemo(
    () => listHierarchySections(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter),
    [manageHierarchyPool, manageHierarchyFilter],
  );

  const manageGradesNeedSchool = manageHierarchySchools.length > 1 && !schoolLock && selectedSchool === 'all';
  const manageSectionsNeedClass = selectedGrade === 'all' && manageHierarchyGrades.length > 1;

  useEffect(() => {
    if (selectedGrade !== 'all' && !manageHierarchyGrades.includes(selectedGrade)) {
      setSelectedGrade('all');
      setSelectedClass('all');
    }
  }, [manageHierarchyGrades, selectedGrade]);

  useEffect(() => {
    if (
      selectedClass !== 'all'
      && selectedClass !== '__NONE__'
      && !manageHierarchySections.includes(selectedClass)
    ) {
      setSelectedClass('all');
    }
  }, [manageHierarchySections, selectedClass]);

  const manageFiltersActive = statusFilter !== 'all'
    || reportFilter !== 'all'
    || selectedSchool !== 'all'
    || selectedGrade !== 'all'
    || selectedClass !== 'all'
    || groupMode !== 'hierarchy'
    || manageSort !== 'hierarchy'
    || !!manageQuery.trim();

  const resetManageFilters = () => {
    setStatusFilter('all');
    setReportFilter('all');
    setSelectedSchool('all');
    setSelectedGrade('all');
    setSelectedClass('all');
    setGroupMode('hierarchy');
    setManageSort('hierarchy');
    setManageQuery('');
  };

  const toggleClassCollapse = (className: string) => {
    setCollapsedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(className)) next.delete(className);
      else next.add(className);
      return next;
    });
  };

  const manageSelectClass = 'text-xs bg-background border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 min-w-0 max-w-full disabled:opacity-50 disabled:cursor-not-allowed transition-all';

  const counts = useMemo(()=>{
    let issued=0,unissued=0,revoked=0,expired=0;
    records.forEach(r=>{const s=cardStatus(r);if(s==='active')issued++;else if(s==='unissued')unissued++;else if(s==='revoked')revoked++;else if(s==='expired')expired++;});
    return {total:records.length,issued,unissued,revoked,expired};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[records,dbCardsMap]);

  const reportCounts = useMemo(() => reportCountsFrom(manageHierarchyPool), [manageHierarchyPool]);

  const sortManageList = useCallback((list: CardRecord[]): CardRecord[] => {
    if (manageSort === 'hierarchy') {
      return sortBySchoolHierarchy(list, manageHierarchyPick);
    }
    const statusRank = (r: CardRecord, prefer: 'unissued' | 'active') => {
      const s = cardStatus(r);
      if (prefer === 'unissued') return s === 'unissued' ? 0 : s === 'revoked' ? 1 : s === 'expired' ? 2 : 3;
      return s === 'active' ? 0 : s === 'unissued' ? 1 : s === 'expired' ? 2 : 3;
    };
    const reportRank = (r: CardRecord) => (r.has_published_report ? 0 : r.has_draft_report ? 1 : 2);
    return [...list].sort((a, b) => {
      if (manageSort === 'name_asc') return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (manageSort === 'name_desc') return b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
      if (manageSort === 'rc_code') return recordRcCode(a).localeCompare(recordRcCode(b));
      if (manageSort === 'status_unissued') {
        const diff = statusRank(a, 'unissued') - statusRank(b, 'unissued');
        return diff !== 0 ? diff : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      if (manageSort === 'status_active') {
        const diff = statusRank(a, 'active') - statusRank(b, 'active');
        return diff !== 0 ? diff : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      if (manageSort === 'report_ready') {
        const diff = reportRank(a) - reportRank(b);
        return diff !== 0 ? diff : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      return 0;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manageSort, dbCardsMap, recordRcCode]);

  const filtered = useMemo(() => {
    const list = manageHierarchyPool.filter((r) =>
      matchesHierarchyFilter(r, manageHierarchyPick, manageHierarchyFilter),
    );
    return sortManageList(list);
  }, [manageHierarchyPool, manageHierarchyFilter, sortManageList]);

  const exportManageCsv = useCallback((list: CardRecord[], label = `${cardType}-cards`) => {
    if (!list.length) { toast.error('No records to export'); return; }
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Name', 'Role', 'School', 'Class', 'Section', 'Email', 'Password', 'RC Number', 'Card Status', 'Report Status'];
    const rows = list.map((r) => [
      r.name,
      r.roleLabel,
      r.school,
      r.gradeLevel,
      r.sectionClass,
      r.email === 'N/A' ? '' : r.email,
      r.tempPassword ?? '',
      recordRcCode(r),
      cardStatus(r),
      r.roleLabel === 'Student' ? reportBucket(r) : 'n/a',
    ].map(esc).join(','));
    const csv = `\uFEFF${[headers.map(esc).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label.replace(/\s+/g, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${list.length} record${list.length === 1 ? '' : 's'} to CSV`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardType, dbCardsMap, recordRcCode]);

  const copyRcSummaryList = useCallback(async (list: CardRecord[]) => {
    if (!list.length) { toast.error('No records to copy'); return; }
    const lines = list.map((r, i) => {
      const cls = [r.gradeLevel, r.sectionClass].filter(Boolean).join(' · ');
      return `${i + 1}. ${r.name}${cls ? ` (${cls})` : ''} — ${recordRcCode(r)}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`Copied ${list.length} RC code${list.length === 1 ? '' : 's'} to clipboard`);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }, [recordRcCode]);

  // Bound mounted rows/QR canvases, not the dataset used for class printing or bulk actions.
  const [managePage, setManagePage] = useState(1);
  useEffect(() => { setManagePage(1); }, [filtered, manageView, groupMode, selectedRosterGrades]);
  const rosterRecords = useMemo(() => filtered.filter(r => r.has_published_report
    && (selectedRosterGrades.size === 0 || selectedRosterGrades.has(r.gradeLevel || '— No Class —'))),
  [filtered, selectedRosterGrades]);
  const previewRecords = manageView === 'roster' ? rosterRecords : filtered;
  const { pageSize, pageCount, currentPage, visibleRecords } = cardPreviewPage(previewRecords, managePage);
  const visibleIds = new Set(visibleRecords.map(r => r.id));

  const groupedByGrade = useMemo(()=>{
    const map=new Map<string,CardRecord[]>();
    filtered.forEach(r=>{const key=r.gradeLevel||'— No Class —';if(!map.has(key))map.set(key,[]);map.get(key)!.push(r);});
    return Array.from(map.entries()).sort(([a],[b])=>compareClassNames(a,b));
  },[filtered]);

  const groupedBySection = useMemo(()=>{
    const map=new Map<string,CardRecord[]>();
    filtered.forEach(r=>{const key=r.sectionClass||'— No Section —';if(!map.has(key))map.set(key,[]);map.get(key)!.push(r);});
    return Array.from(map.entries()).sort(([a],[b])=>compareSectionNames(a,b));
  },[filtered]);

  const groupedByHierarchy = useMemo(
    () => buildHierarchyGroups(filtered, manageHierarchyPick),
    [filtered],
  );

  const grouped = groupMode === 'hierarchy' ? null : groupMode === 'grade' ? groupedByGrade : groupedBySection;

  const toggleSelected = (id:string) => setSelectedIds(prev=>{
    const n=new Set(prev);
    if(n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // Consolidated: manage-tab prints go through the shared card builder at the
  // exact card size from the saved design (QR codes generated locally).
  const printManageCards = async (
    list: CardRecord[],
    title: string,
    opts?: { groupBy?: 'none' | 'grade' | 'section' },
  ) => {
    if (cardsLoading || cardsError || manageDesignLoading || manageDesignError) {
      toast.error('Please wait for the cards and design to load, or choose Retry cards.');
      return;
    }
    if(!list.length){toast.error('No records to print');return;}
    const preview = window.open('', '_blank');
    const loadingToast = !preview ? toast.loading(`Preparing ${list.length} card${list.length === 1 ? '' : 's'}…`) : null;
    if (preview) {
      preview.document.body.textContent = 'Preparing your cards...';
    }
    try {
    const holders: PrintCardHolder[] = sortCardHolders(list.map(r=>{
      const dbCard=dbCardsMap.get(r.id);
      return {
        id: r.id,
        full_name: r.name,
        email: r.email==='N/A'?null:r.email,
        temp_password: r.tempPassword ?? null,
        school_name: r.school,
        grade: r.gradeLevel || null,
        section_class: r.sectionClass||null,
        card_number: dbCard?.card_number??null,
        verification_code: dbCard?.verification_code??null,
        expires_at: dbCard?.expires_at??null,
        card_code: r.roleLabel==='Student' ? accessCardCodeForStudent(r.id) : (dbCard?.verification_code ?? accessCardCodeForStudent(r.id)),
        role_label: r.roleLabel,
        badge: (r.badge === r.gradeLevel || r.badge === r.sectionClass) ? null : r.badge,
      };
    }));
    const grades = new Set(holders.map(h => (h.grade ?? '').trim()).filter(Boolean));
    const groupBy = opts?.groupBy ?? (grades.size > 1 ? 'grade' : 'none');
    const html = await buildBulkPrintHtml(holders, manageConfig as unknown as PrintCardConfig, window.location.origin, {
      fixedSize: true,
      qrHint: 'Scan to verify',
      title,
      groupBy,
      onProgress: (done, total) => {
        if (preview) {
          if (preview.closed) throw new Error('Print cancelled');
          preview.document.body.textContent = done < total
            ? `Preparing scan codes: ${done} of ${total}. Please keep this window open.`
            : 'Scan codes ready. Arranging your printable cards...';
        }
      },
    });
    if (loadingToast) toast.dismiss(loadingToast);
    openPrintWindow(html, preview ?? undefined);
    } catch {
      if (loadingToast) toast.dismiss(loadingToast);
      if (preview && !preview.closed) preview.close();
      toast.error('Could not prepare the cards. Please try again.');
    }
  };

  const rosterDate = () => new Date().toISOString().slice(0, 10);

  const filteredRosterRows = useMemo(
    () => buildStudentRosterRows(
      mapRecordsToRosterInput(filtered.filter((r) => r.has_published_report)),
      typeof window === 'undefined' ? '' : window.location.origin,
    ),
    [filtered],
  );

  const rosterClassGroups = useMemo(
    () => buildRosterClassGroups(filteredRosterRows),
    [filteredRosterRows],
  );

  /** Grades in current school scope — for one-tap class roster print. */
  const rosterQuickGrades = useMemo(() => {
    const schoolScope = schoolLock || (selectedSchool !== 'all' ? selectedSchool : null);
    const map = new Map<string, { withReport: number; records: CardRecord[] }>();
    filtered.forEach((r) => {
      if (schoolScope && (r.school || '') !== schoolScope) return;
      const grade = r.gradeLevel || '— No Class —';
      if (!map.has(grade)) map.set(grade, { withReport: 0, records: [] });
      const entry = map.get(grade)!;
      entry.records.push(r);
      if (r.has_published_report) entry.withReport += 1;
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => compareClassNames(a, b))
      .map(([grade, stats]) => ({ grade, ...stats }));
  }, [filtered, selectedSchool, schoolLock]);

  const rosterScopeLabel = schoolLock
    || (selectedSchool !== 'all' ? selectedSchool : 'All schools');

  const rosterSchoolRequired = manageHierarchySchools.length > 1 && !schoolLock && selectedSchool === 'all';

  const toggleRosterGrade = (grade: string) => {
    setSelectedRosterGrades((prev) => {
      const next = new Set(prev);
      if (next.has(grade)) next.delete(grade);
      else next.add(grade);
      return next;
    });
  };

  const selectAllRosterGrades = () => {
    setSelectedRosterGrades(new Set(
      rosterQuickGrades.filter((g) => g.withReport > 0).map((g) => g.grade),
    ));
  };

  const clearRosterGrades = () => setSelectedRosterGrades(new Set());

  const recordsForSelectedRosterGrades = useCallback(() => {
    const schoolScope = schoolLock || (selectedSchool !== 'all' ? selectedSchool : null);
    return filtered.filter((r) => {
      const g = r.gradeLevel || '— No Class —';
      if (!selectedRosterGrades.has(g)) return false;
      if (schoolScope && (r.school || '') !== schoolScope) return false;
      return true;
    });
  }, [filtered, selectedRosterGrades, selectedSchool, schoolLock]);

  const printSelectedRosterGrades = async () => {
    if (rosterSchoolRequired) {
      toast.error('Select a school first, then tick the classes you want');
      return;
    }
    if (selectedRosterGrades.size === 0) {
      toast.error('Tick at least one class to print');
      return;
    }
    const grades = Array.from(selectedRosterGrades).sort(compareClassNames);
    const title = grades.length === 1
      ? `RC roster — ${grades[0]}`
      : `RC roster — ${rosterScopeLabel} (${grades.length} classes)`;
    await printManageRosterPdf(recordsForSelectedRosterGrades(), title, { splitByClass: true });
  };

  const saveSelectedRosterGrades = async () => {
    if (rosterSchoolRequired) {
      toast.error('Select a school first, then tick the classes you want');
      return;
    }
    if (selectedRosterGrades.size === 0) {
      toast.error('Tick at least one class to download');
      return;
    }
    const grades = Array.from(selectedRosterGrades).sort(compareClassNames);
    const label = grades.length === 1 ? `rc-roster-${grades[0]}` : `${cardType}-rc-roster-selected`;
    await saveManageRosterPdf(recordsForSelectedRosterGrades(), label, { splitByClass: true });
  };

  const rosterPreviewGroups = useMemo(() => {
    if (selectedRosterGrades.size === 0) return rosterClassGroups;
    return rosterClassGroups.filter((g) => selectedRosterGrades.has(g.className));
  }, [rosterClassGroups, selectedRosterGrades]);

  const selectedRosterStudentCount = useMemo(
    () => rosterPreviewGroups.reduce((n, g) => n + g.rows.length, 0),
    [rosterPreviewGroups],
  );

  const visibleRosterGroups = manageView === 'roster'
    ? buildRosterClassGroups(buildStudentRosterRows(mapRecordsToRosterInput(visibleRecords),
      typeof window === 'undefined' ? '' : window.location.origin))
    : [];

  const manageViewControl = (
    <div role="group" aria-label="Card holder view" className="flex rounded-lg border border-border bg-background p-1">
      {(['list', 'grid', ...(cardType === 'student' ? ['roster'] : [])] as Array<'list' | 'grid' | 'roster'>).map(view => (
        <button key={view} type="button" aria-pressed={manageView === view} onClick={() => setManageView(view)}
          className={`min-h-11 flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium ${manageView === view ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
          {view === 'grid' ? 'Cards' : view === 'roster' ? 'RC roster' : 'List'}
        </button>
      ))}
    </div>
  );

  const rosterPdfOptions = (
    rows: StudentRosterRow[],
    title: string,
    splitByClass: boolean,
    groupMode: 'class' | 'section' = 'class',
  ) => ({
    title,
    orgName: manageConfig.orgName,
    orgWebsite: manageConfig.orgWebsite,
    accentColor: manageConfig.accentColor,
    origin: typeof window !== 'undefined' ? window.location.origin : undefined,
    pdfGroups: splitByClass ? buildRosterPdfGroups(rows, groupMode) : undefined,
    groupMode: splitByClass ? groupMode : undefined,
  });

  const printManageRosterPdf = async (
    list: CardRecord[],
    title: string,
    opts?: { splitByClass?: boolean; groupMode?: 'class' | 'section' },
  ) => {
    if (rosterExportBusy.current) { toast.info('Your class list is still being prepared.'); return; }
    const eligible = list.filter((r) => r.has_published_report);
    if (!eligible.length) {
      toast.error('No students with published reports in this selection');
      return;
    }
    if (eligible.length < list.length) {
      toast.message(`${eligible.length} with published results · ${list.length - eligible.length} skipped (no report yet)`);
    }
    const rows = buildStudentRosterRows(mapRecordsToRosterInput(eligible), window.location.origin);
    if (!rows.length) {
      toast.error('No student RC numbers to print');
      return;
    }
    const groups = buildRosterPdfGroups(rows, opts?.groupMode ?? 'class');
    const splitByClass = opts?.splitByClass ?? groups.length > 1;
    rosterExportBusy.current = true;
    const notice = toast.loading('Preparing your class list…');
    try {
    const ok = await downloadStudentRosterPdf(rows, {
      ...rosterPdfOptions(rows, title, splitByClass, opts?.groupMode ?? 'class'),
      mode: 'print',
    });
    if (!ok) toast.error('Pop-up blocked — allow pop-ups to print the roster PDF');
    else toast.success(
      splitByClass && groups.length > 1
        ? `Roster PDF ready — ${groups.length} classes · ${rows.length} students`
        : `Roster PDF ready — ${rows.length} student${rows.length === 1 ? '' : 's'}`,
    );
    } catch { toast.error('Could not prepare the roster PDF. Please try again.'); }
    finally { rosterExportBusy.current = false; toast.dismiss(notice); }
  };

  const saveManageRosterPdf = async (
    list: CardRecord[],
    label: string,
    opts?: { splitByClass?: boolean; groupMode?: 'class' | 'section' },
  ) => {
    if (rosterExportBusy.current) { toast.info('Your class list is still being prepared.'); return; }
    const eligible = list.filter((r) => r.has_published_report);
    if (!eligible.length) {
      toast.error('No students with published reports in this selection');
      return;
    }
    if (eligible.length < list.length) {
      toast.message(`${eligible.length} with published results · ${list.length - eligible.length} skipped (no report yet)`);
    }
    const rows = buildStudentRosterRows(mapRecordsToRosterInput(eligible), window.location.origin);
    if (!rows.length) {
      toast.error('No student RC numbers to export');
      return;
    }
    const groups = buildRosterPdfGroups(rows, opts?.groupMode ?? 'class');
    const splitByClass = opts?.splitByClass ?? groups.length > 1;
    rosterExportBusy.current = true;
    const notice = toast.loading('Preparing your class list…');
    try {
    await downloadStudentRosterPdf(rows, {
      ...rosterPdfOptions(rows, label, splitByClass, opts?.groupMode ?? 'class'),
      filename: `${label.replace(/\s+/g, '-').toLowerCase()}-${rosterDate()}.pdf`,
      mode: 'save',
    });
    toast.success(
      splitByClass && groups.length > 1
        ? `Saved roster PDF — ${groups.length} classes · ${rows.length} students`
        : `Saved roster PDF — ${rows.length} student${rows.length === 1 ? '' : 's'}`,
    );
    } catch { toast.error('Could not save the roster PDF. Please try again.'); }
    finally { rosterExportBusy.current = false; toast.dismiss(notice); }
  };

  // ── Guards ────────────────────────────────────────────────────────────────
  if (isLoading) return null;
  if (!canAccess) return (
    <div className="flex items-center justify-center min-h-screen bg-background text-muted-foreground mobile-page-root">
      <div className="text-center">
        <CreditCardIcon className="w-8 h-8 mx-auto mb-3 text-rose-600 dark:text-rose-400"/>
        <p className="font-semibold text-foreground">Card Studio access is for staff only</p>
      </div>
    </div>
  );

  const CARD_TYPES: CardType[] = ['student','parent',...(canViewTeacherCards?['teacher' as CardType]:[])];

  // ── Design Tab Render ─────────────────────────────────────────────────────
  const renderDesignTab = () => (
    <div className="flex flex-col md:flex-row flex-1 md:min-h-0 md:overflow-hidden relative">
      {/* Mobile sub-tabs */}
      <div className="flex md:hidden border-b border-border bg-card shrink-0">
        {[
          { id: 'settings' as const, label: 'Settings', icon: PaintBrushIcon },
          { id: 'preview' as const, label: 'Preview', icon: CreditCardIcon },
          { id: 'generate' as const, label: 'Generate', icon: UserPlusIcon },
        ].map(t => {
          const Icon = t.icon;
          const active = designSubTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setDesignSubTab(t.id)}
              className={`flex-1 py-3 flex flex-col items-center gap-1 border-b-2 text-[10px] font-bold uppercase transition-all ${
                active ? 'border-primary text-primary bg-primary/5' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Left sidebar: Settings */}
      <div className={`${designSubTab === 'settings' ? 'flex-1 min-h-0 w-full' : 'hidden'} md:flex md:flex-col md:w-[268px] md:flex-shrink-0 md:border-r md:border-border overflow-y-auto scrollbar-thin`}>
        <SidebarSection title="Templates" icon={<PaintBrushIcon className="w-3.5 h-3.5"/>} open={openSections.has('templates')} onToggle={()=>toggleSection('templates')}>
          <div className="grid grid-cols-3 gap-1.5">
            {TEMPLATES.map(t=>(
              <button key={t.name} title={t.name} onClick={()=>update({accentColor:t.color,headerStyle:t.style})}
                className={`h-9 overflow-hidden border transition-all text-left bg-background ${cfg.accentColor===t.color&&cfg.headerStyle===t.style?'border-primary ring-1 ring-primary':'border-border hover:border-muted-foreground/30'}`}>
                {t.style==='band'&&<div style={{background:t.color}} className="w-full h-4"/>}
                {t.style==='border'&&<div className="flex h-full"><div style={{background:t.color}} className="w-1 flex-shrink-0"/><div className="flex-1 bg-muted/30"/></div>}
                {t.style==='minimal'&&<div className="flex flex-col h-full"><div style={{borderBottom:`2px solid ${t.color}`}} className="bg-muted/30 h-1/2"/><div className="flex-1"/></div>}
                <div className="text-[8px] font-bold text-muted-foreground px-1 truncate mt-0.5">{t.name}</div>
              </button>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Design" open={openSections.has('design')} onToggle={()=>toggleSection('design')}>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Header Style</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['band','border','minimal'] as const).map(s=>(
                <button key={s} onClick={()=>update({headerStyle:s})}
                  className={`py-2 border text-[9px] font-bold uppercase transition-all rounded-md ${cfg.headerStyle===s?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Accent Color</div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {PRESET_COLORS.map(c=>(
                <button key={c} title={c} onClick={()=>update({accentColor:c})} style={{background:c}}
                  className={`w-7 h-7 transition-all relative rounded-md ${cfg.accentColor===c?'ring-2 ring-primary ring-offset-2 ring-offset-background scale-110':'hover:scale-105 opacity-80 hover:opacity-100'}`}>
                  {cfg.accentColor===c&&<span className="absolute inset-0 flex items-center justify-center text-white text-[10px] font-bold drop-shadow">✓</span>}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="color" value={cfg.accentColor} onChange={e=>update({accentColor:e.target.value})} className="w-8 h-7 cursor-pointer border border-border bg-transparent p-0 rounded"/>
              <input type="text" value={cfg.accentColor} onChange={e=>/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)&&update({accentColor:e.target.value})}
                className="flex-1 px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            </div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Card Size</div>
            <div className="flex gap-1.5 mb-2">
              {([{label:'CR80 Portrait',w:'54mm',h:'85.6mm'},{label:'CR80 Landscape',w:'85.6mm',h:'54mm'},{label:'A7 Large',w:'70mm',h:'100mm'}]).map(s=>(
                <button key={s.label} onClick={()=>update({width:s.w,height:s.h})}
                  className={`flex-1 py-1.5 text-[8px] font-bold uppercase border transition-all truncate rounded-md ${cfg.width===s.w&&cfg.height===s.h?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            {/* Custom dimensions (mm) — overrides the presets above. */}
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 flex-1">
                <span className="text-[8px] font-bold uppercase text-muted-foreground/70">W</span>
                <input type="number" min={30} max={150} step={0.1} value={parseFloat(cfg.width)||''}
                  onChange={e=>{const v=parseFloat(e.target.value);if(!isNaN(v)&&v>0)update({width:`${Math.min(150,Math.max(30,v))}mm`});}}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
              </label>
              <span className="text-[10px] text-muted-foreground/50 font-bold">×</span>
              <label className="flex items-center gap-1.5 flex-1">
                <span className="text-[8px] font-bold uppercase text-muted-foreground/70">H</span>
                <input type="number" min={30} max={150} step={0.1} value={parseFloat(cfg.height)||''}
                  onChange={e=>{const v=parseFloat(e.target.value);if(!isNaN(v)&&v>0)update({height:`${Math.min(150,Math.max(30,v))}mm`});}}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
              </label>
              <span className="text-[8px] font-bold uppercase text-muted-foreground/50">mm</span>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 font-bold">QR Size</div>
              <span className="text-[9px] font-mono font-bold text-primary">{Math.round((cfg.qrScale??1)*100)}%</span>
            </div>
            <div className="flex gap-1.5 mb-2">
              {([{label:'Compact',v:0.85},{label:'Standard',v:1},{label:'Large',v:1.35}]).map(s=>{
                const active=Math.abs((cfg.qrScale??1)-s.v)<0.001;
                return (
                  <button key={s.label} onClick={()=>update({qrScale:s.v})}
                    className={`flex-1 py-1.5 text-[8px] font-bold uppercase border transition-all truncate rounded-md ${active?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                    {s.label}
                  </button>
                );
              })}
            </div>
            {/* Free scaling — drag to any size between 50% and 200%. */}
            <input type="range" min={0.5} max={2} step={0.05} value={cfg.qrScale??1}
              onChange={e=>update({qrScale:parseFloat(e.target.value)})}
              className="w-full accent-primary cursor-pointer"/>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 font-bold">Card Number</div>
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-mono font-bold text-primary">{Math.round((cfg.codeScale??1)*100)}%</span>
                <button onClick={()=>update({showCode:cfg.showCode===false})}
                  className={`px-2 py-0.5 text-[8px] font-bold uppercase border rounded-md transition-all ${cfg.showCode!==false?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground'}`}>
                  {cfg.showCode!==false?'Shown':'Hidden'}
                </button>
              </div>
            </div>
            <div className={`flex gap-1.5 mb-2 ${cfg.showCode===false?'opacity-40 pointer-events-none':''}`}>
              {([{label:'Compact',v:0.85},{label:'Standard',v:1},{label:'Large',v:1.6}]).map(s=>{
                const active=Math.abs((cfg.codeScale??1)-s.v)<0.001;
                return (
                  <button key={s.label} onClick={()=>update({codeScale:s.v})}
                    className={`flex-1 py-1.5 text-[8px] font-bold uppercase border transition-all truncate rounded-md ${active?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                    {s.label}
                  </button>
                );
              })}
            </div>
            {/* The RC code is the one people read out or type in, so allow it larger than the QR. */}
            <input type="range" min={0.5} max={3} step={0.05} value={cfg.codeScale??1} disabled={cfg.showCode===false}
              onChange={e=>update({codeScale:parseFloat(e.target.value)})}
              className="w-full accent-primary cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"/>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 font-bold">Check Instruction</div>
              <button onClick={()=>update({showCheckNote:cfg.showCheckNote===false})}
                className={`px-2 py-0.5 text-[8px] font-bold uppercase border rounded-md transition-all ${cfg.showCheckNote!==false?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground'}`}>
                {cfg.showCheckNote!==false?'On':'Off'}
              </button>
            </div>
            <textarea rows={2} value={cfg.checkNote??''} onChange={e=>update({checkNote:e.target.value})}
              placeholder="Scan the QR or enter this code at rillcod.com/result-check to confirm this card."
              className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-[11px] leading-snug focus:outline-none focus:border-primary rounded-md resize-none"/>
            <p className="mt-1 text-[8px] leading-snug text-muted-foreground">Printed on the back so anyone holding the card knows how to confirm it.</p>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Header Badge</div>
            <select value={cfg.badgeMode??'label'} onChange={e=>update({badgeMode:e.target.value as CardConfig['badgeMode']})}
              className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-[11px] focus:outline-none focus:border-primary rounded-md">
              <option value="label">Access Card label</option>
              <option value="class">Class</option>
              <option value="custom">Custom text</option>
            </select>
            {(cfg.badgeMode??'label')==='custom' && (
              <input type="text" value={cfg.badgeText||''} onChange={e=>update({badgeText:e.target.value})} placeholder="Badge text"
                className="w-full mt-1.5 px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            )}
            {(cfg.badgeMode??'label')==='class' && (
              <p className="text-[9px] text-muted-foreground/60 mt-1">Shows each student&apos;s <span className="font-semibold">Class</span> (JSS 1, SS 2…) in the header badge. The Class body field is hidden automatically.</p>
            )}
            <p className="text-[9px] text-muted-foreground/60 mt-1">Colour it under Typography → Card Label; hide it with the Card Label toggle.</p>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Corners</div>
            <div className="flex gap-1.5">
              {([{label:'Sharp',v:'sharp'},{label:'Rounded',v:'rounded'},{label:'Pill',v:'pill'}] as const).map(s=>(
                <button key={s.v} onClick={()=>update({cornerRadius:s.v})}
                  className={`flex-1 py-1.5 text-[8px] font-bold uppercase border transition-all rounded-md ${cfg.cornerRadius===s.v?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 font-bold">Logo Size</div>
              <span className="text-[9px] font-mono font-bold text-primary">{Math.round((cfg.logoScale??1)*100)}%</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.05} value={cfg.logoScale??1}
              onChange={e=>update({logoScale:parseFloat(e.target.value)})} className="w-full accent-primary cursor-pointer"/>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 font-bold">Header Size</div>
              <span className="text-[9px] font-mono font-bold text-primary">{Math.round((cfg.headerScale??1)*100)}%</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.05} value={cfg.headerScale??1}
              onChange={e=>update({headerScale:parseFloat(e.target.value)})} className="w-full accent-primary cursor-pointer"/>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Background</div>
            <div className="flex gap-1.5 mb-2">
              {[{label:'White',value:'#ffffff'},{label:'Off-White',value:'#f9fafb'},{label:'Cream',value:'#fffbeb'}].map(c=>(
                <button key={c.value} onClick={()=>update({bgColor:c.value})} style={{background:c.value}}
                  className={`flex-1 py-1.5 border text-[8px] font-bold text-gray-700 transition-all rounded-md ${cfg.bgColor===c.value?'ring-2 ring-primary ring-offset-2 ring-offset-background':'border-border'}`}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="color" value={cfg.bgColor} onChange={e=>update({bgColor:e.target.value})} className="w-8 h-7 cursor-pointer border border-border bg-transparent p-0 rounded"/>
              <input type="text" value={cfg.bgColor} onChange={e=>/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)&&update({bgColor:e.target.value})}
                className="flex-1 px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            </div>
          </div>
          <div className="space-y-2">
            {([{key:'showLogo' as const,label:'Show Logo',desc:'Logo in header'},{key:'showPhotoSlot' as const,label:'Photo Slot',desc:'Student photo space'},{key:'showCardLabel' as const,label:'Card Label',desc:'“Student Access Card” badge'}]).map(opt=>(
              <label key={opt.key} className="flex items-center gap-3 cursor-pointer py-1">
                <div onClick={()=>update({[opt.key]:!cfg[opt.key]})}
                  className={`w-8 h-4 rounded-full flex-shrink-0 transition-all relative ${cfg[opt.key]?'bg-primary':'bg-muted'}`}>
                  <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${cfg[opt.key]?'translate-x-4':'translate-x-0.5'}`}/>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-foreground">{opt.label}</div>
                  <div className="text-[8px] text-muted-foreground">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Card Fields" icon={<CreditCardIcon className="w-3.5 h-3.5"/>} open={openSections.has('fields')} onToggle={()=>toggleSection('fields')}>
          <p className="text-[9px] text-muted-foreground/70 leading-relaxed mb-2">Tick to show a field, edit its label, or reorder with the arrows.</p>
          <div className="space-y-1.5">
            {cfg.fields.map((f,i)=>(
              <div key={f.key} className={`flex items-center gap-1.5 px-2 py-2 border transition-all rounded-lg bg-card ${f.visible?'border-primary/30 bg-primary/5':'border-border'}`}>
                <button onClick={()=>toggleField(f.key)}
                  className={`w-4 h-4 border flex-shrink-0 flex items-center justify-center transition-all rounded ${f.visible?'bg-primary border-primary':'border-border hover:border-primary/50'}`}>
                  {f.visible&&<span className="text-primary-foreground text-[9px] leading-none">✓</span>}
                </button>
                <span className="text-[9px] font-black uppercase tracking-wider text-muted-foreground w-14 flex-shrink-0 truncate">{f.key}</span>
                <input type="text" value={f.label} onChange={e=>updateFieldLabel(f.key,e.target.value)}
                  className="flex-1 px-1.5 py-0.5 bg-background border border-border text-foreground text-[10px] font-mono focus:outline-none focus:border-primary min-w-0 rounded"/>
                <div className="flex flex-col gap-0.5 flex-shrink-0">
                  <button onClick={()=>moveField(i,-1)} disabled={i===0} className="w-4 h-3.5 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-10 transition-colors"><ArrowUpIcon className="w-2.5 h-2.5"/></button>
                  <button onClick={()=>moveField(i,1)} disabled={i===cfg.fields.length-1} className="w-4 h-3.5 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-10 transition-colors"><ArrowDownIcon className="w-2.5 h-2.5"/></button>
                </div>
              </div>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Text" open={openSections.has('text')} onToggle={()=>toggleSection('text')}>
          <div className="space-y-3">
            {([{label:'Org Name',field:'orgName'},{label:'Website',field:'orgWebsite'},{label:'Card Label',field:'cardLabel'},{label:'Footer Left',field:'footerLeft'},{label:'Footer Right',field:'footerRight'}] as const).map(({label,field})=>(
              <div key={field}>
                <div className="text-[8px] uppercase text-muted-foreground mb-1 font-bold">{label}</div>
                <input type="text" value={cfg[field] as string} onChange={e=>update({[field]:e.target.value})}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
              </div>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Typography" open={openSections.has('typography')} onToggle={()=>toggleSection('typography')}>
          <div className="space-y-3">
            {([{elem:'cardLabel' as const,label:'Card Label'},{elem:'orgName' as const,label:'Org Name'},{elem:'studentName' as const,label:'Student Name'},{elem:'school' as const,label:'School'},{elem:'fieldLabel' as const,label:'Field Labels'},{elem:'fieldValue' as const,label:'Field Values'},{elem:'accentValue' as const,label:'Accent Values'},{elem:'footer' as const,label:'Footer'}]).map(({elem,label})=>{
              const s=cfg.typo[elem]??DEFAULT_TYPO[elem];
              return (
                <div key={elem} className="border border-border p-2.5 rounded-lg space-y-2 bg-background">
                  <div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">{label}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div><div className="text-[8px] text-muted-foreground mb-1">Size</div>
                      <input type="text" value={s.fontSize.replace('mm','')} onChange={e=>updateTypo(elem,{fontSize:e.target.value+'mm'})}
                        className="w-full px-1.5 py-1 bg-card border border-border text-foreground text-[10px] font-mono focus:outline-none rounded"/></div>
                    <div><div className="text-[8px] text-muted-foreground mb-1">Weight</div>
                      <select value={s.fontWeight} onChange={e=>updateTypo(elem,{fontWeight:e.target.value})}
                        className="w-full px-1 py-1 bg-card border border-border text-foreground text-[10px] focus:outline-none rounded">
                        <option value="400">Regular</option><option value="600">Semi-Bold</option><option value="700">Bold</option><option value="800">Extra-Bold</option><option value="900">Black</option>
                      </select></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="color" value={s.color.startsWith('rgba')?'#ffffff':s.color} onChange={e=>updateTypo(elem,{color:e.target.value})} className="w-7 h-6 cursor-pointer border border-border bg-transparent p-0 flex-shrink-0 rounded"/>
                    <input type="text" value={s.color} onChange={e=>updateTypo(elem,{color:e.target.value})} className="flex-1 px-1.5 py-1 bg-card border border-border text-foreground text-[9px] font-mono focus:outline-none min-w-0 rounded"/>
                    <div className="flex gap-1">
                      {(['sans','mono'] as const).map(fam=>(
                        <button key={fam} onClick={()=>updateTypo(elem,{fontFamily:fam})}
                          className={`px-1.5 py-1 text-[8px] font-bold uppercase border transition-all rounded ${s.fontFamily===fam?'bg-primary border-primary text-primary-foreground':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>{fam}</button>
                      ))}
                    </div>
                  </div>
                  <div className="bg-white px-3 py-1.5 overflow-hidden border border-border rounded">
                    <span style={{fontSize:s.fontSize,fontWeight:parseInt(s.fontWeight),color:s.color.startsWith('rgba')||s.color==='#ffffff'?'#374151':s.color,fontFamily:s.fontFamily==='mono'?'monospace':'inherit'}}>
                      Sample — {label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </SidebarSection>
      </div>

      {/* Center: Live Preview */}
      <div className={`${designSubTab === 'preview' ? 'flex-1 min-h-0 w-full flex' : 'hidden'} md:flex md:flex-1 flex-col items-center justify-start overflow-y-auto p-4 sm:p-6 min-w-0 bg-muted/20 scrollbar-thin`}
        style={{ backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
        <div className="flex flex-wrap items-center justify-center gap-2 shrink-0 rounded-2xl border border-border bg-card/95 backdrop-blur px-3 py-1.5 shadow-sm">
          <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-black px-1">Live Preview</span>
          <div className="h-4 w-px bg-border" />
          <div className="flex items-center gap-1">
            <button type="button" onClick={()=>setPreviewZoom(z=>Math.max(0.6,+(z-0.1).toFixed(2)))} aria-label="Zoom out" className="w-7 h-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted text-sm font-bold transition-colors">−</button>
            <span className="text-[11px] text-foreground font-mono font-bold w-11 text-center">{Math.round(previewZoom*100)}%</span>
            <button type="button" onClick={()=>setPreviewZoom(z=>Math.min(1.8,+(z+0.1).toFixed(2)))} aria-label="Zoom in" className="w-7 h-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted text-sm font-bold transition-colors">+</button>
          </div>
          <div className="hidden sm:flex items-center gap-1 border-l border-border pl-2">
            {[0.8, 1.0, 1.25, 1.5].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setPreviewZoom(z)}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${Math.abs(previewZoom - z) < 0.02 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                {Math.round(z * 100)}%
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 w-full flex items-center justify-center p-4 sm:p-8 max-w-full overflow-auto touch-pan-x touch-pan-y min-h-[360px]">
          <CardPreview cfg={cfg} scale={previewZoom}/>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-card/95 backdrop-blur px-3 py-2 shadow-sm">
          <button type="button" onClick={handlePrintSample} className="flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition-all rounded-xl shadow-sm">
            <PrinterIcon className="w-4 h-4"/> Print Sample Card
          </button>
          {lastSaved && <span className="text-[11px] text-muted-foreground px-2">Saved {lastSaved.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground text-center max-w-sm px-4">Every bulk print and single card print uses this shared design.</p>
      </div>

      {/* Right sidebar: Generate panel — widened for clear student list visibility */}
      <div className={`${designSubTab === 'generate' ? 'flex-1 min-h-0 w-full flex' : 'hidden'} lg:flex lg:w-[360px] xl:w-[400px] lg:flex-shrink-0 lg:border-l lg:border-border flex-col overflow-hidden bg-card`}>
        <div className="flex-shrink-0 px-4 py-3 border-b border-border space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-black uppercase tracking-wider text-foreground">Students &amp; Cards</div>
            {designStudentsLoaded&&<span className="text-xs text-muted-foreground font-mono font-bold">{designStudents.length} total</span>}
          </div>
          <div className="flex gap-1.5">
            <button onClick={()=>loadDesignStudents(false)} disabled={designStudentsLoading||designStudentsLoaded}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-black transition-all disabled:opacity-40 rounded-xl">
              {designStudentsLoading?<><div className="w-3.5 h-3.5 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin"/>Loading…</>:<><ArrowDownTrayIcon className="w-4 h-4"/>Load Students</>}
            </button>
            {designStudentsLoaded&&(
              <button onClick={()=>loadDesignStudents(true)} disabled={designStudentsLoading} title="Refresh student list" className="px-3 py-2 border border-border hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-black transition-all disabled:opacity-40 rounded-xl">↺</button>
            )}
          </div>
        </div>
        {designStudentsLoaded&&(
          <>
            <div className="flex-shrink-0 px-4 py-2.5 border-b border-border space-y-2 bg-muted/20">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span>
                  <strong className="text-primary">{designSelectedIds.size}</strong> selected · <strong className="text-foreground">{visibleDesignStudents.length}</strong> shown
                </span>
                <div className="flex items-center gap-1.5">
                  <button onClick={()=>setDesignSelectedIds(new Set(visibleDesignStudents.map(s=>s.id)))} className="px-2.5 py-1 bg-background hover:bg-muted border border-border text-[11px] font-bold text-foreground transition-all rounded-lg">All</button>
                  <button onClick={()=>setDesignSelectedIds(new Set())} className="px-2.5 py-1 bg-background hover:bg-muted border border-border text-[11px] font-bold text-muted-foreground hover:text-foreground transition-all rounded-lg">Clear</button>
                </div>
              </div>
              {designSelectedIds.size>0&&(
                <button onClick={()=>printDesignCards(designStudents.filter(s=>designSelectedIds.has(s.id)))}
                  className="w-full min-h-9 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black transition-all rounded-xl shadow-sm">
                  <PrinterIcon className="w-4 h-4"/> Print {designSelectedIds.size} Selected Card{designSelectedIds.size === 1 ? '' : 's'}
                </button>
              )}
              <div className="relative">
                <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/70"/>
                <input aria-label="Search students by name, RC code, or class" value={designSearch} onChange={e=>setDesignSearch(e.target.value)} placeholder="Search student name, RC code, class…"
                  className="w-full pl-8 pr-3 py-2 bg-background border border-border text-foreground text-xs placeholder-muted-foreground/60 focus:outline-none focus:border-primary rounded-xl"/>
              </div>
              <details className="rounded-xl border border-border bg-background/60 px-3 py-2">
                <summary className="cursor-pointer text-xs font-bold text-foreground flex items-center justify-between">
                  <span>Filters &amp; Grouping {designFiltersActive ? '(Active)' : ''}</span>
                  <span className="text-[10px] text-muted-foreground">▾</span>
                </summary>
                <div className="mt-2.5 space-y-2">
                  {designFiltersActive && (
                    <button type="button" onClick={resetDesignFilters}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                      Reset filters
                    </button>
                  )}
                  {canDeleteAccounts && (
                    <label className="flex items-center gap-2 cursor-pointer px-1">
                      <input type="checkbox" checked={designShowHidden} onChange={(e) => { setDesignShowHidden(e.target.checked); setDesignStudentsLoaded(false); setTimeout(() => loadDesignStudents(true), 0); }}
                        className="rounded border-border"/>
                      <span className="text-[11px] font-semibold text-muted-foreground">Show hidden / archived students</span>
                    </label>
                  )}
                  <select value={designReportFilter} onChange={e=>setDesignReportFilter(e.target.value as ReportFilter)} aria-label="Progress report"
                    className={`${designSelectClass} ${designReportFilter !== 'all' ? 'border-primary/40 bg-primary/5' : ''}`}>
                <option value="all">All students ({designReportCounts.total})</option>
                <option value="published">Published report ({designReportCounts.published})</option>
                <option value="draft">Draft only ({designReportCounts.draft})</option>
                <option value="no_report">No report ({designReportCounts.noReport})</option>
              </select>
              {showDesignSchoolFilter && (
                <select
                  value={designSelectedSchool}
                  onChange={(e) => {
                    setDesignSelectedSchool(e.target.value);
                    setDesignSelectedGrade('all');
                    setDesignSelectedClass('all');
                  }}
                  aria-label="School"
                  className={`${designSelectClass} ${designSelectedSchool !== 'all' ? 'border-primary/40 bg-primary/5' : ''}`}
                >
                  <option value="all">All schools ({designHierarchyPool.length})</option>
                  {designHierarchySchools.map((s) => (
                    <option key={s} value={s}>
                      {s} ({countHierarchy(designHierarchyPool, designHierarchyPick, designHierarchyFilter, 'school', s)})
                    </option>
                  ))}
                </select>
              )}
              {designHierarchyGrades.length > 0 && (
                <select
                  value={designSelectedGrade}
                  disabled={designGradesNeedSchool}
                  onChange={(e) => {
                    setDesignSelectedGrade(e.target.value);
                    setDesignSelectedClass('all');
                  }}
                  aria-label="Class (grade)"
                  className={`${designSelectClass} ${designSelectedGrade !== 'all' ? 'border-primary/40 bg-primary/5' : ''}`}
                >
                  <option value="all">
                    {designGradesNeedSchool ? 'Pick school first' : `All classes (${designHierarchyPool.length})`}
                  </option>
                  {designHierarchyGrades.map((g) => (
                    <option key={g} value={g}>
                      {g} ({countHierarchy(designHierarchyPool, designHierarchyPick, designHierarchyFilter, 'grade', g)})
                    </option>
                  ))}
                </select>
              )}
              {designHierarchySections.length > 0 && (
                <select
                  value={designSelectedClass}
                  disabled={designSectionsNeedClass}
                  onChange={(e) => setDesignSelectedClass(e.target.value)}
                  aria-label="Section"
                  className={`${designSelectClass} ${designSelectedClass !== 'all' ? 'border-primary/40 bg-primary/5' : ''}`}
                >
                  <option value="all">
                    {designSectionsNeedClass ? 'Pick class first' : `All sections (${designHierarchyPool.length})`}
                  </option>
                  {designHierarchySections.map((c) => (
                    <option key={c} value={c}>
                      {sectionFilterLabel(c)} ({countHierarchy(designHierarchyPool, designHierarchyPick, designHierarchyFilter, 'section', c)})
                    </option>
                  ))}
                </select>
              )}
              {(designHierarchyGrades.length > 1 || designHierarchySections.length > 1) && (
                <select value={designGroupMode} onChange={e=>setDesignGroupMode(e.target.value as GroupMode)} aria-label="Layout"
                  className={`${designSelectClass} ${designGroupMode !== 'hierarchy' ? 'border-primary/40 bg-primary/5' : ''}`}>
                  <option value="hierarchy">School → class → section</option>
                  <option value="none">Flat list</option>
                  {designHierarchyGrades.length > 1 && <option value="grade">Group by class</option>}
                  {designHierarchySections.length > 1 && <option value="section">Group by section</option>}
                </select>
              )}
              <p className="text-[10px] text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400"/> Published</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-400"/> Draft</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400"/> No report</span>
              </p>
                </div>
              </details>
            </div>
            <div className="flex-1 min-h-[260px] overflow-y-auto scrollbar-thin">
              {visibleDesignStudents.length===0?(
                <div className="px-4 py-8 text-center text-[10px] text-muted-foreground">No students match filters.</div>
              ):designGroupMode==='hierarchy'?(
                designGroupedByHierarchy.map(({ className, sections }) => (
                  <div key={className}>
                    <div className="flex items-center gap-2 px-4 py-2 bg-muted/40 border-b border-border sticky top-0 z-20">
                      <span className="text-[9px] font-black uppercase tracking-widest text-foreground flex-1 truncate">Class: {className}</span>
                      <button
                        onClick={() => void printDesignCards(
                          sections.flatMap((sec) => sec.items),
                          `Class — ${className}`,
                          { groupBy: 'section' },
                        )}
                        className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors whitespace-nowrap"
                      >
                        Print class
                      </button>
                    </div>
                    {sections.map(({ sectionName, items }) => {
                      const sectionIds = items.map((s) => s.id);
                      const allSel = sectionIds.every((id) => designSelectedIds.has(id));
                      return (
                        <div key={`${className}-${sectionName}`}>
                          <div className="flex items-center gap-2 px-4 py-1.5 bg-muted/20 border-b border-border/60 sticky top-8 z-10">
                            <span className="text-[8px] font-black uppercase tracking-widest text-muted-foreground flex-1 truncate">
                              Section: {sectionName}
                            </span>
                            <button
                              onClick={() => void printDesignCards(items, `Section — ${sectionName}`, { groupBy: 'none' })}
                              className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors whitespace-nowrap"
                            >
                              Print
                            </button>
                            <button
                              onClick={() => setDesignSelectedIds((prev) => {
                                const n = new Set(prev);
                                if (allSel) sectionIds.forEach((id) => n.delete(id));
                                else sectionIds.forEach((id) => n.add(id));
                                return n;
                              })}
                              className="text-[8px] font-bold text-primary hover:text-primary/80 transition-colors whitespace-nowrap"
                            >
                              {allSel ? '✗ Desel' : `✓ ${items.length}`}
                            </button>
                          </div>
                          {items.map((s) => {
                            const sel = designSelectedIds.has(s.id);
                            return (
                              <div key={s.id} onClick={() => setDesignSelectedIds((prev) => {
                                const n = new Set(prev);
                                if (n.has(s.id)) n.delete(s.id); else n.add(s.id);
                                return n;
                              })}
                                className={`flex items-center gap-2.5 px-4 py-2.5 cursor-pointer transition-all border-b border-border/40 ${sel ? 'bg-primary/5 border-l-2 border-l-primary' : 'hover:bg-muted/40 border-l-2 border-l-transparent'}`}>
                                <div className={`w-4 h-4 border flex-shrink-0 flex items-center justify-center transition-all rounded ${sel ? 'bg-primary border-primary' : 'border-border'}`}>
                                  {sel && <span className="text-primary-foreground text-[8px]">✓</span>}
                                </div>
                                <p className="text-xs font-bold text-foreground break-words leading-snug flex-1">{s.full_name}{s.is_hidden && <span className="ml-1 text-[8px] text-rose-600 dark:text-rose-400">HIDDEN</span>}</p>
                                <span title={reportDotTitle(s)} className={`w-2 h-2 rounded-full flex-shrink-0 ${reportDotClass(s)}`} />
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ))
              ):designGroupMode!=='none'?(
                (designGrouped ?? []).map(([groupLabel,classStudents])=>{
                  const classIds=classStudents.map(s=>s.id);
                  const allSel=classIds.every(id=>designSelectedIds.has(id));
                  const groupPrefix = designGroupMode === 'grade' ? 'Class' : 'Section';
                  return (
                    <div key={groupLabel}>
                      <div className="flex items-center gap-2 px-4 py-1.5 bg-muted/30 border-b border-border sticky top-0 z-10">
                        <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground flex-1 truncate">{groupPrefix}: {groupLabel}</span>
                        <button onClick={()=>void printDesignCards(classStudents, `${groupPrefix} — ${groupLabel}`, { groupBy: 'none' })}
                          className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors whitespace-nowrap">
                          Print
                        </button>
                        <button onClick={()=>setDesignSelectedIds(prev=>{
                          const n=new Set(prev);
                          if(allSel) classIds.forEach(id=>n.delete(id)); else classIds.forEach(id=>n.add(id));
                          return n;
                        })}
                          className="text-[8px] font-bold text-primary hover:text-primary/80 transition-colors whitespace-nowrap">
                          {allSel?'✗ Desel':`✓ ${classStudents.length}`}
                        </button>
                      </div>
                      {classStudents.map(s=>{
                        const sel=designSelectedIds.has(s.id);
                        return (
                          <div key={s.id} onClick={()=>setDesignSelectedIds(prev=>{
                            const n=new Set(prev);
                            if(n.has(s.id)) n.delete(s.id); else n.add(s.id);
                            return n;
                          })}
                            className={`flex items-center gap-2.5 px-4 py-2.5 cursor-pointer transition-all border-b border-border/40 ${sel?'bg-primary/5 border-l-2 border-l-primary':'hover:bg-muted/40 border-l-2 border-l-transparent'}`}>
                            <div className={`w-4 h-4 border flex-shrink-0 flex items-center justify-center transition-all rounded ${sel?'bg-primary border-primary':'border-border'}`}>
                              {sel&&<span className="text-primary-foreground text-[8px]">✓</span>}
                            </div>
                            <p className="text-xs font-bold text-foreground break-words leading-snug flex-1">{s.full_name}{s.is_hidden && <span className="ml-1 text-[8px] text-rose-600 dark:text-rose-400">HIDDEN</span>}</p>
                            <span title={reportDotTitle(s)}
                              className={`w-2 h-2 rounded-full flex-shrink-0 ${reportDotClass(s)}`} />
                            {canDeleteAccounts && (
                              <button type="button" onClick={(e) => { e.stopPropagation(); permanentlyDeleteHolder({ id: s.id, name: s.full_name || 'Unknown', email: s.email || 'N/A', roleLabel: 'Student', school: s.school_name || '', badge: '', gradeLevel: s.grade || '', sectionClass: s.section_class || '', profileUrl: '', schoolId: null, isHidden: !!s.is_hidden }); }}
                                className="p-1 rounded border border-rose-600/30 text-rose-600 dark:text-rose-400 hover:bg-rose-600/10" title="Permanently wipe account">
                                <TrashIcon className="w-3 h-3"/>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              ):(
                <div className="divide-y divide-border/40">
                  {visibleDesignStudents.map(s=>{
                    const sel=designSelectedIds.has(s.id);
                    return (
                      <div key={s.id} onClick={()=>setDesignSelectedIds(prev=>{
                        const n=new Set(prev);
                        if(n.has(s.id)) n.delete(s.id); else n.add(s.id);
                        return n;
                      })}
                        className={`flex items-center gap-2.5 px-4 py-3 cursor-pointer transition-all ${sel?'bg-primary/5 border-l-2 border-l-primary':'hover:bg-muted/40 border-l-2 border-l-transparent'}`}>
                        <div className={`w-4 h-4 border flex-shrink-0 flex items-center justify-center transition-all rounded ${sel?'bg-primary border-primary':'border-border'}`}>
                          {sel&&<span className="text-primary-foreground text-[9px]">✓</span>}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-bold text-foreground truncate">{s.full_name}{s.is_hidden && <span className="ml-1 text-[8px] text-rose-600 dark:text-rose-400">HIDDEN</span>}</p>
                          <p className="text-[9px] text-muted-foreground truncate">{[s.grade, s.section_class].filter(Boolean).join(' · ') || '—'}</p>
                        </div>
                        <span title={reportDotTitle(s)}
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${reportDotClass(s)}`} />
                        {canDeleteAccounts && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); permanentlyDeleteHolder({ id: s.id, name: s.full_name || 'Unknown', email: s.email || 'N/A', roleLabel: 'Student', school: s.school_name || '', badge: '', gradeLevel: s.grade || '', sectionClass: s.section_class || '', profileUrl: '', schoolId: null, isHidden: !!s.is_hidden }); }}
                            className="p-1 rounded border border-rose-600/30 text-rose-600 dark:text-rose-400 hover:bg-rose-600/10" title="Permanently wipe account">
                            <TrashIcon className="w-3 h-3"/>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
        {!designStudentsLoaded&&(
          <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <UserGroupIcon className="w-9 h-9 text-muted-foreground/30"/>
            <p className="text-[11px] text-muted-foreground leading-relaxed max-w-[190px]">Load students to select and print access cards using the saved template.</p>
            <button onClick={()=>loadDesignStudents(false)} disabled={designStudentsLoading}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground text-[10px] font-black uppercase tracking-widest rounded-lg transition-all disabled:opacity-40">
              {designStudentsLoading?<><div className="w-3 h-3 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin"/>Loading…</>:<><ArrowDownTrayIcon className="w-3.5 h-3.5"/>Load Students</>}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // ── Manage Tab Render ─────────────────────────────────────────────────────
  const renderManageTab = () => {
    const selectedRecords = filtered.filter((r) => selectedIds.has(r.id));
    const missingScope = cardActionScope(filtered, selectedIds, dbCardsMap).missing;
    const unissuedInFiltered = filtered.filter((r) => cardStatus(r) === 'unissued');
    const publishedInFiltered = filtered.filter((r) => r.has_published_report);

    return (
    <div className="flex flex-col flex-1 md:min-h-0 md:overflow-hidden bg-background">
      {/* On mobile let the page scroll naturally so the student name/roster section has full screen room */}
      <div className="flex-none border-b border-border bg-card shadow-sm">
        {/* Interactive 1-click Stat & Quick-Filter Strip */}
        <div className="hidden md:flex items-center gap-2 px-4 pt-3 pb-2 overflow-x-auto scrollbar-none">
          {[
            { id: 'all' as StatusFilter, label: 'All', value: counts.total, active: statusFilter === 'all' && reportFilter === 'all', tone: 'primary' },
            { id: 'active' as StatusFilter, label: 'Issued', value: counts.issued, active: statusFilter === 'active', tone: 'emerald' },
            { id: 'unissued' as StatusFilter, label: 'Not Issued', value: counts.unissued, active: statusFilter === 'unissued', tone: 'amber' },
            { id: 'revoked' as StatusFilter, label: 'Revoked', value: counts.revoked, active: statusFilter === 'revoked', tone: 'rose' },
          ].map((stat) => (
            <button
              key={stat.id}
              type="button"
              onClick={() => {
                setStatusFilter(stat.id);
                if (stat.id === 'all') setReportFilter('all');
              }}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all shrink-0 ${
                stat.active
                  ? stat.tone === 'emerald'
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 shadow-sm'
                    : stat.tone === 'amber'
                      ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200 shadow-sm'
                      : stat.tone === 'rose'
                        ? 'border-rose-500/50 bg-rose-500/10 text-rose-800 dark:text-rose-200 shadow-sm'
                        : 'border-primary/50 bg-primary/10 text-primary shadow-sm'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-muted-foreground/40'
              }`}
            >
              <span>{stat.label}</span>
              <span className="rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground">{stat.value}</span>
            </button>
          ))}
          {cardType === 'student' && (
            <button
              type="button"
              onClick={() => setReportFilter(reportFilter === 'published' ? 'all' : 'published')}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all shrink-0 ${
                reportFilter === 'published'
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 shadow-sm'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-muted-foreground/40'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Reports Ready</span>
              <span className="rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground">{reportCounts.published}</span>
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground shrink-0">
            <span className="font-bold text-foreground">{filtered.length}</span>
            <span>{filtered.length !== counts.total ? `of ${counts.total}` : ''} showing</span>
          </div>
        </div>

        {/* Search + Sort + Utility Bar */}
        <div className="flex flex-col md:flex-row md:items-center gap-2 px-3 sm:px-4 py-2.5">
          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-72 md:flex-none min-w-0">
              <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60"/>
              <input
                aria-label="Search card holders by name, RC code, class or school"
                value={manageQuery}
                onChange={e=>setManageQuery(e.target.value)}
                placeholder="Search name, RC code, class, school…"
                className="w-full min-h-10 pl-9 pr-8 py-2 text-xs bg-background border border-border rounded-xl text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition-all"
              />
              {manageQuery && (
                <button
                  type="button"
                  onClick={() => setManageQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  ×
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setManageToolsOpen((v) => !v)}
              aria-expanded={manageToolsOpen}
              className={`md:hidden shrink-0 min-h-10 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${manageToolsOpen || manageFiltersActive ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground bg-background'}`}
            >
              {manageToolsOpen ? 'Hide filters' : 'Show filters'}
              {manageFiltersActive && !manageToolsOpen ? ' •' : ''}
            </button>
            <button type="button" onClick={()=>{loadManageConfig(cardType);loadRecords(cardType);loadDbCards(cardType);}}
              title="Refresh cards and records"
              aria-label="Refresh cards and records"
              className="md:hidden min-h-10 min-w-10 flex items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors bg-background shrink-0">
              <ArrowPathIcon className="w-4 h-4"/>
            </button>
          </div>

          <select
            value={manageSort}
            onChange={(e) => setManageSort(e.target.value as ManageSortMode)}
            aria-label="Sort card holders"
            className={`hidden md:block ${manageSelectClass} md:w-48 ${manageSort !== 'hierarchy' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}
          >
            <option value="hierarchy">Sort: School → Class</option>
            <option value="name_asc">Sort: Name (A → Z)</option>
            <option value="name_desc">Sort: Name (Z → A)</option>
            <option value="status_unissued">Sort: Unissued first</option>
            <option value="status_active">Sort: Issued first</option>
            {cardType === 'student' && <option value="report_ready">Sort: Published report first</option>}
            <option value="rc_code">Sort: RC Code</option>
          </select>

          <div className="hidden md:flex items-center gap-2 md:ml-auto overflow-x-auto scrollbar-none">
            {manageFiltersActive && (
              <button type="button" onClick={resetManageFilters}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border border-border text-muted-foreground hover:text-foreground bg-background hover:bg-muted transition-colors shrink-0">
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const target = selectedRecords.length ? selectedRecords : filtered;
                if (!target.length) return;
                const label = selectedGrade !== 'all' ? selectedGrade : selectedSchool !== 'all' ? selectedSchool : `${cardType}s`;
                try {
                  await downloadClassCredentialsPdf({
                    className: label,
                    schoolName: selectedSchool !== 'all' ? selectedSchool : schoolLock || null,
                    students: target.map((r) => ({
                      id: r.id,
                      full_name: r.name,
                      grade: r.gradeLevel || null,
                      email: r.email === 'N/A' ? null : r.email,
                      temp_password: r.tempPassword ?? null,
                    })),
                  });
                  toast.success(`Downloaded Login + Password + RC PDF (${target.length})`);
                } catch {
                  toast.error('Could not download PDF');
                }
              }}
              disabled={filtered.length === 0}
              title="Download straight A4 PDF of Username, Password & RC Number (no published result required)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 transition-colors disabled:opacity-40 shrink-0"
            >
              <DocumentTextIcon className="w-3.5 h-3.5" /> Login + RC PDF
            </button>
            <button
              type="button"
              onClick={() => exportManageCsv(selectedRecords.length ? selectedRecords : filtered, `${cardType}-cards`)}
              disabled={filtered.length === 0}
              title="Download CSV spreadsheet of current or selected records"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-border text-foreground hover:bg-muted transition-colors bg-background disabled:opacity-40 shrink-0"
            >
              <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => void copyRcSummaryList(selectedRecords.length ? selectedRecords : filtered)}
              disabled={filtered.length === 0}
              title="Copy formatted Name + RC Code list"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-border text-foreground hover:bg-muted transition-colors bg-background disabled:opacity-40 shrink-0"
            >
              <ClipboardIcon className="w-3.5 h-3.5" /> Copy RCs
            </button>
            <button type="button" onClick={()=>{loadManageConfig(cardType);loadRecords(cardType);loadDbCards(cardType);}}
              title="Refresh cards and records"
              aria-label="Refresh cards and records"
              className="p-2 rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors bg-background shrink-0">
              <ArrowPathIcon className="w-4 h-4"/>
            </button>
            {canDeleteAccounts && cardType === 'student' && (
              <button type="button" onClick={()=>{ setShowHiddenAccounts(v => !v); setSelectedIds(new Set()); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 ${showHiddenAccounts?'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300':'border-border text-muted-foreground hover:text-foreground bg-background hover:bg-muted'}`}>
                {showHiddenAccounts ? 'Active only' : 'Hidden'}
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 md:hidden">
            {manageViewControl}
            <details className="relative shrink-0">
              <summary className="min-h-11 inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-muted marker:content-none">
                <span>Exports</span>
                <span className="text-[10px] opacity-60">▾</span>
              </summary>
              <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-border bg-card p-1.5 shadow-xl space-y-1">
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={async () => {
                    const target = selectedRecords.length ? selectedRecords : filtered;
                    if (!target.length) return;
                    const label = selectedGrade !== 'all' ? selectedGrade : selectedSchool !== 'all' ? selectedSchool : `${cardType}s`;
                    try {
                      await downloadClassCredentialsPdf({
                        className: label,
                        schoolName: selectedSchool !== 'all' ? selectedSchool : schoolLock || null,
                        students: target.map((r) => ({
                          id: r.id,
                          full_name: r.name,
                          grade: r.gradeLevel || null,
                          email: r.email === 'N/A' ? null : r.email,
                          temp_password: r.tempPassword ?? null,
                        })),
                      });
                      toast.success(`Downloaded Login + Password + RC PDF (${target.length})`);
                    } catch {
                      toast.error('Could not download PDF');
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-primary hover:bg-primary/10 disabled:opacity-40"
                >
                  <DocumentTextIcon className="w-3.5 h-3.5" /> Login + RC PDF
                </button>
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => void copyRcSummaryList(selectedRecords.length ? selectedRecords : filtered)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40"
                >
                  <ClipboardIcon className="w-3.5 h-3.5" /> Copy RC List
                </button>
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => exportManageCsv(selectedRecords.length ? selectedRecords : filtered, `${cardType}-cards`)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40"
                >
                  <ArrowDownTrayIcon className="w-3.5 h-3.5" /> Export CSV
                </button>
                {canDeleteAccounts && cardType === 'student' && (
                  <button
                    type="button"
                    onClick={() => { setShowHiddenAccounts(v => !v); setSelectedIds(new Set()); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                  >
                    {showHiddenAccounts ? 'Show Active Only' : 'Show Hidden Accounts'}
                  </button>
                )}
              </div>
            </details>
          </div>
        </div>

        <div className={`${manageToolsOpen ? 'block' : 'hidden'} md:block`}>
        {manageHierarchyGrades.length > 1 && cardType === 'student' && manageView !== 'roster' && !manageGradesNeedSchool && (
          <div className="px-4 py-2 border-t border-border/40 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground shrink-0 mr-1">Class:</span>
            <button
              type="button"
              onClick={() => { setSelectedGrade('all'); setSelectedClass('all'); }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 transition-colors ${selectedGrade === 'all' ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-background text-muted-foreground border-border hover:text-foreground'}`}
            >
              All ({manageHierarchyPool.length})
            </button>
            {manageHierarchyGrades.map((grade) => {
              const active = selectedGrade === grade;
              const cnt = countHierarchy(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter, 'grade', grade);
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => { setSelectedGrade(active ? 'all' : grade); setSelectedClass('all'); }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 transition-colors ${active ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-background text-muted-foreground border-border hover:text-foreground'}`}
                >
                  {grade} ({cnt})
                </button>
              );
            })}
          </div>
        )}
        {showHiddenAccounts && canDeleteAccounts && records.length > 0 && (
          <div className="px-4 pb-2 flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">Hidden accounts — soft-deleted but still in database</span>
            <button disabled={bulkDeleting} onClick={()=>purgeAllHidden()}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide border border-rose-600/35 text-rose-600 dark:text-rose-400 hover:bg-rose-600/10 rounded-lg disabled:opacity-50 transition-colors bg-background">
              <TrashIcon className="w-3 h-3"/> Wipe all hidden ({records.length})
            </button>
          </div>
        )}

        <div className="px-4 pb-2.5 border-t border-border/40 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={manageSort}
              onChange={(e) => setManageSort(e.target.value as ManageSortMode)}
              aria-label="Sort card holders on mobile"
              className={`md:hidden ${manageSelectClass} ${manageSort !== 'hierarchy' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}
            >
              <option value="hierarchy">Sort: School → Class</option>
              <option value="name_asc">Sort: Name (A → Z)</option>
              <option value="name_desc">Sort: Name (Z → A)</option>
              <option value="status_unissued">Sort: Unissued first</option>
              <option value="status_active">Sort: Issued first</option>
              {cardType === 'student' && <option value="report_ready">Sort: Published report first</option>}
              <option value="rc_code">Sort: RC Code</option>
            </select>
            <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value as StatusFilter)} aria-label="Card status"
              className={`${manageSelectClass} ${statusFilter !== 'all' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}>
              <option value="all">All statuses ({counts.total})</option>
              <option value="active">Issued ({counts.issued})</option>
              <option value="unissued">Unissued ({counts.unissued})</option>
              <option value="revoked">Revoked ({counts.revoked})</option>
              <option value="expired">Expired ({counts.expired})</option>
            </select>
            {cardType === 'student' && (
              <select value={reportFilter} onChange={e=>setReportFilter(e.target.value as ReportFilter)} aria-label="Progress report"
                className={`${manageSelectClass} ${reportFilter !== 'all' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}>
                <option value="all">All reports ({reportCounts.total})</option>
                <option value="published">Published report ({reportCounts.published})</option>
                <option value="draft">Draft only ({reportCounts.draft})</option>
                <option value="no_report">No report ({reportCounts.noReport})</option>
              </select>
            )}
            {manageHierarchySchools.length > 1 && !schoolLock && (
              <select
                value={selectedSchool}
                onChange={(e) => {
                  setSelectedSchool(e.target.value);
                  setSelectedGrade('all');
                  setSelectedClass('all');
                  setSelectedRosterGrades(new Set());
                }}
                aria-label="School"
                className={`${manageSelectClass} max-w-[220px] ${selectedSchool !== 'all' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}
              >
                <option value="all">All schools ({manageHierarchyPool.length})</option>
                {manageHierarchySchools.map((s) => (
                  <option key={s} value={s}>
                    {s} ({countHierarchy(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter, 'school', s)})
                  </option>
                ))}
              </select>
            )}
            {manageHierarchyGrades.length > 0 && cardType === 'student' && (
              <select
                value={selectedGrade}
                disabled={manageGradesNeedSchool}
                onChange={(e) => {
                  setSelectedGrade(e.target.value);
                  setSelectedClass('all');
                  setSelectedRosterGrades(new Set());
                }}
                aria-label="Class (grade)"
                className={`${manageSelectClass} max-w-[200px] ${selectedGrade !== 'all' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}
              >
                <option value="all">
                  {manageGradesNeedSchool ? 'Pick school first' : `All classes (${manageHierarchyPool.length})`}
                </option>
                {manageHierarchyGrades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade} ({countHierarchy(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter, 'grade', grade)})
                  </option>
                ))}
              </select>
            )}
            {manageHierarchySections.length > 0 && (
              <select
                value={selectedClass}
                disabled={manageSectionsNeedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                aria-label="Section"
                className={`${manageSelectClass} max-w-[200px] ${selectedClass !== 'all' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}
              >
                <option value="all">
                  {manageSectionsNeedClass ? 'Pick class first' : `All sections (${manageHierarchyPool.length})`}
                </option>
                {manageHierarchySections.map((cls) => (
                  <option key={cls} value={cls}>
                    {sectionFilterLabel(cls)} ({countHierarchy(manageHierarchyPool, manageHierarchyPick, manageHierarchyFilter, 'section', cls)})
                  </option>
                ))}
              </select>
            )}
            {cardType !== 'parent' && (manageHierarchyGrades.length > 0 || manageHierarchySections.length > 0) && (
              <select value={groupMode} onChange={e=>setGroupMode(e.target.value as GroupMode)} aria-label="Layout"
                className={`${manageSelectClass} ${groupMode !== 'hierarchy' ? 'border-primary/40 bg-primary/5 font-semibold' : ''}`}>
                <option value="hierarchy">Group: School → Class</option>
                <option value="none">Flat list</option>
                {manageHierarchyGrades.length > 0 && <option value="grade">Group by class</option>}
                {manageHierarchySections.length > 0 && <option value="section">Group by section</option>}
              </select>
            )}
          </div>
        </div>
        </div>

        {/* Smart Selection, Print & Bulk Action Bar */}
        <div
          className={`flex flex-wrap items-center gap-2 px-4 py-2.5 border-t border-border [&_button]:min-h-10 [&_select]:min-h-10 transition-colors ${selectedIds.size > 0 ? 'bg-primary/5' : 'bg-muted/20'}`}
          aria-label="Card actions"
        >
          {/* Actions stay available when filters are closed on phones. */}
          <div className="hidden md:block">{manageViewControl}</div>

          {filtered.length > 0 && selectedIds.size === 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => setSelectedIds(new Set(filtered.map(r => r.id)))}
                className="px-3 py-1.5 text-xs font-semibold border border-border text-foreground hover:bg-muted rounded-xl transition-colors bg-background">
                Select all ({filtered.length})
              </button>
              {unissuedInFiltered.length > 0 && unissuedInFiltered.length < filtered.length && (
                <button type="button" onClick={() => setSelectedIds(new Set(unissuedInFiltered.map(r => r.id)))}
                  className="px-2.5 py-1.5 text-xs font-semibold border border-amber-500/35 text-amber-800 dark:text-amber-200 hover:bg-amber-500/10 rounded-xl transition-colors bg-background">
                  Select unissued ({unissuedInFiltered.length})
                </button>
              )}
              {cardType === 'student' && publishedInFiltered.length > 0 && publishedInFiltered.length < filtered.length && (
                <button type="button" onClick={() => setSelectedIds(new Set(publishedInFiltered.map(r => r.id)))}
                  className="hidden lg:inline-flex px-2.5 py-1.5 text-xs font-semibold border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/10 rounded-xl transition-colors bg-background">
                  Select reports ready ({publishedInFiltered.length})
                </button>
              )}
            </div>
          )}

          {selectedIds.size > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
                {selectedIds.size} selected
              </span>
              <button type="button" onClick={() => setSelectedIds(new Set())} className="px-3 py-1.5 text-xs font-semibold border border-border text-muted-foreground hover:text-foreground rounded-xl transition-colors bg-background hover:bg-muted">
                Clear
              </button>
              {manageView !== 'roster' && (
                <button type="button" onClick={() => printManageCards(selectedRecords, `Selected ${cardType} cards`)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl transition-colors shadow-sm">
                  <PrinterIcon className="w-3.5 h-3.5" /> Print cards ({selectedIds.size})
                </button>
              )}
              {cardType === 'student' && (
                <>
                  <button type="button" onClick={() => void printManageRosterPdf(selectedRecords, `Selected students — RC roster`)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl transition-colors shadow-sm bg-emerald-700 text-white hover:bg-emerald-800">
                    <PrinterIcon className="w-3.5 h-3.5" /> Print roster ({selectedIds.size})
                  </button>
                  <button type="button" onClick={() => void saveManageRosterPdf(selectedRecords, `${cardType}-rc-roster-selected`)}
                    className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-border text-foreground hover:bg-muted bg-background transition-colors">
                    <ArrowDownTrayIcon className="w-3.5 h-3.5" /> Save PDF
                  </button>
                </>
              )}
              {canDeleteAccounts && (
                <button type="button" disabled={bulkDeleting} onClick={() => bulkPermanentlyDelete()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-rose-600/35 text-rose-600 dark:text-rose-400 hover:bg-rose-600/10 rounded-xl disabled:opacity-50 transition-colors bg-background">
                  {bulkDeleting ? <span className="w-3 h-3 border border-rose-600 border-t-transparent rounded-full animate-spin" /> : <TrashIcon className="w-3.5 h-3.5" />}
                  Delete ({selectedIds.size})
                </button>
              )}
            </>
          )}

          {missingScope.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select value={issueValidityMonths} onChange={e=>setIssueValidityMonths(Number(e.target.value))}
                title="How long newly issued cards stay valid"
                aria-label="Card validity period"
                className="text-xs font-semibold bg-background border border-border rounded-xl px-2.5 py-1.5 text-muted-foreground focus:outline-none focus:border-primary cursor-pointer">
                <option value={0}>No expiry</option>
                <option value={6}>Valid 6 months</option>
                <option value={12}>Valid 1 year</option>
                <option value={24}>Valid 2 years</option>
                <option value={36}>Valid 3 years</option>
              </select>
              <button type="button" disabled={bulkIssuing} onClick={()=>bulkIssueList(cardActionScope(filtered, selectedIds, dbCardsMap).missing)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 rounded-xl disabled:opacity-50 transition-colors">
                {bulkIssuing ? 'Creating cards…' : `Issue missing (${missingScope.length})`}
              </button>
            </div>
          )}

          {manageView !== 'roster' && selectedIds.size === 0 && filtered.length > 0 && (
            <button type="button" onClick={()=>printManageCards(filtered,`${cardType} access cards`, { groupBy: groupMode === 'section' ? 'section' : 'grade' })}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl transition-colors shadow-sm md:ml-auto">
              <PrinterIcon className="w-3.5 h-3.5"/> Print cards ({filtered.length})
            </button>
          )}
          {cardType === 'student' && filteredRosterRows.length > 0 && selectedIds.size === 0 && (
            <>
              <button type="button" onClick={()=>void printManageRosterPdf(filtered, `${cardType} RC roster`, { splitByClass: true })}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 rounded-xl transition-colors shadow-sm">
                <PrinterIcon className="w-3.5 h-3.5"/> Print class lists
              </button>
              <button type="button" onClick={()=>void saveManageRosterPdf(filtered, `${cardType}-rc-roster`, { splitByClass: true })}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border text-foreground hover:bg-muted rounded-xl transition-colors bg-background">
                <ArrowDownTrayIcon className="w-3.5 h-3.5"/> Download PDF
              </button>
            </>
          )}
        </div>
      </div>

      {/* Manage content area — min-h-0 so flex child can shrink and scroll inside shell */}
      {!manageLoading && (
        <div className="flex-none flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 text-sm">
          <span role="status">{previewRecords.length === 0 ? 'No matching records' : `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, previewRecords.length)} of ${previewRecords.length}`}</span>
          {pageCount > 1 && <div className="flex items-center gap-2">
            <button className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40" disabled={currentPage === 1} onClick={() => setManagePage(currentPage - 1)}>Previous</button>
            <span className="text-xs text-muted-foreground">{currentPage}/{pageCount}</span>
            <button className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40" disabled={currentPage === pageCount} onClick={() => setManagePage(currentPage + 1)}>Next</button>
          </div>}
          {manageView === 'roster' && <p className="w-full text-xs text-muted-foreground">Students with published reports. Printing includes the full selected class, not just this page.</p>}
        </div>
      )}
      <div className="md:flex-1 md:min-h-0 md:overflow-y-auto md:overscroll-y-contain p-3 md:p-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
        {manageError&&<div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 rounded-xl text-sm font-bold">{manageError}</div>}
        {(cardsError || manageDesignError) && (
          <div role="alert" className="mb-4 p-4 bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-400 rounded-xl text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="font-semibold">{cardsError || manageDesignError}</p>
            <button onClick={()=>{void loadDbCards(cardType);void loadManageConfig(cardType);void loadRecords(cardType);}} className="min-h-11 shrink-0 rounded-xl border border-amber-600/30 bg-background px-4 font-bold text-xs uppercase tracking-wide">Retry cards</button>
          </div>
        )}
        {manageLoading?(
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({length:8}).map((_,i)=><div key={i} className="h-52 bg-card border border-border rounded-xl animate-pulse"/>)}
          </div>
        ):filtered.length===0?(
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-center border border-dashed border-border rounded-xl bg-card/50 px-4">
            <CreditCardIcon className="w-8 h-8 text-muted-foreground/40"/>
            <div>
              <p className="text-sm font-semibold text-muted-foreground">No card holders found</p>
              <p className="text-xs text-muted-foreground/60 mt-1">{manageQuery?`No results for "${manageQuery}"`:`No ${cardType}s in your scope${manageFiltersActive ? ' with these filters' : ''}`}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {manageQuery&&<button onClick={()=>setManageQuery('')} className="text-xs font-black uppercase tracking-wide text-primary hover:underline">Clear search</button>}
              {manageFiltersActive&&<button onClick={resetManageFilters} className="text-xs font-black uppercase tracking-wide text-primary hover:underline">Reset filters</button>}
              {manageView === 'roster' && reportFilter === 'published' && (
                <button onClick={() => { setReportFilter('all'); setManageView('list'); }} className="text-xs font-black uppercase tracking-wide text-primary hover:underline">Show all students</button>
              )}
            </div>
          </div>
        ):manageView !== 'roster' && groupMode==='hierarchy'?(
          <div className="space-y-6">
            {groupedByHierarchy.filter(g => g.sections.some(s => s.items.some(r => visibleIds.has(r.id)))).map(({ className, sections }) => {
              const allClassItems = sections.flatMap((sec) => sec.items);
              const classIds = allClassItems.map((r) => r.id);
              const allClassSelected = classIds.length > 0 && classIds.every((id) => selectedIds.has(id));
              const classMissing = allClassItems.filter((r) => !dbCardsMap.has(r.id));
              const isCollapsed = collapsedClasses.has(className);
              return (
              <section key={className} className="rounded-2xl border border-border bg-card/60 overflow-hidden shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 px-4 py-3 bg-muted/30 border-b border-border/70">
                  <button
                    type="button"
                    onClick={() => toggleClassCollapse(className)}
                    className="flex items-center gap-2.5 text-left min-w-0 group"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground group-hover:text-foreground">
                      {isCollapsed ? <ChevronDownIcon className="w-3.5 h-3.5" /> : <ChevronUpIcon className="w-3.5 h-3.5" />}
                    </span>
                    <h2 className="text-sm font-black tracking-tight text-foreground truncate">{className}</h2>
                    <span className="rounded-full bg-background border border-border px-2 py-0.5 text-[11px] font-bold text-muted-foreground shrink-0">
                      {allClassItems.length} {cardType}{allClassItems.length !== 1 ? 's' : ''}
                    </span>
                    {classMissing.length > 0 && (
                      <span className="rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 shrink-0">
                        {classMissing.length} unissued
                      </span>
                    )}
                  </button>
                  <div className="sm:ml-auto flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedIds((prev) => {
                        const n = new Set(prev);
                        if (allClassSelected) classIds.forEach((id) => n.delete(id));
                        else classIds.forEach((id) => n.add(id));
                        return n;
                      })}
                      className={`px-2.5 py-1.5 text-[11px] font-semibold border rounded-lg transition-colors ${allClassSelected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                    >
                      {allClassSelected ? 'Deselect class' : 'Select class'}
                    </button>
                    {classMissing.length > 0 && (
                      <button
                        type="button"
                        disabled={bulkIssuing}
                        onClick={() => bulkIssueList(classMissing)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold border border-primary/35 bg-primary/5 text-primary hover:bg-primary/15 rounded-lg disabled:opacity-50 transition-colors"
                      >
                        Issue ({classMissing.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void printManageCards(
                        allClassItems,
                        `Access Cards — ${className}`,
                        { groupBy: 'section' },
                      )}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-border text-foreground hover:bg-muted rounded-lg transition-colors bg-background"
                    >
                      <PrinterIcon className="w-3.5 h-3.5"/> Print Cards
                    </button>
                    {cardType === 'student' && (
                      <button
                        type="button"
                        onClick={() => void printManageRosterPdf(
                          allClassItems,
                          `RC roster — ${className}`,
                          { splitByClass: false, groupMode: 'section' },
                        )}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 rounded-lg transition-colors bg-background"
                      >
                        <PrinterIcon className="w-3.5 h-3.5"/> Roster PDF
                      </button>
                    )}
                  </div>
                </div>
                {!isCollapsed && (
                <div className="p-3 sm:p-4 space-y-4">
                {sections.filter(s => s.items.some(r => visibleIds.has(r.id))).map(({ sectionName, items: sectionItems }) => (
                  <div key={`${className}-${sectionName}`} className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{sectionName}</h3>
                        <span className="text-[11px] text-muted-foreground font-semibold">({sectionItems.length})</span>
                      </div>
                      <div className="sm:ml-auto flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void printManageCards(sectionItems, `Access Cards — ${sectionName}`, { groupBy: 'none' })}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-border text-muted-foreground hover:text-foreground rounded-lg transition-colors bg-background hover:bg-muted"
                        >
                          <PrinterIcon className="w-3 h-3"/> Print Section
                        </button>
                        {cardType === 'student' && (
                          <button
                            type="button"
                            onClick={() => void printManageRosterPdf(sectionItems, `RC roster — ${sectionName}`, { splitByClass: false })}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 rounded-lg transition-colors bg-background"
                          >
                            <PrinterIcon className="w-3 h-3"/> Roster
                          </button>
                        )}
                      </div>
                    </div>
                    {manageView === 'grid' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {sectionItems.filter(r => visibleIds.has(r.id)).map((r) => (
                          <ManageCardPreview key={r.id} r={r} config={manageConfig} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={(r) => printManageCards([r], `${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-border overflow-hidden divide-y divide-border/60 bg-card">
                        {sectionItems.filter(r => visibleIds.has(r.id)).map((r) => (
                          <ManageCardRow key={r.id} r={r} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={(r) => printManageCards([r], `${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                </div>
                )}
              </section>
              );
            })}
          </div>
        ):manageView !== 'roster' && groupMode!=='none'?(
          <div className="space-y-8">
            {(grouped ?? []).filter(([, list]) => list.some(r => visibleIds.has(r.id))).map(([groupLabel,list])=>(
              <section key={groupLabel} className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 border-b border-border/60 pb-2">
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-1 bg-primary rounded"/>
                    <h2 className="text-sm font-black uppercase tracking-widest text-foreground">
                      {groupMode === 'grade' ? `Class: ${groupLabel}` : groupLabel}
                    </h2>
                    <span className="text-[10px] text-muted-foreground font-semibold">({list.length} {cardType}{list.length!==1?'s':''})</span>
                  </div>
                  <div className="sm:ml-auto flex gap-2">
                    {list.some(r=>!dbCardsMap.has(r.id))&&(
                      <button disabled={bulkIssuing} onClick={()=>bulkIssueList(list)}
                        className="px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-primary/30 text-primary hover:bg-primary/5 rounded-lg disabled:opacity-50 transition-colors bg-background">
                        Issue Missing ({list.filter(r=>!dbCardsMap.has(r.id)).length})
                      </button>
                    )}
                    <button onClick={()=>printManageCards(list,`Access Cards — ${groupLabel}`, { groupBy: 'none' })}
                      className="flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-border text-muted-foreground hover:text-foreground rounded-lg transition-colors bg-background hover:bg-muted">
                      <PrinterIcon className="w-3 h-3"/> Print {groupMode === 'grade' ? 'Class' : 'Section'}
                    </button>
                    {cardType === 'student' && (
                      <button onClick={()=>void printManageRosterPdf(list, `RC roster — ${groupLabel}`, { splitByClass: false })}
                        className="flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors bg-background">
                        <PrinterIcon className="w-3 h-3"/> Roster PDF
                      </button>
                    )}
                  </div>
                </div>
                {manageView === 'grid' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {list.filter(r => visibleIds.has(r.id)).map(r=><ManageCardPreview key={r.id} r={r} config={manageConfig} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={r=>printManageCards([r],`${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>)}
                  </div>
                ):(
                  <div className="rounded-xl border border-border overflow-hidden divide-y divide-border/60 bg-card">
                    {list.filter(r => visibleIds.has(r.id)).map(r=><ManageCardRow key={r.id} r={r} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={r=>printManageCards([r],`${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>)}
                  </div>
                )}
              </section>
            ))}
          </div>
        ):manageView==='roster' && cardType === 'student'?(
          <div className="space-y-3">
            <div className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5 space-y-2">
              {rosterSchoolRequired ? (
                <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                  Pick a school in the filter bar above, then tick the class(es) you want to print.
                </p>
              ) : rosterQuickGrades.length === 0 ? (
                <p className="text-[10px] text-muted-foreground">No classes found for this school selection.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wide text-foreground shrink-0">Pick class</span>
                    <span className="text-[10px] text-muted-foreground shrink-0">· {rosterScopeLabel}</span>
                    <span className="hidden sm:inline text-[10px] text-muted-foreground">·</span>
                    <button type="button" onClick={selectAllRosterGrades}
                      className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wide border border-border text-muted-foreground hover:text-foreground rounded-md bg-background hover:bg-muted">
                      All with results
                    </button>
                    <button type="button" onClick={clearRosterGrades} disabled={selectedRosterGrades.size === 0}
                      className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wide border border-border text-muted-foreground hover:text-foreground rounded-md bg-background hover:bg-muted disabled:opacity-40">
                      Clear
                    </button>
                    {selectedRosterGrades.size > 0 && (
                      <span className="text-[10px] text-muted-foreground sm:ml-auto">
                        <span className="font-semibold text-foreground">{selectedRosterGrades.size}</span> class{selectedRosterGrades.size === 1 ? '' : 'es'} ·{' '}
                        <span className="font-semibold text-foreground">{selectedRosterStudentCount}</span> students
                      </span>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                      <button type="button" disabled={selectedRosterGrades.size === 0 || rosterSchoolRequired}
                        onClick={() => void printSelectedRosterGrades()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide bg-emerald-700 text-white hover:bg-emerald-800 rounded-md disabled:opacity-40">
                        <PrinterIcon className="w-3 h-3"/> Print{selectedRosterGrades.size > 0 ? ` (${selectedRosterGrades.size})` : ''}
                      </button>
                      <button type="button" disabled={selectedRosterGrades.size === 0 || rosterSchoolRequired}
                        onClick={() => void saveSelectedRosterGrades()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-border text-muted-foreground hover:text-foreground rounded-md bg-background hover:bg-muted disabled:opacity-40">
                        <ArrowDownTrayIcon className="w-3 h-3"/> Save
                      </button>
                      <button onClick={()=>void printManageRosterPdf(filtered, `${cardType} RC roster`, { splitByClass: true })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 rounded-md bg-background">
                        <PrinterIcon className="w-3 h-3"/> Print all
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-y-auto sm:max-h-36 pb-1 sm:p-0.5 scrollbar-thin">
                    {rosterQuickGrades.map(({ grade, withReport }) => {
                      const checked = selectedRosterGrades.has(grade);
                      const disabled = withReport === 0 || rosterSchoolRequired;
                      return (
                        <label
                          key={grade}
                          title={withReport > 0 ? `${withReport} with published results` : 'No published results'}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 cursor-pointer transition-colors whitespace-nowrap ${
                            disabled
                              ? 'border-border/60 bg-muted/30 opacity-50 cursor-not-allowed'
                              : checked
                                ? 'border-emerald-500/50 bg-emerald-500/10'
                                : 'border-border/60 bg-background hover:border-emerald-500/35 hover:bg-emerald-500/5'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleRosterGrade(grade)}
                            className="h-3.5 w-3.5 rounded border-border text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500/30 shrink-0"
                          />
                          <span className="text-[10px] font-black uppercase tracking-wide text-foreground">{grade}</span>
                          <span className="text-[10px] text-muted-foreground">({withReport})</span>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <details className="rounded-lg border border-border/60 overflow-hidden text-[10px] text-muted-foreground">
              <summary className="cursor-pointer font-black uppercase tracking-wide text-foreground text-[9px] select-none px-3 py-2 bg-muted/30 border-b border-border/50">
                Distribution guide · {filteredRosterRows.length} students · {rosterClassGroups.length} classes
              </summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-border/60">
                <div className="border-r border-border/60 bg-indigo-50/40 dark:bg-indigo-950/20">
                  <p className="text-[9px] font-black uppercase tracking-widest text-indigo-900 dark:text-indigo-200 px-3 py-1.5 border-b border-border/50 bg-indigo-100/80 dark:bg-indigo-900/30">{ROSTER_EDUCATOR_HEADING}</p>
                  <div className="px-3 py-2">
                    <p className="italic mb-1">{ROSTER_EDUCATOR_NOTE}</p>
                    <ol className="list-decimal list-inside space-y-0.5">
                      {ROSTER_EDUCATOR_STEPS.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                  </div>
                </div>
                <div className="bg-emerald-50/30 dark:bg-emerald-950/15">
                  <p className="text-[9px] font-black uppercase tracking-widest text-emerald-900 dark:text-emerald-200 px-3 py-1.5 border-b border-border/50 bg-emerald-100/80 dark:bg-emerald-900/30">{ROSTER_PARENT_HEADING}</p>
                  <div className="px-3 py-2">
                    <ol className="list-decimal list-inside space-y-0.5">
                      {ROSTER_PARENT_STEPS.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                  </div>
                </div>
              </div>
            </details>

            {rosterPreviewGroups.length === 0 ? (
              <ManageRosterTable rows={[]} />
            ) : visibleRosterGroups.map((group) => {
              const classChecked = selectedRosterGrades.has(group.className);
              const classDisabled = group.rows.length === 0 || rosterSchoolRequired;
              return (
              <section key={group.className} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 border-b border-border/40 pb-1.5">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <label
                      title={`Select ${group.className} for batch print`}
                      className={`inline-flex items-center shrink-0 ${classDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={classChecked}
                        disabled={classDisabled}
                        onChange={() => toggleRosterGrade(group.className)}
                        className="h-3.5 w-3.5 rounded border-border text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500/30"
                      />
                    </label>
                    <div className="h-3.5 w-0.5 bg-emerald-500 shrink-0"/>
                    <h2 className="text-[11px] font-black uppercase tracking-wide text-foreground">{group.className}</h2>
                    <span className="text-[10px] text-muted-foreground">· {group.rows.length} students</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-0">
                    <button
                      type="button"
                      onClick={() => void shareRosterClass(group.className, group.rows)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide bg-emerald-700 text-white hover:bg-emerald-800 rounded-md transition-colors"
                    >
                      Send List
                    </button>
                    <button
                      onClick={() => {
                        const classRecords = filtered.filter((r) => r.gradeLevel === group.className || (!r.gradeLevel && group.className === '— No Class —'));
                        void printManageRosterPdf(classRecords, `RC roster — ${group.className}`, { splitByClass: false });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-md bg-background"
                    >
                      <PrinterIcon className="w-3 h-3"/> Print
                    </button>
                    <button
                      onClick={() => {
                        const classRecords = filtered.filter((r) => r.gradeLevel === group.className || (!r.gradeLevel && group.className === '— No Class —'));
                        void saveManageRosterPdf(classRecords, `rc-roster-${group.className}`, { splitByClass: false });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-black uppercase tracking-wide border border-border text-muted-foreground hover:text-foreground rounded-md bg-background hover:bg-muted"
                    >
                      <ArrowDownTrayIcon className="w-3 h-3"/> Save
                    </button>
                  </div>
                </div>
                <ManageRosterTable
                  rows={group.rows}
                  className={group.className}
                  hideClassColumn
                  compact
                />
              </section>
            );})}

            <p className="text-[10px] italic text-muted-foreground px-1">{ROSTER_LEGACY_NOTE}</p>
          </div>
        ):manageView==='grid'?(
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibleRecords.map(r=><ManageCardPreview key={r.id} r={r} config={manageConfig} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={r=>printManageCards([r],`${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>)}
          </div>
        ):(
          <div className="rounded-xl border border-border overflow-hidden divide-y divide-border/60 bg-card">
            {visibleRecords.map(r=><ManageCardRow key={r.id} r={r} dbCardsMap={dbCardsMap} selectedIds={selectedIds} toggleSelected={toggleSelected} issueCard={issueCard} updateCardStatus={updateCardStatus} reissueCard={reissueCard} isIssuingIds={isIssuingIds} isRevokingIds={isRevokingIds} printSingle={r=>printManageCards([r],`${r.name} — Access Card`)} canDelete={canDeleteAccounts} permanentlyDeleteHolder={permanentlyDeleteHolder} isDeletingIds={isDeletingIds}/>)}
          </div>
        )}
      </div>
    </div>
    );
  };

  // ── Main shell ────────────────────────────────────────────────────────────
  // Fill DashboardShell fullscreen main (header→bottom-nav), not 100dvh — that clips scroll.
  return (
    <div className="flex min-h-full md:h-full md:max-h-full md:min-h-0 flex-1 flex-col md:overflow-hidden bg-background text-foreground">
      {/* Top bar */}
      <div className="flex-shrink-0 min-h-[52px] border-b border-border/80 flex flex-col sm:flex-row sm:items-center gap-2.5 px-3 py-2.5 sm:px-5 sm:py-2 bg-card/90 backdrop-blur-2xl shadow-sm">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
              <CreditCardIcon className="w-4 h-4 text-primary flex-shrink-0"/>
            </div>
            <span className="text-[11px] font-black uppercase tracking-widest text-foreground hidden xs:block">Card Studio</span>
          </div>

          {/* Tab switcher */}
          <div className="flex gap-1 bg-muted/80 border border-border/60 p-1 rounded-xl shadow-inner">
            {([{id:'design' as TabId,label:'Design'},{id:'manage' as TabId,label:'Manage'}]).map(t=>(
              <button key={t.id} onClick={()=>switchTab(t.id)}
                className={`px-3.5 sm:px-4 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${activeTab===t.id?'bg-primary text-primary-foreground shadow-md':'text-muted-foreground hover:text-foreground'}`}>
                {t.label}
              </button>
            ))}
          </div>

          {/* Card type selector */}
          <div className="flex gap-1 bg-muted/80 border border-border/60 p-1 rounded-xl shadow-inner">
            {CARD_TYPES.map(t=>(
              <button key={t} onClick={()=>applyCardType(t)} disabled={savingDesign || bulkIssuing || isIssuingIds.size > 0 || isRevokingIds.size > 0}
                className={`px-2.5 sm:px-3 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${cardType===t?'bg-background text-foreground shadow-sm font-black':'text-muted-foreground hover:text-foreground'}`}>
                {t}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-2">
            {activeTab==='design'&&canDesign&&(<>
              <button onClick={handleReset} disabled={savingDesign || configLoading || !!configError} className="min-h-11 px-3 text-xs font-semibold text-muted-foreground hover:text-foreground border border-border hover:bg-muted bg-background transition-all rounded-md disabled:opacity-50">Restore defaults</button>
              {isAdmin ? <button onClick={handleSave} disabled={savingDesign || configLoading || !!configError} className="min-h-11 flex items-center gap-1.5 px-3 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-all rounded-md shadow-sm disabled:opacity-50">
                {saved?<CheckCircleIcon className="w-3.5 h-3.5"/>:<ArrowDownTrayIcon className="w-3.5 h-3.5"/>}
                {savingDesign?'Saving…':saved?'Saved!':'Save Design'}
              </button> : <span className="text-xs text-muted-foreground">Preview edits only · Admin saves the shared design</span>}
            </>)}
          </div>
        </div>
      </div>

      {/* Tab content */}
      <div className="flex flex-col md:flex-row flex-1 md:min-h-0 md:overflow-hidden">
        {activeTab==='design' && configLoading ? <p role="status" className="p-6 text-sm">Loading saved design…</p>
          : activeTab==='design' && configError ? <div role="alert" className="p-6 space-y-3"><p>{configError}</p><button onClick={()=>setConfigRetry(n=>n+1)} className="min-h-11 rounded-xl border border-border px-4">Retry design</button></div>
          : activeTab==='manage' && (cardsLoading || manageDesignLoading) && records.length === 0 ? <p role="status" className="p-6 text-sm">Loading cards and saved design…</p>
          : activeTab==='manage' && (cardsError || manageDesignError) && records.length === 0 ? <div role="alert" className="p-6 space-y-3"><p>{cardsError || manageDesignError}</p><button onClick={()=>{void loadDbCards(cardType);void loadManageConfig(cardType);void loadRecords(cardType);}} className="min-h-11 rounded-xl border border-border px-4">Retry cards</button></div>
          : activeTab==='design'?renderDesignTab():renderManageTab()}
      </div>
    </div>
  );
}
