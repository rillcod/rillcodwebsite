/** The saved card design, read the same way wherever a card is shown or printed. */
export type CardType = 'student' | 'parent' | 'teacher';
export type FieldKey = 'school' | 'className' | 'section' | 'email' | 'password' | 'programme' | 'studentId' | 'qr' | 'expiry';

export interface FieldConfig { key: FieldKey; label: string; visible: boolean; }
export interface TypoStyle { fontSize: string; fontWeight: string; color: string; fontFamily: string; }

export interface CardConfig {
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

export const DEFAULT_FIELDS: FieldConfig[] = [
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

export const DEFAULT_TYPO: CardConfig['typo'] = {
  orgName:     { fontSize: '3mm', fontWeight: '900', color: '#ffffff',              fontFamily: 'sans' },
  orgWebsite:  { fontSize: '1.9mm', fontWeight: '700', color: 'rgba(255,255,255,0.85)', fontFamily: 'sans' },
  studentName: { fontSize: '4.4mm', fontWeight: '900', color: '#111827',              fontFamily: 'sans' },
  school:      { fontSize: '2.4mm', fontWeight: '900', color: '#1A3A8F',              fontFamily: 'sans' },
  fieldLabel:  { fontSize: '1.7mm', fontWeight: '700', color: '#C41E3A',              fontFamily: 'sans' },
  fieldValue:  { fontSize: '2.5mm', fontWeight: '700', color: '#111827',              fontFamily: 'mono' },
  accentValue: { fontSize: '2.8mm', fontWeight: '800', color: '#1A3A8F',              fontFamily: 'mono' },
  footer:      { fontSize: '1.6mm', fontWeight: '600', color: '#475569',              fontFamily: 'sans' },
  cardLabel:   { fontSize: '1.8mm', fontWeight: '900', color: '#ffffff',              fontFamily: 'sans' },
};

/** The first sizes were too small to read on paper. A design that still has them, untouched, takes today's sizes. */
const FIRST_SIZES: Record<keyof CardConfig['typo'], string> = { orgName: '2.5mm', orgWebsite: '1.6mm', studentName: '3.8mm', school: '1.9mm', fieldLabel: '1.5mm', fieldValue: '2.1mm', accentValue: '2.2mm', footer: '1.5mm', cardLabel: '1.6mm' };

export const DEFAULT_CONFIG: CardConfig = {
  accentColor: '#1A3A8F', headerStyle: 'band',
  orgName: 'RILLCOD TECHNOLOGIES', orgWebsite: 'www.rillcod.com',
  cardLabel: 'Student Access Card', footerLeft: 'rillcod.com/login', footerRight: 'Student ID',
  cornerRadius: 'sharp', bgColor: '#ffffff', showLogo: true, showPhotoSlot: false, showCardLabel: true,
  badgeMode: 'label', badgeText: '', logoScale: 1, headerScale: 1, codeScale: 1, showCode: true,
  checkNote: 'Scan the QR or enter this code at rillcod.com/result-check to confirm this card.',
  showCheckNote: true,
  cardOrientation: 'landscape', width: '85.6mm', height: '54mm',
  fields: DEFAULT_FIELDS, typo: DEFAULT_TYPO,
};

export const ROLE_PRESETS: Record<'student'|'parent'|'teacher', Partial<CardConfig>> = {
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
export function buildCardConfig(rawConfig: any, type: CardType): CardConfig {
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
  if (parsed.typo) {
    parsed.typo = Object.fromEntries(Object.entries(DEFAULT_TYPO).map(([key, usual]) => {
      const own = { ...usual, ...parsed.typo[key] };
      return [key, own.fontSize === FIRST_SIZES[key as keyof typeof FIRST_SIZES] ? { ...own, fontSize: usual.fontSize } : own];
    }));
  }
  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    ...Object.fromEntries(Object.entries(preset).filter(([k]) => !parsed[k])),
  } as CardConfig;
}
