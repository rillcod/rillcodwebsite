'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useSearchParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  PaintBrushIcon, CreditCardIcon, PrinterIcon, ArrowDownTrayIcon,
  CheckCircleIcon, ArrowUpIcon, ArrowDownIcon, MagnifyingGlassIcon,
  ChevronDownIcon, ChevronUpIcon, ArrowPathIcon, UserGroupIcon,
  UserPlusIcon, TrashIcon, ClipboardIcon, DocumentTextIcon, FunnelIcon, XMarkIcon,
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
import { reportBucket, matchesReportFilter, type ReportFilter } from '@/lib/cards/report-status';
import { matchesCardSearch, parseCardSearch, type CardStatusFilter } from '@/lib/cards/smart-search';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { getSessionBoundary } from '@/lib/academic/session-scope';
import { resultWord, type ListStudent } from '@/lib/classes/class-list';
import { fetchTermStudents, reportFlags, type TermStudent } from '@/lib/reports/term-students';
import { ResultTermPicker, type ResultTerm } from '@/components/reports/ResultTermPicker';
import {
  ActionSheet, CARD_STATUS_TEXT, ChipRow, FilterSheet, GroupHeader, HolderRow, MainActionButton, MoreButton, TickBox, resultText,
  type CardRecord, type DbCard, type FilterField, type MainAction, type StudioChip, type StudioMenu, type StudioSuggestion,
} from '@/components/cards/studio/StudioParts';
import { permanentWipePortalUserClient, bulkPermanentWipeStudentsClient, wipeFailureMessage } from '@/lib/students/permanent-wipe-client';

// ─── Shared Types ────────────────────────────────────────────────────────────

type TabId = 'design' | 'manage';
type CardType = 'student' | 'parent' | 'teacher';
type StatusFilter = CardStatusFilter;
type GroupMode = 'none' | 'grade' | 'section' | 'hierarchy';
type ManageSortMode = 'hierarchy' | 'name_asc' | 'name_desc' | 'status_unissued' | 'status_active' | 'report_ready' | 'rc_code';

/** Where a person belongs in the list: their class in the chosen term, else today's. */
const placeOf = (r: CardRecord) => r.then ?? { grade: r.gradeLevel, section: r.sectionClass, school: r.school, movedTo: null };

const manageHierarchyPick = (r: CardRecord): HierarchyItemFields => {
  const place = placeOf(r);
  return { school: place.school, grade: place.grade, section: place.section, name: r.name };
};

const asListStudent = (r: CardRecord): ListStudent => ({
  id: r.id, full_name: r.name, email: r.email === 'N/A' ? null : r.email, grade: placeOf(r).grade,
  class_name: placeOf(r).section, school_name: placeOf(r).school,
  ...(r.roleLabel === 'Student' ? { result: resultWord(r.has_published_report, r.has_draft_report) } : { kind: r.roleLabel, rc: null, family: r.roleLabel === 'Parent' ? r.badge : null }),
});

/** Class lists follow the term being looked at; printed cards never do. */
const rosterInput = (list: CardRecord[]) => mapRecordsToRosterInput(list.map((r) => ({
  id: r.id, name: r.name, roleLabel: r.roleLabel, classId: r.then ? null : r.classId,
  gradeLevel: placeOf(r).grade, sectionClass: placeOf(r).section,
})));
const rosterRowsFor = (list: CardRecord[]) => buildStudentRosterRows(
  rosterInput(list), typeof window === 'undefined' ? '' : window.location.origin,
);

function sectionFilterLabel(value: string): string {
  return value === '__NONE__' ? 'No class assigned' : value;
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
      <button type="button" onClick={onToggle} aria-expanded={open} className="min-h-11 w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-muted/50 transition-colors">
        {icon && <span className="text-muted-foreground/60">{icon}</span>}
        <span className="flex-1 text-sm font-semibold text-foreground md:text-xs">{title}</span>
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

function ManageCardPreview({ r, config, dbCard, status, selected, onToggle, main, onMore }: {
  r: CardRecord; config: any; dbCard?: DbCard; status: string; selected: boolean;
  onToggle: () => void; main: MainAction; onMore: () => void;
}) {
  const card = CARD_STATUS_TEXT[status] ?? CARD_STATUS_TEXT.unissued;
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
    <div className={`flex flex-col rounded-xl overflow-hidden border transition-all bg-card ${selected?'border-primary ring-1 ring-primary/40':'border-border hover:border-muted-foreground/30'}`}>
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
      <div className="flex items-center gap-1 border-t border-border bg-card p-1">
        <TickBox checked={selected} label={`Select ${r.name}`} onChange={onToggle} />
        <span className="min-w-0 flex-1 text-xs">
          <span className={`block font-medium ${card.tone}`}>{card.label}</span>
          {r.roleLabel === 'Student' && <span className="block text-muted-foreground">{resultText(r).label}</span>}
        </span>
        <MainActionButton action={main} name={r.name} />
        <MoreButton label={`More for ${r.name}`} onClick={onMore} />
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
    setDesignOverride(null); setMenuFor(null); if (t !== 'student') setManageView((v) => (v === 'roster' ? 'list' : v));
    setSelectedIds(new Set()); setSelectedRosterGrades(new Set()); setSelectedGrade('all'); setSelectedClass('all'); setReportFilter('all'); setManagePage(1);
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
  /** The saved design as loaded, to tell whether this one has been edited. */
  const [savedDesign, setSavedDesign] = useState('');
  /** Set when printing should use the design being edited instead of the saved one. */
  const [designOverride, setDesignOverride] = useState<CardConfig | null>(null);

  // On phones the design tab shows one of these at a time.
  const [designSubTab, setDesignSubTab] = useState<'settings' | 'preview'>('preview');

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
        const loaded = buildCardConfig(data?.config, cardType);
        setCfg(loaded);
        setSavedDesign(JSON.stringify(loaded));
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
      setSavedDesign(JSON.stringify(cfg)); setDesignOverride(null);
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

  /** One student list for the whole studio: pick people there, with this design. */
  const printWithThisDesign = () => {
    setDesignOverride(JSON.stringify(cfg) === savedDesign ? null : cfg);
    switchTab('manage');
  };

  // ══════════════════════════════════════════════════════════════════════════
  // MANAGE TAB STATE
  // ══════════════════════════════════════════════════════════════════════════
  const [savedConfig, setManageConfig] = useState<CardConfig>(() => buildCardConfig(null, 'student'));
  const manageConfig = designOverride ?? savedConfig;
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
  const [manageQuery, setManageQuery] = useState(() => searchParams.get('q') ?? '');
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
  const [manageToolsOpen, setManageToolsOpen] = useState(false);
  const [reportFilter, setReportFilter] = useState<ReportFilter>('all');
  // Learners from last term whom nobody has said are back yet.
  const [returnFilter, setReturnFilter] = useState<'all' | 'back' | 'waiting'>('all');
  const [groupMode, setGroupMode] = useState<GroupMode>('hierarchy');
  const [manageSort, setManageSort] = useState<ManageSortMode>('hierarchy');
  const [collapsedClasses, setCollapsedClasses] = useState<Set<string>>(new Set());
  const [showHiddenAccounts, setShowHiddenAccounts] = useState(false);
  const [menuFor, setMenuFor] = useState<
    | { kind: 'scope' }
    | { kind: 'person'; id: string }
    | { kind: 'group'; title: string; ids: Set<string>; bySection: boolean }
    | null
  >(null);
  /** Everyone with a result in this term, listed under the class they were in then. */
  const [resultTerm, setResultTerm] = useState<ResultTerm | null>(null);
  const [termStudents, setTermStudents] = useState<TermStudent[]>([]);
  const [termBusy, setTermBusy] = useState(false);
  const [termError, setTermError] = useState<string | null>(null);
  const [termTick, setTermTick] = useState(0);
  const viewRestored = useRef(false);
  const filteredType = useRef(cardType);
  const [namesToPrint, setNamesToPrint] = useState<ListStudent[] | null>(null);
  const termOn = cardType === 'student' ? resultTerm : null;
  const listTop = useRef<HTMLDivElement>(null);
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
      return map;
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
          awaitingReturn: r.session_status === 'carryover_unconfirmed',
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
    setSelectedIds(new Set());
    // Only a different kind of card starts afresh; coming back to this tab keeps the view.
    if (filteredType.current !== cardType) { filteredType.current = cardType; setStatusFilter('all'); setReportFilter('all'); setReturnFilter('all'); }
  },[cardType,canAccess,activeTab,showHiddenAccounts,loadManageConfig,loadRecords,loadDbCards]); // eslint-disable-line

  // Changing a filter clears the ticks, except the learner a link asked for.
  const linkedLearner = useRef<string | null>(null);
  useEffect(()=>{ setSelectedIds(new Set(linkedLearner.current ? [linkedLearner.current] : [])); linkedLearner.current = null; },[manageQuery,selectedClass,selectedGrade,selectedSchool,statusFilter,reportFilter,returnFilter,resultTerm]);

  useEffect(() => {
    setTermStudents([]);
    setTermError(null);
    if (!termOn || activeTab !== 'manage' || !canAccess) { setTermBusy(false); return; }
    const controller = new AbortController();
    setTermBusy(true);
    // Those in class that term without a report are listed too, marked "No result".
    fetchTermStudents(termOn, { includeRoster: true, signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted) setTermStudents(rows); })
      .catch((cause) => { if (!controller.signal.aborted) setTermError(cause?.message || 'Results for this term could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setTermBusy(false); });
    return () => controller.abort();
  }, [termOn, activeTab, canAccess, termTick]);

  const chooseResultTerm = (next: ResultTerm | null) => {
    setResultTerm(next);
    // Class names differ from term to term, so an old choice would hide everyone.
    setSelectedGrade('all'); setSelectedClass('all'); setSelectedSchool('all'); setSelectedRosterGrades(new Set());
  };

  // Term, school, class and filters are kept, so leaving or refreshing returns to the same list.
  useEffect(() => {
    if (!profile?.id || viewRestored.current) return;
    viewRestored.current = true;
    if (searchParams.get('class_id') || searchParams.get('student_id') || searchParams.get('school') || searchParams.get('q')) return;
    try {
      const v = JSON.parse(localStorage.getItem(`card-studio:view:${profile.id}`) || 'null');
      if (!v || v.cardType !== cardType) return;
      if (v.term?.term && v.term?.period) setResultTerm({ term: String(v.term.term), period: String(v.term.period) });
      if (typeof v.school === 'string') setSelectedSchool(v.school);
      if (typeof v.grade === 'string') setSelectedGrade(v.grade);
      if (typeof v.klass === 'string') setSelectedClass(v.klass);
      if (typeof v.query === 'string') setManageQuery(v.query);
      if (['all', 'has_report', 'published', 'draft', 'no_report'].includes(v.report)) setReportFilter(v.report);
    } catch { /* nothing usable was kept */ }
  }, [profile?.id, searchParams, cardType]);
  useEffect(() => {
    if (!profile?.id || !viewRestored.current) return;
    try {
      localStorage.setItem(`card-studio:view:${profile.id}`, JSON.stringify({
        cardType, term: resultTerm, school: selectedSchool, grade: selectedGrade, klass: selectedClass, query: manageQuery, report: reportFilter,
      }));
    } catch { /* storage is full or blocked */ }
  }, [profile?.id, cardType, resultTerm, selectedSchool, selectedGrade, selectedClass, manageQuery, reportFilter]);

  /** Everyone this screen can show, before search and filters. */
  const holders = useMemo((): CardRecord[] => {
    if (!termOn) return schoolLock ? records.filter((r) => (r.school || '') === schoolLock) : records;
    const known = new Map(records.map((r) => [r.id, r]));
    return termStudents.map((s) => {
      const flags = reportFlags(s.reports);
      const base: CardRecord = known.get(s.id) ?? {
        id: s.id, name: s.full_name || 'Unknown', email: s.email || 'N/A', roleLabel: 'Student',
        school: s.school_name || 'Rillcod Technologies', badge: '', gradeLevel: s.grade || '',
        sectionClass: s.section_class || '', classId: s.class_id, schoolId: s.school_id,
        profileUrl: '',
      };
      return {
        ...base,
        has_published_report: flags.published > 0,
        has_draft_report: flags.drafts > 0,
        then: {
          grade: s.placement.grade || '', section: s.placement.class_name || '',
          school: s.placement.school_name || base.school, movedTo: s.moved_to,
        },
      };
    });
  }, [records, schoolLock, termOn, termStudents]);

  // Auto-select class & student when deep-linked from a Class Workspace (?class_id=...&student_id=...)
  const urlClassId = searchParams.get('class_id');
  const urlStudentId = searchParams.get('student_id') || searchParams.get('student');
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
      // A class can hold more than one level: only a link to one learner narrows by level.
      if (matchByStudent && target.gradeLevel) setSelectedGrade(target.gradeLevel);
      if (target.sectionClass) {
        setSelectedClass(target.sectionClass);
      }
      // A class opens on the learners who are back, unless nobody has been confirmed yet.
      const inClass = records.filter((r) => r.classId === urlClassId);
      if (urlClassId && !matchByStudent && inClass.some((r) => r.awaitingReturn) && inClass.some((r) => !r.awaitingReturn)) setReturnFilter('back');
      if (urlStudentId && matchByStudent) {
        linkedLearner.current = urlStudentId;
        setSelectedIds(new Set([urlStudentId]));
      }
    } else if (urlClassId) {
      toast.message('Nobody is in this class yet, so everyone is shown.');
    }
  }, [urlClassId, urlStudentId, records, schoolLock]);

  // Some links name the school by its id.
  useEffect(() => {
    if (selectedSchool === 'all' || !records.length || records.some((r) => r.school === selectedSchool)) return;
    const named = records.find((r) => r.schoolId === selectedSchool)?.school;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- turns the id in a link into the name the filter uses
    if (named) setSelectedSchool(named);
  }, [records, selectedSchool]);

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
    setTermStudents(prev => prev.filter(s => !gone.has(s.id)));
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

  /** The server decides who is really without a card and makes only those. */
  const makeCards = async (list: CardRecord[]): Promise<{ issued: number; failed: number; why?: string }> => {
    const res = await fetch('/api/cards/issue-missing', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holder_type: cardType, holder_ids: list.map((r) => r.id), expires_at: issueExpiresAt() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'The cards could not be made. Please try again.');
    return { issued: Number(json.issued) || 0, failed: Number(json.failed) || 0, why: json.failures?.[0]?.error };
  };

  const bulkIssueList = async (list: CardRecord[]) => {
    if(!list.length || bulkIssuing || cardsLoading || cardsError) return;
    setBulkIssuing(true);
    try {
      const made = await makeCards(list);
      if (made.issued) toast.success(`${made.issued} card${made.issued === 1 ? '' : 's'} made`);
      if (made.failed) toast.error(`${made.failed} could not be made${made.why ? `: ${made.why}` : ''}`);
      if (!made.issued && !made.failed) toast.success('Everyone already has a card.');
      await loadDbCards(cardType, { silent: true });
    } catch(e:any){
      toast.error(e?.message||'Failed to issue cards');
    } finally {
      setBulkIssuing(false);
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
    const search = parseCardSearch(manageQuery);
    return holders.filter((r) => {
      const status = cardStatus(r);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (search.card && status !== search.card) return false;
      if (!matchesReportFilter(r, reportFilter)) return false;
      if (!termOn && returnFilter !== 'all' && !!r.awaitingReturn !== (returnFilter === 'waiting')) return false;
      if (search.report && !matchesReportFilter(r, search.report)) return false;
      const place = placeOf(r);
      return matchesCardSearch({
        name: r.name,
        email: r.email === 'N/A' ? null : r.email,
        code: recordRcCode(r),
        schools: [r.school, place.school],
        // Findable by the class they were in and the class they are in now.
        classes: [place.grade, place.section, r.gradeLevel, r.sectionClass, r.badge],
      }, search);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holders, manageQuery, statusFilter, reportFilter, returnFilter, termOn, dbCardsMap, recordRcCode]);

  const manageHierarchyFilter = useMemo((): HierarchyFilterState => ({
    school: selectedSchool,
    grade: selectedGrade,
    section: selectedClass,
  }), [selectedSchool, selectedGrade, selectedClass]);

  // Choices come from everyone, not from the search, so typing never drops a chosen filter.
  // Each list ignores the narrower choices below it, so you can always switch.
  const schoolOptions = useMemo(() => listHierarchySchools(holders, manageHierarchyPick, {}), [holders]);
  const gradeOptions = useMemo(
    () => listHierarchyGrades(holders, manageHierarchyPick, { school: selectedSchool }),
    [holders, selectedSchool],
  );
  const sectionOptions = useMemo(
    () => listHierarchySections(holders, manageHierarchyPick, { school: selectedSchool, grade: selectedGrade }),
    [holders, selectedSchool, selectedGrade],
  );

  useEffect(() => {
    if (holders.length > 0 && selectedGrade !== 'all' && !gradeOptions.includes(selectedGrade)) setSelectedGrade('all');
  }, [holders.length, gradeOptions, selectedGrade]);
  useEffect(() => {
    if (holders.length > 0 && selectedClass !== 'all' && !sectionOptions.includes(selectedClass)) setSelectedClass('all');
  }, [holders.length, sectionOptions, selectedClass]);

  const manageFiltersActive = statusFilter !== 'all'
    || reportFilter !== 'all'
    || returnFilter !== 'all'
    || selectedSchool !== 'all'
    || selectedGrade !== 'all'
    || selectedClass !== 'all'
    || !!termOn
    || !!manageQuery.trim();

  const resetManageFilters = () => {
    setStatusFilter('all');
    setReportFilter('all');
    setReturnFilter('all');
    setSelectedSchool('all');
    setSelectedGrade('all');
    setSelectedClass('all');
    setResultTerm(null);
    setManageQuery('');
  };

  const counts = useMemo(() => {
    const byStatus: Record<string, number> = {};
    let published = 0; let draft = 0; let none = 0;
    holders.forEach((r) => {
      const s = cardStatus(r);
      byStatus[s] = (byStatus[s] ?? 0) + 1;
      if (r.has_published_report) published += 1;
      if (r.has_draft_report) draft += 1;
      if (!r.has_published_report && !r.has_draft_report) none += 1;
    });
    return { total: holders.length, card: byStatus, published, draft, none };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holders, dbCardsMap]);

  const CARD_CHOICES: Array<[Exclude<StatusFilter, 'all'>, string]> = [
    ['unissued', 'No card yet'], ['active', 'Card ready'], ['revoked', 'Card cancelled'], ['expired', 'Card expired'],
  ];
  const REPORT_CHOICES: Array<[Exclude<ReportFilter, 'all'>, string, number]> = [
    ['has_report', 'Has a result', counts.total - counts.none], ['published', 'Result published', counts.published], ['draft', 'Has a draft result', counts.draft], ['no_report', 'No result', counts.none],
  ];
  const isStudentList = cardType === 'student';
  const cardChoices = CARD_CHOICES.filter(([v]) => (counts.card[v] ?? 0) > 0 || statusFilter === v);
  const reportChoices = isStudentList ? REPORT_CHOICES.filter(([v, , n]) => n > 0 || reportFilter === v) : [];
  const countFor = (key: 'school' | 'grade' | 'section', value: string) =>
    countHierarchy(manageHierarchyPool, manageHierarchyPick,
      key === 'school' ? {} : key === 'grade' ? { school: selectedSchool } : { school: selectedSchool, grade: selectedGrade }, key, value);

  // Only questions that have more than one answer are worth asking.
  const filterFields: FilterField[] = !manageToolsOpen ? [] : [
    ...(schoolOptions.length > 1 ? [{
      key: 'school', label: 'School', value: selectedSchool, onChange: (v: string) => { setSelectedSchool(v); setSelectedRosterGrades(new Set()); },
      options: [{ value: 'all', label: 'All schools' }, ...schoolOptions.map((s) => ({ value: s, label: `${s} (${countFor('school', s)})` }))],
    }] : []),
    ...(isStudentList && gradeOptions.length > 1 ? [{
      key: 'grade', label: 'Class level', value: selectedGrade, onChange: (v: string) => { setSelectedGrade(v); setSelectedRosterGrades(new Set()); },
      options: [{ value: 'all', label: 'All levels' }, ...gradeOptions.map((g) => ({ value: g, label: `${g} (${countFor('grade', g)})` }))],
    }] : []),
    ...(isStudentList && sectionOptions.length > 1 ? [{
      key: 'section', label: 'Class', value: selectedClass, onChange: setSelectedClass,
      options: [{ value: 'all', label: 'All classes' }, ...sectionOptions.map((c) => ({ value: c, label: `${sectionFilterLabel(c)} (${countFor('section', c)})` }))],
    }] : []),
    ...(cardChoices.length > 1 ? [{
      key: 'card', label: 'Card', value: statusFilter, onChange: (v: string) => setStatusFilter(v as StatusFilter),
      options: [{ value: 'all', label: 'Any' }, ...cardChoices.map(([v, l]) => ({ value: v, label: `${l} (${counts.card[v] ?? 0})` }))],
    }] : []),
    ...(isStudentList && !termOn && (returnFilter !== 'all' || holders.some((r) => r.awaitingReturn)) ? [{
      key: 'return', label: 'This term', value: returnFilter, onChange: (v: string) => setReturnFilter(v as 'all' | 'back' | 'waiting'),
      options: [{ value: 'all', label: 'Everyone' }, { value: 'back', label: 'In class this term' }, { value: 'waiting', label: 'Not yet said to be back' }],
    }] : []),
    ...(reportChoices.length > 1 ? [{
      key: 'report', label: termOn ? `Result in ${termOn.term}` : 'Result this term', value: reportFilter, onChange: (v: string) => setReportFilter(v as ReportFilter),
      options: [{ value: 'all', label: 'Any' }, ...reportChoices.map(([v, l, n]) => ({ value: v, label: `${l} (${n})` }))],
    }] : []),
    {
      key: 'sort', label: 'Order', value: manageSort, onChange: (v: string) => setManageSort(v as ManageSortMode),
      options: [
        { value: 'hierarchy', label: 'School, class, then name' }, { value: 'name_asc', label: 'Name A to Z' }, { value: 'name_desc', label: 'Name Z to A' },
        { value: 'status_unissued', label: 'No card first' }, { value: 'status_active', label: 'Card ready first' },
        ...(isStudentList ? [{ value: 'report_ready', label: 'Published results first' }] : []),
        { value: 'rc_code', label: 'Card code' },
      ],
    },
    ...(isStudentList && manageView !== 'roster' ? [{
      key: 'group', label: 'Group by', value: groupMode, onChange: (v: string) => setGroupMode(v as GroupMode),
      options: [{ value: 'hierarchy', label: 'Level and class' }, { value: 'grade', label: 'Level only' }, { value: 'section', label: 'Class only' }, { value: 'none', label: 'One long list' }],
    }] : []),
  ];

  const filterChips: StudioChip[] = [
    ...(termOn ? [{ key: 'term', label: `Result in ${termOn.term} ${termOn.period}`, onClear: () => chooseResultTerm(null) }] : []),
    ...(selectedSchool !== 'all' ? [{ key: 'school', label: selectedSchool, onClear: () => setSelectedSchool('all') }] : []),
    ...(selectedGrade !== 'all' ? [{ key: 'grade', label: selectedGrade, onClear: () => setSelectedGrade('all') }] : []),
    ...(selectedClass !== 'all' ? [{ key: 'section', label: sectionFilterLabel(selectedClass), onClear: () => setSelectedClass('all') }] : []),
    ...(statusFilter !== 'all' ? [{ key: 'card', label: CARD_CHOICES.find(([v]) => v === statusFilter)?.[1] ?? statusFilter, onClear: () => setStatusFilter('all') }] : []),
    ...(returnFilter !== 'all' && !termOn ? [{ key: 'return', label: returnFilter === 'back' ? 'In class this term' : 'Not yet said to be back', onClear: () => setReturnFilter('all') }] : []),
    ...(reportFilter !== 'all' ? [{ key: 'report', label: REPORT_CHOICES.find(([v]) => v === reportFilter)?.[1] ?? reportFilter, onClear: () => setReportFilter('all') }] : []),
  ];

  const toggleClassCollapse = (className: string) => {
    setCollapsedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(className)) next.delete(className);
      else next.add(className);
      return next;
    });
  };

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

  /** One-tap filters for what usually needs doing, only when they would narrow the list. */
  const suggestions: StudioSuggestion[] = [
    { key: 'unissued', label: 'No card yet', count: statusFilter === 'all' ? filtered.filter((r) => cardStatus(r) === 'unissued').length : 0, onPick: () => setStatusFilter('unissued') },
    { key: 'draft', label: 'Draft results', count: isStudentList && reportFilter === 'all' ? filtered.filter((r) => r.has_draft_report).length : 0, onPick: () => setReportFilter('draft') },
    { key: 'no_report', label: 'No result', count: isStudentList && reportFilter === 'all' ? filtered.filter((r) => reportBucket(r) === 'none').length : 0, onPick: () => setReportFilter('no_report') },
  ].filter((s) => s.count > 0 && s.count < filtered.length);

  const exportManageCsv = useCallback((list: CardRecord[], label = `${cardType}-cards`) => {
    if (!list.length) { toast.error('No records to export'); return; }
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Name', 'Role', 'School', 'Class', 'Section', 'Email', 'Password', 'RC Number', 'Card Status', 'Report Status'];
    const rows = list.map((r) => [
      r.name,
      r.roleLabel,
      placeOf(r).school,
      placeOf(r).grade,
      placeOf(r).section,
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
      const cls = [placeOf(r).grade, placeOf(r).section].filter(Boolean).join(' · ');
      return `${i + 1}. ${r.name}${cls ? ` (${cls})` : ''} — ${recordRcCode(r)}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`Copied ${list.length} RC code${list.length === 1 ? '' : 's'} to clipboard`);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }, [recordRcCode]);

  const copyLogins = async (list: CardRecord[]) => {
    const host = window.location.host;
    const text = [`Log in: ${host}/login`, `Check a result: ${host}/result-check`, '', ...list.map((r, i) => [
      `${i + 1}. ${r.name}`, r.email !== 'N/A' ? `Email: ${r.email}` : '', r.tempPassword ? `Password: ${r.tempPassword}` : '', `Card code: ${recordRcCode(r)}`,
    ].filter(Boolean).join(' | '))].join('\n');
    try { await navigator.clipboard.writeText(text); toast.success(`Copied logins for ${list.length}`); }
    catch { toast.error('Could not copy. Please try again.'); }
  };

  // Bound mounted rows/QR canvases, not the dataset used for class printing or bulk actions.
  const [managePage, setManagePage] = useState(1);
  useEffect(() => { setManagePage(1); }, [filtered, manageView, groupMode, selectedRosterGrades]);
  const goToPage = (page: number) => { setManagePage(page); listTop.current?.scrollIntoView({ block: 'start' }); listTop.current?.scrollTo({ top: 0 }); };
  const rosterRecords = useMemo(() => filtered.filter(r => r.has_published_report
    && (selectedRosterGrades.size === 0 || selectedRosterGrades.has(placeOf(r).grade || '— No Class —'))),
  [filtered, selectedRosterGrades]);
  const previewRecords = manageView === 'roster' ? rosterRecords : filtered;
  const { pageSize, pageCount, currentPage, visibleRecords } = cardPreviewPage(previewRecords, managePage);
  const visibleIds = new Set(visibleRecords.map(r => r.id));

  /** Every grouping has the same shape, so the list is drawn one way. Empty means one flat list. */
  const cardGroups = useMemo(() => {
    if (cardType !== 'student' || groupMode === 'none') return [];
    if (groupMode === 'hierarchy') return buildHierarchyGroups(filtered, manageHierarchyPick);
    const map = new Map<string, CardRecord[]>();
    filtered.forEach((r) => {
      const place = placeOf(r);
      const key = groupMode === 'grade' ? place.grade || '— No Class —' : place.section || '— No Section —';
      map.set(key, [...(map.get(key) ?? []), r]);
    });
    return [...map.entries()]
      .sort(([a], [b]) => (groupMode === 'grade' ? compareClassNames(a, b) : compareSectionNames(a, b)))
      .map(([className, items]) => ({ className, sections: [{ sectionName: '', items }] }));
  }, [filtered, groupMode, cardType]);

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
    // A card with no record behind it would not scan, so it is made first.
    let cardsNow: Map<string, DbCard> = dbCardsMap;
    const without = list.filter((r) => !r.isHidden && !dbCardsMap.has(r.id));
    if (without.length) {
      const made = await makeCards(without);
      if (made.failed) toast.error(`${made.failed} could not be made${made.why ? `: ${made.why}` : ''}`);
      cardsNow = (await loadDbCards(cardType, { silent: true })) ?? dbCardsMap;
    }
    const printable = list.filter((r) => r.roleLabel === 'Student' || cardsNow.has(r.id));
    if (!printable.length) throw new Error('No card could be made for these people.');
    const holders: PrintCardHolder[] = sortCardHolders(printable.map(r=>{
      const dbCard=cardsNow.get(r.id);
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
    } catch (cause) {
      if (loadingToast) toast.dismiss(loadingToast);
      if (preview && !preview.closed) preview.close();
      toast.error(cause instanceof Error && cause.message ? cause.message : 'Could not prepare the cards. Please try again.');
    }
  };

  const rosterDate = () => new Date().toISOString().slice(0, 10);

  const filteredRosterRows = useMemo(
    () => rosterRowsFor(filtered.filter((r) => r.has_published_report)),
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
      if (schoolScope && !termOn && (r.school || '') !== schoolScope) return;
      const grade = placeOf(r).grade || '— No Class —';
      if (!map.has(grade)) map.set(grade, { withReport: 0, records: [] });
      const entry = map.get(grade)!;
      entry.records.push(r);
      if (r.has_published_report) entry.withReport += 1;
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => compareClassNames(a, b))
      .map(([grade, stats]) => ({ grade, ...stats }));
  }, [filtered, selectedSchool, schoolLock, termOn]);

  const rosterScopeLabel = schoolLock
    || (selectedSchool !== 'all' ? selectedSchool : 'All schools');

  const rosterSchoolRequired = schoolOptions.length > 1 && !schoolLock && selectedSchool === 'all';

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
      const g = placeOf(r).grade || '— No Class —';
      if (!selectedRosterGrades.has(g)) return false;
      if (schoolScope && !termOn && (r.school || '') !== schoolScope) return false;
      return true;
    });
  }, [filtered, selectedRosterGrades, selectedSchool, schoolLock, termOn]);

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

  const rosterPreviewGroups = useMemo(() => {
    if (selectedRosterGrades.size === 0) return rosterClassGroups;
    return rosterClassGroups.filter((g) => selectedRosterGrades.has(g.className));
  }, [rosterClassGroups, selectedRosterGrades]);

  const selectedRosterStudentCount = useMemo(
    () => rosterPreviewGroups.reduce((n, g) => n + g.rows.length, 0),
    [rosterPreviewGroups],
  );

  const visibleRosterGroups = manageView === 'roster'
    ? buildRosterClassGroups(rosterRowsFor(visibleRecords))
    : [];

  const refreshManage = () => {
    void loadManageConfig(cardType); void loadRecords(cardType); void loadDbCards(cardType);
    if (termOn) setTermTick((n) => n + 1);
  };

  const manageViewControl = (
    <div role="group" aria-label="How to show the list" className="flex rounded-xl border border-border bg-background p-1">
      {(['list', 'grid', ...(cardType === 'student' ? ['roster'] : [])] as Array<'list' | 'grid' | 'roster'>).map(view => (
        <button key={view} type="button" aria-pressed={manageView === view}
          onClick={() => { setManageView(view); if (view === 'roster') setSelectedIds(new Set()); }}
          className={`min-h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-medium ${manageView === view ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
          {view === 'grid' ? 'Previews' : view === 'roster' ? 'Class lists' : 'List'}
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
    title: termOn ? `${title} — ${termOn.term} ${termOn.period}` : title,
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
    const rows = rosterRowsFor(eligible);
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
    const rows = rosterRowsFor(eligible);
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
      <div className="sticky top-0 z-20 flex md:hidden border-b border-border bg-card shrink-0">
        {[
          { id: 'settings' as const, label: 'Settings', icon: PaintBrushIcon },
          { id: 'preview' as const, label: 'Preview', icon: CreditCardIcon },
        ].map(t => {
          const Icon = t.icon;
          const active = designSubTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setDesignSubTab(t.id)}
              aria-pressed={active}
              className={`flex min-h-12 flex-1 items-center justify-center gap-2 border-b-2 text-sm font-semibold transition-all ${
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
      <div className={`${designSubTab === 'settings' ? 'flex-1 min-h-0 w-full' : 'hidden'} md:flex md:flex-col md:w-[268px] md:flex-shrink-0 md:border-r md:border-border md:overflow-y-auto scrollbar-thin max-md:[&_button]:min-h-11 max-md:[&_select]:min-h-11 max-md:[&_select]:text-base max-md:[&_input[type=text]]:min-h-11 max-md:[&_input[type=text]]:text-base max-md:[&_input[type=number]]:min-h-11 max-md:[&_input[type=number]]:text-base max-md:[&_input[type=range]]:h-11 max-md:[&_input[type=color]]:h-11 max-md:[&_input[type=color]]:w-12 max-md:[&_textarea]:text-base`}>
        <SidebarSection title="Templates" icon={<PaintBrushIcon className="w-3.5 h-3.5"/>} open={openSections.has('templates')} onToggle={()=>toggleSection('templates')}>
          <div className="grid grid-cols-3 gap-1.5">
            {TEMPLATES.map(t=>(
              <button key={t.name} title={t.name} onClick={()=>update({accentColor:t.color,headerStyle:t.style})}
                className={`h-9 overflow-hidden border transition-all text-left bg-background ${cfg.accentColor===t.color&&cfg.headerStyle===t.style?'border-primary ring-1 ring-primary':'border-border hover:border-muted-foreground/30'}`}>
                {t.style==='band'&&<div style={{background:t.color}} className="w-full h-4"/>}
                {t.style==='border'&&<div className="flex h-4"><div style={{background:t.color}} className="w-1 flex-shrink-0"/><div className="flex-1 bg-muted/30"/></div>}
                {t.style==='minimal'&&<div className="flex flex-col h-4"><div style={{borderBottom:`2px solid ${t.color}`}} className="bg-muted/30 h-1/2"/><div className="flex-1"/></div>}
                <div className="text-xs md:text-[10px] font-bold text-muted-foreground px-1 truncate mt-0.5">{t.name}</div>
              </button>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Design" open={openSections.has('design')} onToggle={()=>toggleSection('design')}>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Header Style</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['band','border','minimal'] as const).map(s=>(
                <button key={s} onClick={()=>update({headerStyle:s})}
                  className={`py-2 border text-xs md:text-[10px] font-bold uppercase transition-all rounded-md ${cfg.headerStyle===s?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Accent Color</div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {PRESET_COLORS.map(c=>(
                <button key={c} title={c} onClick={()=>update({accentColor:c})} style={{background:c}}
                  aria-label={`Accent colour ${c}`}
                  className={`h-11 w-11 md:h-7 md:w-7 transition-all relative rounded-md md:min-h-0 ${cfg.accentColor===c?'ring-2 ring-primary ring-offset-2 ring-offset-background scale-110':'hover:scale-105 opacity-80 hover:opacity-100'}`}>
                  {cfg.accentColor===c&&<span className="absolute inset-0 flex items-center justify-center text-white text-xs md:text-[10px] font-bold drop-shadow">✓</span>}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="color" value={cfg.accentColor} onChange={e=>update({accentColor:e.target.value})} className="w-8 h-7 cursor-pointer border border-border bg-transparent p-0 rounded"/>
              <input type="text" value={cfg.accentColor} onChange={e=>/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)&&update({accentColor:e.target.value})}
                className="flex-1 px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            </div>
          </div>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Card Size</div>
            <div className="flex gap-1.5 mb-2">
              {([{label:'CR80 Portrait',w:'54mm',h:'85.6mm'},{label:'CR80 Landscape',w:'85.6mm',h:'54mm'},{label:'A7 Large',w:'70mm',h:'100mm'}]).map(s=>(
                <button key={s.label} onClick={()=>update({width:s.w,height:s.h})}
                  className={`flex-1 py-1.5 text-xs md:text-[10px] font-bold uppercase border transition-all truncate rounded-md ${cfg.width===s.w&&cfg.height===s.h?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            {/* Custom dimensions (mm) — overrides the presets above. */}
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 flex-1">
                <span className="text-xs md:text-[10px] font-bold uppercase text-muted-foreground/70">W</span>
                <input type="number" min={30} max={150} step={0.1} value={parseFloat(cfg.width)||''}
                  onChange={e=>{const v=parseFloat(e.target.value);if(!isNaN(v)&&v>0)update({width:`${Math.min(150,Math.max(30,v))}mm`});}}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
              </label>
              <span className="text-xs md:text-[10px] text-muted-foreground/50 font-bold">×</span>
              <label className="flex items-center gap-1.5 flex-1">
                <span className="text-xs md:text-[10px] font-bold uppercase text-muted-foreground/70">H</span>
                <input type="number" min={30} max={150} step={0.1} value={parseFloat(cfg.height)||''}
                  onChange={e=>{const v=parseFloat(e.target.value);if(!isNaN(v)&&v>0)update({height:`${Math.min(150,Math.max(30,v))}mm`});}}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
              </label>
              <span className="text-xs md:text-[10px] font-bold uppercase text-muted-foreground/50">mm</span>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 font-bold">QR Size</div>
              <span className="text-xs md:text-[10px] font-mono font-bold text-primary">{Math.round((cfg.qrScale??1)*100)}%</span>
            </div>
            <div className="flex gap-1.5 mb-2">
              {([{label:'Compact',v:0.85},{label:'Standard',v:1},{label:'Large',v:1.35}]).map(s=>{
                const active=Math.abs((cfg.qrScale??1)-s.v)<0.001;
                return (
                  <button key={s.label} onClick={()=>update({qrScale:s.v})}
                    className={`flex-1 py-1.5 text-xs md:text-[10px] font-bold uppercase border transition-all truncate rounded-md ${active?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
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
              <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 font-bold">Card Number</div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs md:text-[10px] font-mono font-bold text-primary">{Math.round((cfg.codeScale??1)*100)}%</span>
                <button onClick={()=>update({showCode:cfg.showCode===false})}
                  className={`px-2 py-0.5 text-xs md:text-[10px] font-bold uppercase border rounded-md transition-all ${cfg.showCode!==false?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground'}`}>
                  {cfg.showCode!==false?'Shown':'Hidden'}
                </button>
              </div>
            </div>
            <div className={`flex gap-1.5 mb-2 ${cfg.showCode===false?'opacity-40 pointer-events-none':''}`}>
              {([{label:'Compact',v:0.85},{label:'Standard',v:1},{label:'Large',v:1.6}]).map(s=>{
                const active=Math.abs((cfg.codeScale??1)-s.v)<0.001;
                return (
                  <button key={s.label} onClick={()=>update({codeScale:s.v})}
                    className={`flex-1 py-1.5 text-xs md:text-[10px] font-bold uppercase border transition-all truncate rounded-md ${active?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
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
              <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 font-bold">Check Instruction</div>
              <button onClick={()=>update({showCheckNote:cfg.showCheckNote===false})}
                className={`px-2 py-0.5 text-xs md:text-[10px] font-bold uppercase border rounded-md transition-all ${cfg.showCheckNote!==false?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground'}`}>
                {cfg.showCheckNote!==false?'On':'Off'}
              </button>
            </div>
            <textarea rows={2} value={cfg.checkNote??''} onChange={e=>update({checkNote:e.target.value})}
              placeholder="Scan the QR or enter this code at rillcod.com/result-check to confirm this card."
              className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] leading-snug focus:outline-none focus:border-primary rounded-md resize-none"/>
            <p className="mt-1 text-xs md:text-[10px] leading-snug text-muted-foreground">Printed on the back so anyone holding the card knows how to confirm it.</p>
          </div>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Header Badge</div>
            <select value={cfg.badgeMode??'label'} onChange={e=>update({badgeMode:e.target.value as CardConfig['badgeMode']})}
              className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] focus:outline-none focus:border-primary rounded-md">
              <option value="label">Access Card label</option>
              <option value="class">Class</option>
              <option value="custom">Custom text</option>
            </select>
            {(cfg.badgeMode??'label')==='custom' && (
              <input type="text" value={cfg.badgeText||''} onChange={e=>update({badgeText:e.target.value})} placeholder="Badge text"
                className="w-full mt-1.5 px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            )}
            {(cfg.badgeMode??'label')==='class' && (
              <p className="text-xs md:text-[10px] text-muted-foreground/60 mt-1">Shows each student&apos;s <span className="font-semibold">Class</span> (JSS 1, SS 2…) in the header badge. The Class body field is hidden automatically.</p>
            )}
            <p className="text-xs md:text-[10px] text-muted-foreground/60 mt-1">Colour it under Typography → Card Label; hide it with the Card Label toggle.</p>
          </div>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Corners</div>
            <div className="flex gap-1.5">
              {([{label:'Sharp',v:'sharp'},{label:'Rounded',v:'rounded'},{label:'Pill',v:'pill'}] as const).map(s=>(
                <button key={s.v} onClick={()=>update({cornerRadius:s.v})}
                  className={`flex-1 py-1.5 text-xs md:text-[10px] font-bold uppercase border transition-all rounded-md ${cfg.cornerRadius===s.v?'border-primary bg-primary/10 text-primary':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 font-bold">Logo Size</div>
              <span className="text-xs md:text-[10px] font-mono font-bold text-primary">{Math.round((cfg.logoScale??1)*100)}%</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.05} value={cfg.logoScale??1}
              onChange={e=>update({logoScale:parseFloat(e.target.value)})} className="w-full accent-primary cursor-pointer"/>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 font-bold">Header Size</div>
              <span className="text-xs md:text-[10px] font-mono font-bold text-primary">{Math.round((cfg.headerScale??1)*100)}%</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.05} value={cfg.headerScale??1}
              onChange={e=>update({headerScale:parseFloat(e.target.value)})} className="w-full accent-primary cursor-pointer"/>
          </div>
          <div>
            <div className="text-xs md:text-[10px] uppercase tracking-widest text-muted-foreground/80 mb-2 font-bold">Background</div>
            <div className="flex gap-1.5 mb-2">
              {[{label:'White',value:'#ffffff'},{label:'Off-White',value:'#f9fafb'},{label:'Cream',value:'#fffbeb'}].map(c=>(
                <button key={c.value} onClick={()=>update({bgColor:c.value})} style={{background:c.value}}
                  className={`flex-1 py-1.5 border text-xs md:text-[10px] font-bold text-gray-700 transition-all rounded-md ${cfg.bgColor===c.value?'ring-2 ring-primary ring-offset-2 ring-offset-background':'border-border'}`}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="color" value={cfg.bgColor} onChange={e=>update({bgColor:e.target.value})} className="w-8 h-7 cursor-pointer border border-border bg-transparent p-0 rounded"/>
              <input type="text" value={cfg.bgColor} onChange={e=>/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)&&update({bgColor:e.target.value})}
                className="flex-1 px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
            </div>
          </div>
          <div className="space-y-2">
            {([{key:'showLogo' as const,label:'Show Logo',desc:'Logo in header'},{key:'showPhotoSlot' as const,label:'Photo Slot',desc:'Student photo space'},{key:'showCardLabel' as const,label:'Card Label',desc:'“Student Access Card” badge'}]).map(opt=>(
              <div key={opt.key} className="flex items-center gap-3 py-1 max-md:min-h-11">
                <button type="button" role="switch" aria-checked={!!cfg[opt.key]} aria-label={opt.label} onClick={()=>update({[opt.key]:!cfg[opt.key]})}
                  className="flex w-11 flex-shrink-0 items-center justify-center md:w-8"><span className={`w-8 h-4 rounded-full transition-all relative ${cfg[opt.key]?'bg-primary':'bg-muted-foreground/40'}`}>
                  <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${cfg[opt.key]?'translate-x-4':'translate-x-0.5'}`}/>
                </span></button>
                <div>
                  <div className="text-xs md:text-[10px] font-bold text-foreground">{opt.label}</div>
                  <div className="text-xs md:text-[10px] text-muted-foreground">{opt.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Card Fields" icon={<CreditCardIcon className="w-3.5 h-3.5"/>} open={openSections.has('fields')} onToggle={()=>toggleSection('fields')}>
          <p className="text-xs md:text-[10px] text-muted-foreground/70 leading-relaxed mb-2">Tick to show a field, edit its label, or reorder with the arrows.</p>
          <div className="space-y-1.5">
            {cfg.fields.map((f,i)=>(
              <div key={f.key} className={`flex items-center gap-1.5 px-2 py-2 border transition-all rounded-lg bg-card ${f.visible?'border-primary/30 bg-primary/5':'border-border'}`}>
                <button onClick={()=>toggleField(f.key)}
                  aria-label={`${f.visible ? 'Hide' : 'Show'} ${f.label}`} aria-pressed={f.visible}
                  className={`h-11 w-11 md:h-5 md:w-5 border flex-shrink-0 flex items-center justify-center transition-all rounded ${f.visible?'bg-primary border-primary':'border-border hover:border-primary/50'}`}>
                  {f.visible&&<span className="text-primary-foreground text-xs md:text-[10px] leading-none">✓</span>}
                </button>
                <span className="text-xs md:text-[10px] font-black uppercase tracking-wider text-muted-foreground w-14 flex-shrink-0 truncate max-md:hidden">{f.key}</span>
                <input type="text" value={f.label} onChange={e=>updateFieldLabel(f.key,e.target.value)}
                  className="flex-1 px-1.5 py-0.5 bg-background border border-border text-foreground text-xs md:text-[10px] font-mono focus:outline-none focus:border-primary min-w-0 rounded"/>
                <div className="flex md:flex-col gap-0.5 flex-shrink-0">
                  <button aria-label={`Move ${f.label} up`} onClick={()=>moveField(i,-1)} disabled={i===0} className="h-11 w-9 md:h-3.5 md:w-4 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-10 transition-colors"><ArrowUpIcon className="w-2.5 h-2.5"/></button>
                  <button aria-label={`Move ${f.label} down`} onClick={()=>moveField(i,1)} disabled={i===cfg.fields.length-1} className="h-11 w-9 md:h-3.5 md:w-4 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-10 transition-colors"><ArrowDownIcon className="w-2.5 h-2.5"/></button>
                </div>
              </div>
            ))}
          </div>
        </SidebarSection>

        <SidebarSection title="Text" open={openSections.has('text')} onToggle={()=>toggleSection('text')}>
          <div className="space-y-3">
            {([{label:'Org Name',field:'orgName'},{label:'Website',field:'orgWebsite'},{label:'Card Label',field:'cardLabel'},{label:'Footer Left',field:'footerLeft'},{label:'Footer Right',field:'footerRight'}] as const).map(({label,field})=>(
              <div key={field}>
                <div className="text-xs md:text-[10px] uppercase text-muted-foreground mb-1 font-bold">{label}</div>
                <input type="text" value={cfg[field] as string} onChange={e=>update({[field]:e.target.value})}
                  className="w-full px-2 py-1.5 bg-background border border-border text-foreground text-xs md:text-[11px] font-mono focus:outline-none focus:border-primary rounded-md"/>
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
                  <div className="text-xs md:text-[10px] font-black uppercase tracking-wider text-muted-foreground">{label}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div><div className="text-xs md:text-[10px] text-muted-foreground mb-1">Size</div>
                      <input type="text" value={s.fontSize.replace('mm','')} onChange={e=>updateTypo(elem,{fontSize:e.target.value+'mm'})}
                        className="w-full px-1.5 py-1 bg-card border border-border text-foreground text-xs md:text-[10px] font-mono focus:outline-none rounded"/></div>
                    <div><div className="text-xs md:text-[10px] text-muted-foreground mb-1">Weight</div>
                      <select value={s.fontWeight} onChange={e=>updateTypo(elem,{fontWeight:e.target.value})}
                        className="w-full px-1 py-1 bg-card border border-border text-foreground text-xs md:text-[10px] focus:outline-none rounded">
                        <option value="400">Regular</option><option value="600">Semi-Bold</option><option value="700">Bold</option><option value="800">Extra-Bold</option><option value="900">Black</option>
                      </select></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="color" value={s.color.startsWith('rgba')?'#ffffff':s.color} onChange={e=>updateTypo(elem,{color:e.target.value})} className="w-7 h-6 cursor-pointer border border-border bg-transparent p-0 flex-shrink-0 rounded"/>
                    <input type="text" value={s.color} onChange={e=>updateTypo(elem,{color:e.target.value})} className="flex-1 px-1.5 py-1 bg-card border border-border text-foreground text-xs md:text-[10px] font-mono focus:outline-none min-w-0 rounded"/>
                    <div className="flex gap-1">
                      {(['sans','mono'] as const).map(fam=>(
                        <button key={fam} onClick={()=>updateTypo(elem,{fontFamily:fam})}
                          className={`px-1.5 py-1 text-xs md:text-[10px] font-bold uppercase border transition-all rounded ${s.fontFamily===fam?'bg-primary border-primary text-primary-foreground':'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>{fam}</button>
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
            <button type="button" onClick={()=>setPreviewZoom(z=>Math.max(0.6,+(z-0.1).toFixed(2)))} aria-label="Zoom out" className="h-11 w-11 md:h-8 md:w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted text-sm font-bold transition-colors">−</button>
            <span className="text-[11px] text-foreground font-mono font-bold w-11 text-center">{Math.round(previewZoom*100)}%</span>
            <button type="button" onClick={()=>setPreviewZoom(z=>Math.min(1.8,+(z+0.1).toFixed(2)))} aria-label="Zoom in" className="h-11 w-11 md:h-8 md:w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted text-sm font-bold transition-colors">+</button>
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
          <button type="button" onClick={handlePrintSample} className="flex min-h-11 items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition-all rounded-xl shadow-sm">
            <PrinterIcon className="w-4 h-4"/> Print a sample
          </button>
          <button type="button" onClick={printWithThisDesign} className="flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted">
            <UserGroupIcon className="h-4 w-4"/> Choose people to print
          </button>
          {lastSaved && <span className="text-[11px] text-muted-foreground px-2">Saved {lastSaved.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground text-center max-w-sm px-4">Cards are printed with the saved design unless you choose people from here.</p>
      </div>

    </div>
  );

  // ── Manage Tab Render ─────────────────────────────────────────────────────
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const termLabel = termOn ? `${termOn.term} ${termOn.period}` : '';

  const createMissing = () => {
    const { missing } = cardActionScope(filtered, selectedIds, dbCardsMap);
    if (selectedIds.size === 0 && missing.length > 10 && !confirm(`Create ${missing.length} new cards for everyone in this list who has none?`)) return;
    void bulkIssueList(cardActionScope(filtered, selectedIds, dbCardsMap).missing);
  };

  const saveLoginSheet = async (target: CardRecord[]) => {
    if (!target.length) return;
    try {
      await downloadClassCredentialsPdf({
        className: selectedGrade !== 'all' ? selectedGrade : selectedSchool !== 'all' ? selectedSchool : `${cardType}s`,
        schoolName: selectedSchool !== 'all' ? selectedSchool : schoolLock || null,
        students: target.map((r) => ({
          id: r.id,
          full_name: r.name,
          grade: placeOf(r).grade || null,
          email: r.email === 'N/A' ? null : r.email,
          temp_password: r.tempPassword ?? null,
        })),
      });
      toast.success(`Login sheet saved for ${plural(target.length, 'person', 'people')}`);
    } catch {
      toast.error('Could not save the login sheet. Please try again.');
    }
  };

  const mainActionFor = (r: CardRecord): MainAction => {
    const card = dbCardsMap.get(r.id);
    const busy = isIssuingIds.has(r.id) || isRevokingIds.has(r.id) || isDeletingIds.has(r.id);
    if (!card) return { label: 'Create', strong: true, busy, onClick: () => void issueCard(r) };
    if (card.status === 'revoked') return { label: 'Restore', strong: false, busy, onClick: () => void updateCardStatus(r, card, 'active') };
    return { label: 'Print', strong: false, busy, onClick: () => void printManageCards([r], `${r.name} — Access Card`) };
  };

  const personMenu = (r: CardRecord): StudioMenu => {
    const card = dbCardsMap.get(r.id);
    const code = recordRcCode(r);
    const isStudent = r.roleLabel === 'Student';
    const resultLink = termOn
      ? `/dashboard/reports/builder?student=${r.id}&report_term=${encodeURIComponent(termOn.term)}&report_period=${encodeURIComponent(termOn.period)}`
      : `/dashboard/reports/builder?student=${r.id}${r.classId ? `&class_id=${r.classId}` : ''}`;
    return {
      title: r.name,
      description: [formatAccessCardCodeDisplay(code), r.gradeLevel, r.sectionClass, r.school].filter(Boolean).join(' · '),
      groups: [
        { actions: [
          { label: 'Print card', icon: <PrinterIcon />, onSelect: () => void printManageCards([r], `${r.name} — Access Card`) },
          { label: 'Send card to parent', hint: 'WhatsApp or any app on this device', icon: <UserPlusIcon />, onSelect: () => void shareHolderCard({
            name: r.name, rcNumber: code, rcDisplay: formatAccessCardCodeDisplay(code), className: r.gradeLevel || r.roleLabel, school: r.school,
          }) },
          { label: 'Copy card code', icon: <ClipboardIcon />, onSelect: () => { void navigator.clipboard?.writeText(code); toast.success(`Copied ${code}`); } },
        ] },
        { actions: [
          { label: termOn ? `Open ${termOn.term} result` : 'Open result', icon: <DocumentTextIcon />, hidden: !isStudent, onSelect: () => router.push(resultLink) },
          { label: 'Open class', hint: r.sectionClass || undefined, icon: <UserGroupIcon />, hidden: !isStudent || !r.classId, onSelect: () => router.push(`/dashboard/classes/${r.classId}?operation=roster`) },
        ] },
        { actions: [
          { label: 'Create card', icon: <CreditCardIcon />, tone: 'primary', hidden: !!card, onSelect: () => void issueCard(r) },
          { label: 'Restore card', icon: <ArrowPathIcon />, hidden: card?.status !== 'revoked', onSelect: () => { if (card) void updateCardStatus(r, card, 'active'); } },
          { label: 'Replace lost card', hint: 'The old card stops working', icon: <ArrowPathIcon />, hidden: card?.status !== 'active', onSelect: () => {
            if (card && confirm(`Replace the card for ${r.name}? The current card stops working and a new card number and QR code are made.`)) void reissueCard(r, card);
          } },
          { label: 'Cancel card', icon: <TrashIcon />, tone: 'danger', hidden: card?.status !== 'active', onSelect: () => {
            if (card && confirm(`Cancel the card for ${r.name}? You can restore it later.`)) void updateCardStatus(r, card, 'revoked');
          } },
          { label: 'Delete account for good', hint: 'Removes the login and every record', icon: <TrashIcon />, tone: 'danger', hidden: !canDeleteAccounts, onSelect: () => void permanentlyDeleteHolder(r) },
        ] },
      ],
    };
  };

  const listActions = (items: CardRecord[], title: string, bySection: boolean) => {
    const withResult = items.filter((r) => r.has_published_report).length;
    return [
      { label: `Print ${plural(items.length, 'card')}`, icon: <PrinterIcon />, tone: 'primary' as const, disabled: !items.length,
        onSelect: () => void printManageCards(items, `Access Cards — ${title}`, { groupBy: bySection ? 'section' as const : 'grade' as const }) },
      { label: 'Print card codes', hint: `For parents. ${plural(withResult, 'student')} with a published result`, icon: <DocumentTextIcon />, hidden: cardType !== 'student', disabled: !withResult,
        onSelect: () => void printManageRosterPdf(items, `RC roster — ${title}`, bySection ? { splitByClass: false } : { splitByClass: true }) },
      { label: 'Save card codes as PDF', icon: <ArrowDownTrayIcon />, hidden: cardType !== 'student', disabled: !withResult,
        onSelect: () => void saveManageRosterPdf(items, `rc-roster-${title}`, bySection ? { splitByClass: false } : { splitByClass: true }) },
    ];
  };

  const validityPicker = (
    <label className="flex items-center justify-between gap-3 px-2 py-1 text-sm text-muted-foreground">
      New cards last
      <select value={issueValidityMonths} onChange={(e) => setIssueValidityMonths(Number(e.target.value))}
        className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-medium text-foreground">
        <option value={0}>No end date</option>
        <option value={6}>6 months</option>
        <option value={12}>1 year</option>
        <option value={24}>2 years</option>
        <option value={36}>3 years</option>
      </select>
    </label>
  );

  const scopeMenu = (): StudioMenu => {
    // Ticked classes in the class-list view narrow these actions too.
    const ticked = manageView === 'roster' && selectedRosterGrades.size > 0 ? recordsForSelectedRosterGrades() : null;
    const { people, missing } = cardActionScope(ticked ?? filtered, selectedIds, dbCardsMap);
    const noCard = filtered.filter((r) => !dbCardsMap.has(r.id));
    const ready = filtered.filter((r) => r.has_published_report);
    const pick = (list: CardRecord[]) => setSelectedIds(new Set(list.map((r) => r.id)));
    return {
      title: selectedIds.size ? `${selectedIds.size} selected` : ticked ? `${plural(selectedRosterGrades.size, 'class', 'classes')} (${ticked.length} students)` : `Everyone in this list (${filtered.length})`,
      description: ticked ? 'These act on the classes you picked.' : selectedIds.size ? 'These act only on the people you ticked.' : 'These act on the whole filtered list, not just this page.',
      groups: [
        { actions: listActions(people, selectedIds.size ? 'Selected' : termLabel || `${cardType}s`, false) },
        { extra: missing.length > 0 && !ticked ? validityPicker : undefined, actions: [
          { label: `Create ${plural(missing.length, 'missing card')}`, icon: <CreditCardIcon />, tone: 'primary', hidden: !missing.length || !!ticked, disabled: bulkIssuing, onSelect: createMissing },
        ] },
        { label: 'Save or copy', actions: [
          { label: 'Print a list', hint: 'Choose the columns: class, parent phone, result and more', icon: <DocumentTextIcon />, disabled: !people.length, onSelect: () => setNamesToPrint(people.map(asListStudent)) },
          { label: 'Login sheet (PDF)', hint: 'Email, password and card code', icon: <DocumentTextIcon />, disabled: !people.length, onSelect: () => void saveLoginSheet(people) },
          { label: 'Spreadsheet (CSV)', icon: <ArrowDownTrayIcon />, disabled: !people.length, onSelect: () => exportManageCsv(people, `${cardType}-cards`) },
          { label: 'Copy names and codes', icon: <ClipboardIcon />, disabled: !people.length, onSelect: () => void copyRcSummaryList(people) },
          { label: 'Copy logins and codes', hint: 'Ready to paste in WhatsApp', icon: <ClipboardIcon />, hidden: cardType !== 'student', disabled: !people.length, onSelect: () => void copyLogins(people) },
        ] },
        { label: 'Select', actions: [
          { label: `Everyone (${filtered.length})`, icon: <CheckCircleIcon />, disabled: !filtered.length || manageView === 'roster', onSelect: () => pick(filtered) },
          { label: `People with no card (${noCard.length})`, icon: <CheckCircleIcon />, hidden: !noCard.length || noCard.length === filtered.length || manageView === 'roster', onSelect: () => pick(noCard) },
          { label: `Published results (${ready.length})`, icon: <CheckCircleIcon />, hidden: cardType !== 'student' || !ready.length || ready.length === filtered.length || manageView === 'roster', onSelect: () => pick(ready) },
        ] },
        { actions: [
          { label: 'Refresh', icon: <ArrowPathIcon />, onSelect: refreshManage },
          { label: showHiddenAccounts ? 'Back to active accounts' : 'Show hidden accounts', icon: <UserGroupIcon />, hidden: !canDeleteAccounts || cardType !== 'student',
            onSelect: () => { setShowHiddenAccounts((v) => !v); setResultTerm(null); setSelectedIds(new Set()); } },
          { label: `Delete ${plural(selectedIds.size, 'account')} for good`, icon: <TrashIcon />, tone: 'danger', hidden: !canDeleteAccounts || !selectedIds.size, disabled: bulkDeleting, onSelect: () => void bulkPermanentlyDelete() },
        ] },
      ],
    };
  };

  const groupMenu = (title: string, items: CardRecord[], bySection: boolean): StudioMenu => {
    const missing = items.filter((r) => !r.isHidden && !dbCardsMap.has(r.id));
    return {
      title,
      description: plural(items.length, 'person', 'people'),
      groups: [
        { actions: listActions(items, title, bySection) },
        { extra: missing.length > 0 ? validityPicker : undefined, actions: [
          { label: `Create ${plural(missing.length, 'missing card')}`, icon: <CreditCardIcon />, hidden: !missing.length, disabled: bulkIssuing, onSelect: () => void bulkIssueList(missing) },
        ] },
        { actions: [
          { label: 'Send codes on WhatsApp', icon: <UserPlusIcon />, hidden: cardType !== 'student' || !items.some((r) => r.has_published_report), onSelect: () => void shareRosterClass(title, rosterRowsFor(items.filter((r) => r.has_published_report))) },
        ] },
      ],
    };
  };

  const openMenu: StudioMenu | null = !menuFor ? null
    : menuFor.kind === 'scope' ? scopeMenu()
      : menuFor.kind === 'group' ? groupMenu(menuFor.title, filtered.filter((r) => menuFor.ids.has(r.id)), menuFor.bySection)
        : (() => { const r = holders.find((h) => h.id === menuFor.id); return r ? personMenu(r) : null; })();

  const renderPeople = (list: CardRecord[], underClass = false) => {
    const shown = list.filter((r) => visibleIds.has(r.id));
    const props = (r: CardRecord) => ({
      r,
      status: cardStatus(r),
      selected: selectedIds.has(r.id),
      onToggle: () => toggleSelected(r.id),
      main: mainActionFor(r),
      onMore: () => setMenuFor({ kind: 'person', id: r.id }),
    });
    return manageView === 'grid' ? (
      <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((r) => <ManageCardPreview key={r.id} {...props(r)} config={manageConfig} dbCard={dbCardsMap.get(r.id)} />)}
      </div>
    ) : (
      <div className="divide-y divide-border/60">
        {shown.map((r) => <HolderRow key={r.id} {...props(r)} code={formatAccessCardCodeDisplay(recordRcCode(r))} showSchool={schoolOptions.length > 1 && selectedSchool === 'all'} underClass={underClass} />)}
      </div>
    );
  };

  const toggleGroup = (items: CardRecord[]) => setSelectedIds((prev) => {
    const next = new Set(prev);
    const all = items.every((r) => next.has(r.id));
    items.forEach((r) => { if (all) next.delete(r.id); else next.add(r.id); });
    return next;
  });
  const missingNote = (items: CardRecord[]) => {
    const n = items.filter((r) => !dbCardsMap.has(r.id)).length;
    return n > 0 ? `${n} without a card` : undefined;
  };
  const renderGroups = () => cardGroups
    .filter((g) => g.sections.some((s) => s.items.some((r) => visibleIds.has(r.id))))
    .map(({ className, sections }) => {
      const all = sections.flatMap((s) => s.items);
      const open = !collapsedClasses.has(className);
      const single = sections.length === 1;
      const title = single && sections[0].sectionName && !sections[0].sectionName.startsWith('—')
        ? (sections[0].sectionName.includes(className) ? sections[0].sectionName : `${className} · ${sections[0].sectionName}`)
        : className;
      return (
        <section key={className} className="overflow-hidden rounded-2xl border border-border bg-card">
          <GroupHeader title={title} count={all.length} note={missingNote(all)} open={open} onToggle={() => toggleClassCollapse(className)}
            selected={all.every((r) => selectedIds.has(r.id))} onSelect={() => toggleGroup(all)}
            onMore={() => setMenuFor({ kind: 'group', title: className, ids: new Set(all.map((r) => r.id)), bySection: true })} />
          {open && sections.filter((s) => s.items.some((r) => visibleIds.has(r.id))).map(({ sectionName, items }) => (
            <div key={sectionName}>
              {!single && (
                <GroupHeader small title={sectionName} count={items.length} note={missingNote(items)}
                  selected={items.every((r) => selectedIds.has(r.id))} onSelect={() => toggleGroup(items)}
                  onMore={() => setMenuFor({ kind: 'group', title: sectionName, ids: new Set(items.map((r) => r.id)), bySection: true })} />
              )}
              {renderPeople(items, groupMode !== 'grade')}
            </div>
          ))}
        </section>
      );
    });

  const renderClassLists = () => (
    <div className="space-y-3">
      <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
        {rosterSchoolRequired ? (
          <label className="block text-sm font-semibold text-foreground">
            Choose a school to pick classes
            <select value={selectedSchool} onChange={(e) => setSelectedSchool(e.target.value)}
              className="mt-1 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:min-h-11 sm:text-sm">
              <option value="all">All schools</option>
              {schoolOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        ) : rosterQuickGrades.length === 0 ? (
          <p className="text-sm text-muted-foreground">No classes found here.</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">
                {selectedRosterGrades.size > 0 ? `${plural(selectedRosterGrades.size, 'class', 'classes')} · ${plural(selectedRosterStudentCount, 'student')}` : 'Tap the classes you want'}
              </p>
              <button type="button" onClick={selectedRosterGrades.size > 0 ? clearRosterGrades : selectAllRosterGrades} className="min-h-11 px-2 text-xs font-semibold text-primary">
                {selectedRosterGrades.size > 0 ? 'Clear' : 'All with results'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {rosterQuickGrades.map(({ grade, withReport }) => {
                const on = selectedRosterGrades.has(grade);
                return (
                  <button key={grade} type="button" aria-pressed={on} disabled={withReport === 0} onClick={() => toggleRosterGrade(grade)}
                    className={`min-h-11 rounded-xl border px-3 text-sm font-semibold disabled:opacity-40 ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground'}`}>
                    {grade} <span className="font-normal opacity-80">{withReport}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">Class lists hold only students with a published result{termLabel ? ` in ${termLabel}` : ''}.</p>
      </div>

      <details className="rounded-2xl border border-border bg-card text-sm text-muted-foreground">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 font-semibold text-foreground">How to hand these out</summary>
        <div className="grid gap-4 border-t border-border p-3 sm:grid-cols-2">
          <div>
            <p className="font-semibold text-foreground">{ROSTER_EDUCATOR_HEADING}</p>
            <p className="my-1 text-xs">{ROSTER_EDUCATOR_NOTE}</p>
            <ol className="list-inside list-decimal space-y-1 text-xs">{ROSTER_EDUCATOR_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
          </div>
          <div>
            <p className="font-semibold text-foreground">{ROSTER_PARENT_HEADING}</p>
            <ol className="mt-1 list-inside list-decimal space-y-1 text-xs">{ROSTER_PARENT_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
          </div>
        </div>
      </details>

      {visibleRosterGroups.length === 0 ? <ManageRosterTable rows={[]} /> : visibleRosterGroups.map((group) => {
        const classRecords = rosterRecords.filter((r) => (placeOf(r).grade || '— No Class —') === group.className);
        return (
          <section key={group.className} className="overflow-hidden rounded-2xl border border-border bg-card">
            <GroupHeader title={group.className} count={classRecords.length}
              onMore={() => setMenuFor({ kind: 'group', title: group.className, ids: new Set(classRecords.map((r) => r.id)), bySection: true })} />
            <ManageRosterTable rows={group.rows} className={group.className} hideClassColumn compact />
          </section>
        );
      })}
      <p className="px-1 text-xs text-muted-foreground">{ROSTER_LEGACY_NOTE}</p>
    </div>
  );

  const renderManageTab = () => {
    const { people, missing } = cardActionScope(filtered, selectedIds, dbCardsMap);
    const selecting = selectedIds.size > 0;
    const rosterView = manageView === 'roster';
    const printLabel = rosterView
      ? (selectedRosterGrades.size > 0 ? `Print ${plural(selectedRosterGrades.size, 'class list')}` : 'Print all class lists')
      : `Print ${people.length}`;
    const runPrint = () => {
      if (rosterView) {
        void (selectedRosterGrades.size > 0
          ? printSelectedRosterGrades()
          : printManageRosterPdf(filtered, `${cardType} RC roster`, { splitByClass: true }));
        return;
      }
      void printManageCards(people, selecting ? `Selected ${cardType} cards` : `${cardType} access cards`,
        { groupBy: groupMode === 'section' ? 'section' : 'grade' });
    };

    return (
    <div className="flex flex-1 flex-col bg-background md:min-h-0 md:overflow-hidden">
      <div className="sticky top-0 z-20 flex-none border-b border-border bg-card px-3 py-2 md:static md:border-0 md:px-4">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 md:max-w-xl">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/>
            <input
              type="search"
              aria-label="Search card holders"
              value={manageQuery}
              onChange={(e) => setManageQuery(e.target.value)}
              placeholder={cardType === 'student' ? 'Try “jss 2 no card” or a name' : 'Name, school or card code'}
              className="min-h-12 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 md:min-h-11 md:text-sm"
            />
          </div>
          <button type="button" onClick={() => setManageToolsOpen(true)} aria-haspopup="dialog" aria-label="Show filters"
            className={`flex min-h-12 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold md:min-h-11 ${filterChips.length > 0 ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border bg-background text-foreground'}`}>
            <FunnelIcon className="h-5 w-5" />
            <span className="hidden sm:inline">Filters</span>
            {filterChips.length > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">{filterChips.length}</span>}
          </button>
        </div>
      </div>

      <div className="flex-none space-y-2 border-b border-border bg-card px-3 py-2 md:px-4">
        <ChipRow chips={filterChips} suggestions={suggestions} onReset={resetManageFilters} />
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          {manageViewControl}
          <p role="status" className="px-1 text-xs text-muted-foreground">
            {manageLoading || termBusy ? 'Loading…' : (
              <><strong className="text-foreground">{plural(rosterView ? rosterRecords.length : filtered.length, cardType)}</strong>
                {filtered.length !== holders.length && ` of ${holders.length}`}
                {termLabel && ` with a result in ${termLabel}`}</>
            )}
          </p>
          <div role="group" aria-label="Card actions"
            className={`flex items-center gap-2 md:ml-auto ${selecting ? 'fixed inset-x-0 bottom-[var(--app-bottom-nav-height)] z-[55] border-t border-border bg-card px-3 py-2 shadow-[0_-8px_24px_rgba(0,0,0,0.12)] md:static md:z-auto md:border-0 md:p-0 md:shadow-none' : ''}`}>
            {selecting && (
              <button type="button" onClick={() => setSelectedIds(new Set())} aria-label={`Clear selection of ${selectedIds.size}`}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-2 text-sm font-bold text-primary">
                <XMarkIcon className="h-4 w-4" /> {selectedIds.size}<span className="hidden sm:inline"> selected</span>
              </button>
            )}
            <button type="button" onClick={runPrint} disabled={rosterView ? rosterRecords.length === 0 : people.length === 0}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-40 md:flex-none">
              <PrinterIcon className="h-4 w-4 shrink-0" /> {printLabel}{!rosterView && <span className="hidden sm:inline">{people.length === 1 ? 'card' : 'cards'}</span>}
            </button>
            {missing.length > 0 && !rosterView && (
              <button type="button" disabled={bulkIssuing || cardsLoading || !!cardsError} onClick={createMissing}
                className="min-h-11 flex-1 rounded-xl border border-primary/40 bg-primary/10 px-3 text-sm font-bold text-primary disabled:opacity-40 md:flex-none">
                {bulkIssuing ? 'Creating…' : <>Create {missing.length}<span className="hidden sm:inline"> missing</span></>}
              </button>
            )}
            <span className="shrink-0 rounded-xl border border-border bg-background"><MoreButton label="More actions" onClick={() => setMenuFor({ kind: 'scope' })} /></span>
          </div>
        </div>
      </div>

      <ActionSheet menu={openMenu} onClose={() => setMenuFor(null)} />
      {namesToPrint && <ClassListMaker people={namesToPrint} session={termOn ? `${termOn.term} · ${termOn.period}` : getSessionBoundary().periodLabel} onClose={() => setNamesToPrint(null)}
        start={cardType === 'student' ? undefined : { title: cardType === 'parent' ? 'Parents' : 'Teachers', columns: ['name', 'login', 'school'], group: 'none' }} />}
      <FilterSheet
        open={manageToolsOpen}
        onClose={() => setManageToolsOpen(false)}
        fields={filterFields}
        resultLabel={termBusy ? 'Loading that term…' : `Show ${plural(filtered.length, cardType)}`}
        canReset={manageFiltersActive}
        onReset={resetManageFilters}
        extra={cardType === 'student' && !showHiddenAccounts ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Which students</p>
            <ResultTermPicker value={resultTerm} onChange={chooseResultTerm} busy={termBusy} emptyLabel="All students, in today's classes"
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground sm:min-h-11 sm:text-sm" />
            {termOn && <p className="mt-1 text-xs text-muted-foreground">Listed under the class they were in that term. Printed cards still show today&apos;s class.</p>}
          </div>
        ) : undefined}
      />

      <div ref={listTop} className={`scroll-mt-20 space-y-3 p-3 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-y-contain md:p-5 ${selecting ? 'pb-24' : 'pb-8'}`}>
        {designOverride && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sm">
            <p>Printing with the design you are editing. It has not been saved for everyone.</p>
            <button type="button" onClick={() => setDesignOverride(null)} className="min-h-11 rounded-xl border border-border bg-card px-3 text-xs font-bold">Use saved design</button>
          </div>
        )}
        {showHiddenAccounts && canDeleteAccounts && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
            <p>These accounts were removed from view but are still stored.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowHiddenAccounts(false)} className="min-h-11 rounded-xl border border-border bg-card px-3 text-xs font-bold">Back</button>
              {records.length > 0 && <button type="button" disabled={bulkDeleting} onClick={() => void purgeAllHidden()} className="min-h-11 rounded-xl border border-rose-600/40 px-3 text-xs font-bold text-rose-700 disabled:opacity-50 dark:text-rose-300">Delete all {records.length} for good</button>}
            </div>
          </div>
        )}
        {termError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
            <p>{termError}</p>
            <button type="button" onClick={() => setTermTick((n) => n + 1)} className="min-h-11 rounded-xl border border-border bg-card px-3 text-xs font-bold">Try again</button>
          </div>
        )}
        {manageError && <div role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-sm font-semibold text-rose-700 dark:text-rose-300">{manageError}</div>}
        {(cardsError || manageDesignError) && (
          <div role="alert" className="flex flex-col justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300 sm:flex-row sm:items-center">
            <p className="font-semibold">{cardsError || manageDesignError}</p>
            <button type="button" onClick={refreshManage} className="min-h-11 shrink-0 rounded-xl border border-amber-600/30 bg-background px-4 text-xs font-bold">Retry cards</button>
          </div>
        )}

        {(manageLoading && records.length === 0) || termBusy ? (
          <div className="space-y-2" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl border border-border bg-card"/>)}
          </div>
        ) : filtered.length === 0 ? (
          !termError && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-4 py-12 text-center">
            <CreditCardIcon className="h-8 w-8 text-muted-foreground"/>
            <p className="text-sm font-semibold text-foreground">
              {manageFiltersActive ? `No ${cardType} matches these filters` : termLabel ? `Nobody has a result in ${termLabel}` : `No ${cardType}s here yet`}
            </p>
            {manageFiltersActive && <button type="button" onClick={resetManageFilters} className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold text-primary">Clear search and filters</button>}
          </div>
          )
        ) : rosterView && cardType === 'student' ? renderClassLists()
          : cardGroups.length > 0 ? renderGroups()
            : <div className="overflow-hidden rounded-2xl border border-border bg-card">{renderPeople(visibleRecords)}</div>}

        {pageCount > 1 && !termBusy && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-2">
            <button type="button" className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold disabled:opacity-40" disabled={currentPage === 1} onClick={() => goToPage(currentPage - 1)}>Previous</button>
            <span className="text-center text-xs text-muted-foreground">{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, previewRecords.length)} of {previewRecords.length}</span>
            <button type="button" className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold disabled:opacity-40" disabled={currentPage === pageCount} onClick={() => goToPage(currentPage + 1)}>Next</button>
          </nav>
        )}
      </div>
    </div>
    );
  };

  // ── Main shell ────────────────────────────────────────────────────────────
  // The shell gives this page a fixed, non-scrolling frame. On phones this element is
  // the scroller; on desktop the list inside it is.
  const typeBusy = savingDesign || bulkIssuing || isIssuingIds.size > 0 || isRevokingIds.size > 0;
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain bg-background text-foreground md:max-h-full md:overflow-hidden">
      <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 md:px-4">
        <h1 className="mr-2 hidden items-center gap-2 text-sm font-bold md:flex"><CreditCardIcon className="h-5 w-5 text-primary"/> Card Studio</h1>
        <div role="group" aria-label="Card Studio section" className="flex flex-1 rounded-xl border border-border bg-background p-1 sm:flex-none">
          {([{ id: 'manage' as TabId, label: 'Cards' }, { id: 'design' as TabId, label: 'Design' }]).map((t) => (
            <button key={t.id} type="button" aria-pressed={activeTab === t.id} onClick={() => switchTab(t.id)}
              className={`min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold ${activeTab === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <select aria-label="Whose cards" value={cardType} disabled={typeBusy} onChange={(e) => applyCardType(e.target.value as CardType)}
          className="min-h-12 rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground disabled:opacity-50 sm:text-sm">
          {CARD_TYPES.map((t) => <option key={t} value={t}>{t === 'student' ? 'Students' : t === 'parent' ? 'Parents' : 'Teachers'}</option>)}
        </select>
        {activeTab === 'design' && canDesign && (
          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <button type="button" onClick={handleReset} disabled={savingDesign || configLoading || !!configError} className="min-h-11 flex-1 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 sm:flex-none">Start from default</button>
            {isAdmin ? (
              <button type="button" onClick={handleSave} disabled={savingDesign || configLoading || !!configError} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:flex-none">
                {saved && <CheckCircleIcon className="h-4 w-4"/>}
                {savingDesign ? 'Saving…' : saved ? 'Saved' : 'Save design'}
              </button>
            ) : <span className="flex-1 text-xs text-muted-foreground">Only an admin can save this for everyone</span>}
          </div>
        )}
      </div>

      {/* Tab content */}
      <div className="flex flex-col md:flex-row flex-1 md:min-h-0 md:overflow-hidden">
        {activeTab==='design' && configLoading ? <p role="status" className="p-6 text-sm">Loading saved design…</p>
          : activeTab==='design' && configError ? <div role="alert" className="p-6 space-y-3"><p>{configError}</p><button onClick={()=>setConfigRetry(n=>n+1)} className="min-h-11 rounded-xl border border-border px-4">Retry design</button></div>
          : activeTab==='design'?renderDesignTab():renderManageTab()}
      </div>
    </div>
  );
}
