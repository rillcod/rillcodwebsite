'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { MagnifyingGlassIcon, ArrowDownTrayIcon, ArrowPathIcon, PrinterIcon, RectangleGroupIcon, UserGroupIcon } from '@/lib/icons';
import Link from 'next/link';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { toast } from 'sonner';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { cardPreviewPage } from '@/lib/cards/preview-page';
import { accessCardCodeForStudent } from '@/lib/access-card-code';
import { fetchCardConfig, buildBulkPrintHtml, openPrintWindow, type CardHolder, type CardFieldConfig } from '@/lib/cards/printCard';
import { fetchActionJson, friendlyActionError } from '@/lib/async-timeout';

type Rec = {
  id: string;
  type: string;
  name: string;
  email: string;
  phone?: string;
  rcCode?: string | null;
  school: string;
  klass: string;
  program: string;
  source: string;
  status: string;
  registered: string | null;
  href: string;
  parentLinked?: boolean;
  parentName?: string | null;
  parentEmail?: string | null;
  siblingCount?: number;
  siblingNames?: string[];
  familyChildren?: string[];
  sessionStatus?: 'confirmed_current' | 'carryover_unconfirmed' | 'withdrawn' | null;
};

type Reg = {
  id: string;
  name: string;
  email: string;
  rcCode?: string | null;
  password: string | null;
  klass: string;
  school: string;
  source: string;
  batchName: string;
  status: string;
  account: string;
  registered: string | null;
  batchId: string;
  portalUserId?: string | null;
};

type SortKey = 'registered' | 'name' | 'school' | 'klass' | 'type' | 'status' | 'source' | 'account' | 'batch';
type FamilyFilter = 'all' | 'current_term' | 'old_term' | 'linked' | 'unlinked' | 'siblings' | 'qr_claim' | 'consent_form';

const INPUT = 'px-3 py-2 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary';
const TYPE_COLOR: Record<string, string> = {
  Student: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
  Teacher: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  Parent: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  School: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  Lead: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  Prospect: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
};
const ACCT_COLOR: Record<string, string> = {
  Active: 'text-emerald-700 dark:text-emerald-300',
  Inactive: 'text-amber-700 dark:text-amber-300',
  Deleted: 'text-rose-700 dark:text-rose-300',
};
const SORT_LABELS: Record<SortKey, string> = {
  registered: 'Registration date',
  name: 'Name',
  school: 'School',
  klass: 'Class / Grade',
  type: 'Type',
  status: 'Status',
  source: 'Source',
  account: 'Account',
  batch: 'Batch',
};

function fmtDate(value?: string | null) {
  return value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}

function normCompact(value?: string | null) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function StatCard({ label, value, active, onClick }: { label: string; value: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-2xl border px-4 py-3 transition-all ${active ? 'border-primary/60 bg-primary/10' : 'border-border bg-card hover:bg-muted/60'}`}
    >
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground truncate">{label}</p>
      <p className="text-2xl font-black text-foreground mt-0.5 tabular-nums">{value}</p>
    </button>
  );
}

function Select({ value, onChange, children }: { value: string; onChange: (value: any) => void; children: React.ReactNode }) {
  return <select value={value} onChange={e => onChange(e.target.value)} className={INPUT + ' min-h-11 cursor-pointer'}>{children}</select>;
}

export default function RecordsPage() {
  const [printing, setPrinting] = useState(false);
  const { profile, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isStaff = roleHasCapability(profile?.role, 'view_records');
  const canViewCredentials = roleHasCapability(profile?.role, 'view_registration_credentials');

  const [tab, setTab] = useState<'people' | 'registrations'>(() => searchParams.get('tab') === 'registrations' ? 'registrations' : 'people');
  const [rows, setRows] = useState<Rec[]>([]);
  const [regs, setRegs] = useState<Reg[]>([]);
  const [loading, setLoading] = useState(true);
  const [regsLoaded, setRegsLoaded] = useState(false);
  const [regsLoading, setRegsLoading] = useState(false);
  const [regsError, setRegsError] = useState('');
  const regsRequestInFlight = useRef(false);
  const [err, setErr] = useState('');

  // Initialize filter state from URL query params so browser Back restores exact context
  const [q, setQ] = useState(() => searchParams.get('q') ?? '');
  const [fType, setFType] = useState(() => searchParams.get('type') ?? 'all');
  const [fSchool, setFSchool] = useState(() => searchParams.get('school') ?? 'all');
  const [fClass, setFClass] = useState(() => searchParams.get('grade') ?? 'all');
  const [fSource, setFSource] = useState(() => searchParams.get('source') ?? 'all');
  const [fStatus, setFStatus] = useState(() => searchParams.get('status') ?? 'all');
  const [fFamily, setFFamily] = useState<FamilyFilter>(() => (searchParams.get('family') as FamilyFilter) || 'all');
  const [fAccount, setFAccount] = useState('all');
  const [fBatch, setFBatch] = useState('all');
  const [showPw, setShowPw] = useState(false);
  const [copied, setCopied] = useState('');
  const [view, setView] = useState<'table' | 'cards'>(() => searchParams.get('view') === 'table' ? 'table' : 'cards');
  const [sortKey, setSortKey] = useState<SortKey>('registered');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);

  // Sync key filter & search state to URL without triggering scroll/remount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (tab === 'registrations') params.set('tab', 'registrations');
    if (q.trim()) params.set('q', q.trim());
    if (fType !== 'all') params.set('type', fType);
    if (fSchool !== 'all') params.set('school', fSchool);
    if (fClass !== 'all') params.set('grade', fClass);
    if (fSource !== 'all') params.set('source', fSource);
    if (fStatus !== 'all') params.set('status', fStatus);
    if (fFamily !== 'all') params.set('family', fFamily);
    if (view === 'table') params.set('view', 'table');
    const qs = params.toString();
    const targetUrl = `/dashboard/records${qs ? `?${qs}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, '', targetUrl);
    }
  }, [tab, q, fType, fSchool, fClass, fSource, fStatus, fFamily, view]);

  const loadPeople = useCallback(async () => {
    if (authLoading || !isStaff) return;
    setLoading(true);
    setErr('');
    try {
      const { response, data } = await fetchActionJson<{ records: Rec[]; error?: string }>(
        '/api/records',
        { cache: 'no-store' },
        'Records are taking longer than expected. Please retry.',
        30_000,
      );
      if (!response.ok || !Array.isArray(data.records)) throw new Error(data.error || 'Could not load records.');
      setRows(data.records);
    } catch (e) {
      setErr(friendlyActionError(e, 'Could not load records. Please retry.'));
    } finally {
      setLoading(false);
    }
  }, [authLoading, isStaff]);

  useEffect(() => { void loadPeople(); }, [loadPeople]);

  const loadRegistrations = useCallback(async () => {
    if (authLoading || !isStaff || regsRequestInFlight.current) return;
    regsRequestInFlight.current = true;
    setRegsLoading(true);
    setRegsError('');
    try {
      const { response, data } = await fetchActionJson<{
        registrations: Reg[];
        error: string;
      }>(
        '/api/records/registrations',
        { cache: 'no-store' },
        'Registration records are taking longer than expected. Please retry.',
        30_000,
      );
      if (!response.ok) throw new Error(data.error || 'Registration records could not be loaded.');
      if (!Array.isArray(data.registrations)) throw new Error('Registration records could not be loaded.');
      setRegs(data.registrations);
      setRegsLoaded(true);
    } catch (error) {
      setRegsError(friendlyActionError(error, 'Registration records could not be loaded. Please retry.'));
    } finally {
      regsRequestInFlight.current = false;
      setRegsLoading(false);
    }
  }, [authLoading, isStaff]);

  useEffect(() => {
    if (tab !== 'registrations' || regsLoaded) return;
    const timer = window.setTimeout(() => void loadRegistrations(), 0);
    return () => window.clearTimeout(timer);
  }, [tab, regsLoaded, loadRegistrations]);

  const [inspectRow, setInspectRow] = useState<any | null>(null);
  const uniq = (arr: any[], key: string) => [...new Set(arr.map(r => r[key]).filter(Boolean) as string[])].sort();
  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows) c[r.type] = (c[r.type] || 0) + 1;
    return c;
  }, [rows]);
  const acctCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of regs) c[r.account] = (c[r.account] || 0) + 1;
    return c;
  }, [regs]);

  const familyStats = useMemo(() => {
    let currentTermStudents = 0;
    let oldTermStudents = 0;
    let linkedStudents = 0;
    let unlinkedStudents = 0;
    let siblingRecords = 0;
    let qrClaims = 0;
    let consentForms = 0;
    for (const r of rows) {
      if (r.type === 'Student') {
        if (r.sessionStatus === 'confirmed_current') currentTermStudents++;
        else if (r.sessionStatus === 'carryover_unconfirmed') oldTermStudents++;
        if (r.parentLinked) linkedStudents++;
        else unlinkedStudents++;
        if ((r.siblingCount ?? 0) >= 1) siblingRecords++;
      } else if (r.type === 'Parent' && (r.familyChildren?.length ?? 0) >= 2) {
        siblingRecords++;
      }
      if (r.source === 'QR Claim') qrClaims++;
      if (r.source === 'Consent form') consentForms++;
    }
    return { currentTermStudents, oldTermStudents, linkedStudents, unlinkedStudents, siblingRecords, qrClaims, consentForms };
  }, [rows]);

  const registrationBatches = useMemo(() => {
    const byId = new Map<string, string>();
    for (const r of regs) if (r.batchId) byId.set(r.batchId, r.batchName || r.batchId);
    return [...byId.entries()].map(([id, label]) => ({ id, label }));
  }, [regs]);

  const compareRows = useCallback((a: Rec | Reg, b: Rec | Reg) => {
    const val = (row: Rec | Reg) => {
      if (sortKey === 'registered') return row.registered || '';
      if (sortKey === 'name') return row.name || '';
      if (sortKey === 'school') return row.school || '';
      if (sortKey === 'klass') return row.klass || '';
      if ('type' in row && sortKey === 'type') return row.type || '';
      if (sortKey === 'status') return row.status || '';
      if ('source' in row && sortKey === 'source') return row.source || '';
      if ('account' in row && sortKey === 'account') return row.account || '';
      if ('batchName' in row && sortKey === 'batch') return row.batchName || row.batchId || '';
      return '';
    };
    const av = val(a);
    const bv = val(b);
    const cmp = sortKey === 'klass' ? compareClassNames(String(av), String(bv)) : sortKey === 'registered'
      ? String(av).localeCompare(String(bv))
      : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
    return sortDir === 'asc' ? cmp : -cmp;
  }, [sortKey, sortDir]);

  const peopleFiltered = useMemo(() => rows.filter(r => {
    const s = q.trim().toLowerCase();
    const sCompact = normCompact(s);
    const mq = !s || [
      r.name,
      r.email,
      r.phone,
      r.rcCode,
      r.school,
      r.klass,
      r.parentName,
      r.parentEmail,
      ...(r.siblingNames ?? []),
      ...(r.familyChildren ?? []),
    ].some(value => {
      if (!value) return false;
      const lower = value.toLowerCase();
      return lower.includes(s) || (sCompact.length >= 4 && normCompact(value).includes(sCompact));
    });

    const matchesFamily =
      fFamily === 'all' ? true
      : fFamily === 'current_term' ? (r.type === 'Student' && r.sessionStatus === 'confirmed_current')
      : fFamily === 'old_term' ? (r.type === 'Student' && r.sessionStatus === 'carryover_unconfirmed')
      : fFamily === 'linked' ? (r.type === 'Student' && Boolean(r.parentLinked))
      : fFamily === 'unlinked' ? (r.type === 'Student' && !r.parentLinked)
      : fFamily === 'siblings' ? (
          (r.type === 'Student' && (r.siblingCount ?? 0) >= 1)
          || (r.type === 'Parent' && (r.familyChildren?.length ?? 0) >= 2)
          || (r.type === 'Lead' && (r.siblingCount ?? 0) >= 1)
        )
      : fFamily === 'qr_claim' ? r.source === 'QR Claim'
      : fFamily === 'consent_form' ? r.source === 'Consent form'
      : true;

    return mq
      && matchesFamily
      && (fType === 'all' || r.type === fType)
      && (fSchool === 'all' || r.school === fSchool)
      && (fClass === 'all' || r.klass === fClass)
      && (fSource === 'all' || r.source === fSource)
      && (fStatus === 'all' || r.status === fStatus);
  }).sort(compareRows), [rows, q, fFamily, fType, fSchool, fClass, fSource, fStatus, compareRows]);

  const regsFiltered = useMemo(() => regs.filter(r => {
    const s = q.trim().toLowerCase();
    const sCompact = normCompact(s);
    const rc = r.rcCode || (r.portalUserId ? accessCardCodeForStudent(r.portalUserId) : '');
    const mq = !s || [r.name, r.email, rc, r.school, r.klass, r.batchName].some(value => {
      if (!value) return false;
      return value.toLowerCase().includes(s) || (sCompact.length >= 4 && normCompact(value).includes(sCompact));
    });
    return mq && (fSchool === 'all' || r.school === fSchool) && (fClass === 'all' || r.klass === fClass)
      && (fSource === 'all' || r.source === fSource) && (fBatch === 'all' || r.batchId === fBatch)
      && (fAccount === 'all' || r.account === fAccount);
  }).sort(compareRows), [regs, q, fSchool, fClass, fSource, fBatch, fAccount, compareRows]);

  const activeRows: Array<Rec | Reg> = tab === 'people' ? peopleFiltered : regsFiltered;
  const { visibleRecords: visibleRows, currentPage, pageCount } = cardPreviewPage(activeRows, page);
  useEffect(() => { setPage(1); }, [activeRows, view]);
  const rowSelectionKey = (row: Rec | Reg) => `${tab}:${'type' in row ? row.type : ''}:${row.id}`;
  const selectedVisibleRows = activeRows.filter((row) => selectedRows.has(rowSelectionKey(row)));
  const allVisibleSelected = activeRows.length > 0 && selectedVisibleRows.length === activeRows.length;

  function toggleRow(row: Rec | Reg) {
    const key = rowSelectionKey(row);
    setSelectedRows((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelectedRows((current) => {
      const next = new Set(current);
      for (const row of activeRows) {
        const key = rowSelectionKey(row);
        if (allVisibleSelected) next.delete(key); else next.add(key);
      }
      return next;
    });
  }

  async function copy(text: string | null | undefined, id: string, label = 'Copied') {
    if (!text) return;
    if (!showPw && (id.endsWith('p') || id.endsWith('cp') || id.endsWith('cp2'))) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      toast.success(label);
      setTimeout(() => setCopied(''), 1400);
    } catch {
      toast.error('Could not copy. Select and copy the text manually.');
    }
  }

  function resultCheckHref(row: Reg) {
    const code = row.rcCode || (row.portalUserId ? accessCardCodeForStudent(row.portalUserId) : '');
    return code ? `/result-check/${encodeURIComponent(code)}?via=qr` : '';
  }

  function clearAllFilters() {
    setQ('');
    setFType('all');
    setFSchool('all');
    setFClass('all');
    setFSource('all');
    setFStatus('all');
    setFFamily('all');
    setFAccount('all');
    setFBatch('all');
  }

  const hasActiveFilters = Boolean(
    q.trim() || fType !== 'all' || fSchool !== 'all' || fClass !== 'all'
    || fSource !== 'all' || fStatus !== 'all' || fFamily !== 'all'
    || fAccount !== 'all' || fBatch !== 'all',
  );

  function exportCsv() {
    // Standard exports never include reusable login secrets.
    let head: string[];
    let lines: string[];
    if (tab === 'people') {
      head = ['Name', 'Type', 'RC Code', 'Email', 'Phone', 'Parent / Family', 'School', 'Class / Grade', 'Program', 'Source', 'Status', 'Registered'];
      lines = peopleFiltered.map(r => [
        r.name,
        r.type,
        r.rcCode || '',
        r.email,
        r.phone || '',
        r.type === 'Student'
          ? (r.parentLinked ? `${r.parentName || 'Linked'}${r.siblingCount ? ` (+${r.siblingCount} sibling)` : ''}` : 'Unlinked')
          : r.type === 'Parent' && r.familyChildren?.length
            ? r.familyChildren.join('; ')
            : '',
        r.school,
        r.klass,
        r.program,
        r.source,
        r.status,
        r.registered ? new Date(r.registered).toLocaleDateString('en-GB') : '',
      ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    } else {
      head = ['Name', 'RC Code', 'Email', 'Grade', 'School', 'Registration Type', 'Batch', 'Status', 'Account', 'Registered'];
      lines = regsFiltered.map(r => [
        r.name,
        r.rcCode || (r.portalUserId ? accessCardCodeForStudent(r.portalUserId) : ''),
        r.email,
        r.klass,
        r.school,
        r.source,
        r.batchName,
        r.status,
        r.account,
        r.registered ? new Date(r.registered).toLocaleDateString('en-GB') : '',
      ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${tab}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  async function printList(explicitRows?: Array<Rec | Reg>, mode: 'print' | 'save' = 'print') {
    const isPeople = tab === 'people';
    const data = explicitRows ?? (isPeople ? peopleFiltered : regsFiltered);
    const includeCredentials = !isPeople && canViewCredentials && showPw;
    if (!data.length || printing) return;
    const preview = mode === 'print' ? window.open('', '_blank') : null;
    if (mode === 'print' && !preview) {
      toast.error('Your browser blocked the print window. Allow pop-ups or use Download PDF.');
      return;
    }
    if (preview) preview.document.body.textContent = 'Preparing your records PDF...';
    setPrinting(true);
    try {
      const title = isPeople ? 'People & Family Records' : includeCredentials ? 'Registration Credentials' : 'Registration Records';
      const columns = isPeople
        ? ['#', 'Name', 'Type', 'RC Code', 'Email / Phone', 'School', 'Class', 'Family / Source', 'Status', 'Registered']
        : includeCredentials
          ? ['#', 'Name', 'RC Code', 'Login email', 'Password', 'Grade', 'School', 'Batch', 'Status', 'Account', 'Registered']
          : ['#', 'Name', 'RC Code', 'Login email', 'Grade', 'School', 'Batch', 'Status', 'Account', 'Registered'];
      const pdfRows = data.map((row, index) => {
        if ('type' in row) {
          const familyCol = row.type === 'Student'
            ? `${row.source}${row.parentLinked ? ` · ${row.parentName || 'Parent linked'}` : ' · Unlinked'}`
            : row.type === 'Parent' && row.familyChildren?.length
              ? `${row.familyChildren.length} child(ren)`
              : row.source;
          return [
            index + 1,
            row.name,
            row.type,
            row.rcCode || '—',
            row.email || row.phone || '—',
            row.school,
            row.klass,
            familyCol,
            row.status,
            fmtDate(row.registered),
          ];
        }
        const rc = row.rcCode || (row.portalUserId ? accessCardCodeForStudent(row.portalUserId) : '—');
        return [
          index + 1,
          row.name,
          rc,
          row.email,
          ...(includeCredentials ? [row.password || ''] : []),
          row.klass,
          row.school,
          row.batchName,
          row.status,
          row.account,
          fmtDate(row.registered),
        ];
      });
      const { createRecordsPdf } = await import('@/lib/records/print-pdf');
      const doc = await createRecordsPdf({
        title,
        sortLabel: `Sorted by ${SORT_LABELS[sortKey]} (${sortDir === 'asc' ? 'ascending' : 'descending'})`,
        columns,
        rows: pdfRows,
      });
      if (preview) {
        doc.autoPrint();
        const url = URL.createObjectURL(doc.output('blob'));
        preview.location.replace(url);
        setTimeout(() => URL.revokeObjectURL(url), 300_000);
      } else {
        doc.save(`records-${new Date().toISOString().slice(0, 10)}.pdf`);
      }
      toast.success('PDF ready');
    } catch (error) {
      preview?.close();
      toast.error(friendlyActionError(error, 'Could not prepare the PDF. Please try again.'));
    } finally {
      setPrinting(false);
    }
  }

  useEffect(() => {
    const onPrintShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        printList(selectedVisibleRows.length > 0 ? selectedVisibleRows : activeRows);
      }
    };
    window.addEventListener('keydown', onPrintShortcut);
    return () => window.removeEventListener('keydown', onPrintShortcut);
  });

  async function printCards(items: Reg[] = regsFiltered) {
    if (!canViewCredentials) {
      alert('Temporary credentials are restricted to platform administrators and the relevant school manager.');
      return;
    }
    const valid = items.filter(r => r.portalUserId && r.account !== 'Deleted' && String(r.status || '').toLowerCase() !== 'failed');
    if (valid.length === 0) {
      alert('No printable cards found. Cards need a live student portal account and cannot be printed for deleted or failed registrations.');
      return;
    }
    const sorted = valid;
    const codes = sorted.map(r => accessCardCodeForStudent(r.portalUserId || r.id));
    if (new Set(codes).size !== codes.length) {
      alert('Duplicate result-check codes were detected in this selection. Please print fewer cards or contact admin before issuing them.');
      return;
    }
    const preview = window.open('', '_blank');
    if (!preview) { toast.error('Allow pop-ups to print cards.'); return; }
    preview.document.body.textContent = 'Preparing your cards...';
    try {
      const cfg = await fetchCardConfig('student');
      const forced = ['email', 'password', 'studentId', 'qr', 'school', 'className', 'section'];
      const fields: CardFieldConfig[] = forced.map(key => ({
        key,
        visible: true,
        label: cfg.fields?.find(f => f.key === key)?.label,
      }));
      const holders: CardHolder[] = sorted.map(r => ({
        id: r.portalUserId || r.id,
        full_name: r.name,
        email: r.email || null,
        school_name: r.school || 'Rillcod Technologies',
        grade: r.klass || null,
        section_class: null,
        temp_password: r.password || null,
      }));
      const html = await buildBulkPrintHtml(
        holders,
        { ...cfg, fields },
        window.location.origin,
        {
          qrHint: 'Scan or type code at rillcod.com/result-check',
          preserveOrder: true,
          onProgress: (done, total) => {
            if (preview.closed) throw new Error('Print cancelled');
            preview.document.body.textContent = done < total
              ? `Preparing scan codes: ${done} of ${total}. Please keep this window open.`
              : 'Scan codes ready. Arranging your printable cards...';
          },
        },
      );
      openPrintWindow(html, preview);
    } catch (error) {
      if (preview.closed) return;
      preview.close();
      toast.error(friendlyActionError(error, 'Could not prepare the cards. Please try again.'));
    }
  }

  if (authLoading || (tab === 'people' && loading && rows.length === 0)) {
    return <div className="flex items-center justify-center h-[60vh]"><div className="w-10 h-10 border-4 border-violet-500 border-t-transparent rounded-full animate-spin" /></div>;
  }
  if (!isStaff) return <div className="p-8 text-center text-muted-foreground">Access denied.</div>;

  const activeCount = tab === 'people' ? peopleFiltered.length : regsFiltered.length;
  const totalCount = tab === 'people' ? rows.length : regs.length;

  function switchTab(nextTab: 'people' | 'registrations') {
    setTab(nextTab);
    setPage(1);
    setShowPw(false);
    if ((nextTab === 'registrations' && sortKey === 'type') || (nextTab === 'people' && ['account', 'batch'].includes(sortKey))) setSortKey('name');
    setSelectedRows(new Set());
    setFFamily('all');
  }

  return (
    <div className="space-y-5 p-1 pb-10 mobile-page-root">
      <PeopleTabs />
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">Records &amp; Family Directory</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Search by name, RC code, email, phone, parent, or sibling. Filters stay saved in the address bar when you open a record and come back.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
          <button disabled={tab === 'people' ? loading : regsLoading} onClick={() => void (tab === 'people' ? loadPeople() : loadRegistrations())} className="min-h-11 inline-flex items-center gap-1.5 px-3 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"><ArrowPathIcon className="w-4 h-4" /> Refresh</button>
          <button onClick={() => void printList(selectedVisibleRows.length ? selectedVisibleRows : undefined)} disabled={printing || activeCount === 0} className="min-h-11 inline-flex items-center gap-2 px-3 rounded-xl bg-primary text-primary-foreground disabled:opacity-40 text-sm font-medium"><PrinterIcon className="w-4 h-4" />{printing ? 'Preparing PDF…' : selectedVisibleRows.length ? `Print selected (${selectedVisibleRows.length})` : `Print results (${activeCount})`}</button>
          <button onClick={() => void printList(selectedVisibleRows.length ? selectedVisibleRows : undefined, 'save')} disabled={printing || activeCount === 0} className="min-h-11 inline-flex items-center gap-2 px-3 rounded-xl border border-border disabled:opacity-40 text-sm font-medium"><ArrowDownTrayIcon className="w-4 h-4" />Download PDF</button>
          {tab === 'registrations' && canViewCredentials && (
            <button onClick={() => printCards(selectedVisibleRows.length ? (selectedVisibleRows as Reg[]) : regsFiltered)} disabled={regsFiltered.length === 0} className="min-h-11 inline-flex items-center gap-1.5 px-3 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-xs font-black text-amber-800 dark:text-amber-200"><RectangleGroupIcon className="w-4 h-4" /> Print Cards</button>
          )}
          {tab === 'people' && (fType === 'Student' || fType === 'all') && (
            <Link
              href={`/dashboard/card-studio?tab=manage&type=student&view=roster${fSchool !== 'all' ? `&school=${encodeURIComponent(fSchool)}` : ''}`}
              className="min-h-11 inline-flex items-center gap-1.5 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-black text-emerald-700 dark:text-emerald-300"
            >
              <UserGroupIcon className="w-4 h-4" /> RC Roster Print
            </Link>
          )}
          <button onClick={exportCsv} disabled={activeCount === 0} className="min-h-11 inline-flex items-center gap-1.5 px-3 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-xs font-black text-primary-foreground shadow-lg"><ArrowDownTrayIcon className="w-4 h-4" /> CSV ({activeCount})</button>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex rounded-xl border border-border bg-card p-1">
        {(['people', 'registrations'] as const).map(t => (
          <button key={t} onClick={() => switchTab(t)} className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${tab === t ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'}`}>
            {t === 'people' ? 'People & Families' : 'Registrations & Logins'}
          </button>
        ))}
      </div>

      {/* Stat cards (click to filter) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {tab === 'people' ? (
          <>
            <StatCard label="All people" value={rows.length} active={fType === 'all' && fFamily === 'all'} onClick={() => { setFType('all'); setFFamily('all'); }} />
            {['Student', 'Parent', 'Teacher', 'Lead', 'Prospect'].filter(t => typeCounts[t]).map(t => (
              <StatCard key={t} label={t + 's'} value={typeCounts[t] ?? 0} active={fType === t} onClick={() => setFType(fType === t ? 'all' : t)} />
            ))}
          </>
        ) : (
          <>
            <StatCard label="All logins" value={regs.length} active={fAccount === 'all'} onClick={() => setFAccount('all')} />
            {['Active', 'Inactive'].map(a => (
              <StatCard key={a} label={a} value={acctCounts[a] ?? 0} active={fAccount === a} onClick={() => setFAccount(fAccount === a ? 'all' : a)} />
            ))}
            {['Bulk register', 'Single student'].filter(t => regs.some(r => r.source === t)).map(t => (
              <StatCard key={t} label={t} value={regs.filter(r => r.source === t).length} active={fSource === t} onClick={() => setFSource(fSource === t ? 'all' : t)} />
            ))}
          </>
        )}
      </div>

      {/* Smart Family & Claim Quick Filters */}
      {tab === 'people' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['all', `All (${rows.length})`],
            ['current_term', `This Term (${familyStats.currentTermStudents})`],
            ...(familyStats.oldTermStudents > 0 ? [['old_term', `Old Term Unconfirmed (${familyStats.oldTermStudents})`] as [FamilyFilter, string]] : []),
            ['linked', `Parent Linked (${familyStats.linkedStudents})`],
            ['unlinked', `Needs Parent Claim (${familyStats.unlinkedStudents})`],
            ['siblings', `Siblings 2+ (${familyStats.siblingRecords})`],
            ['qr_claim', `QR Claimed (${familyStats.qrClaims})`],
            ['consent_form', `Consent Form (${familyStats.consentForms})`],
          ] as Array<[FamilyFilter, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFFamily(fFamily === key ? 'all' : key)}
              className={`min-h-9 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                fFamily === key
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Filter bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="relative col-span-2 sm:col-span-3 lg:col-span-2">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Search records"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search name, RC-code, email, phone, parent or sibling…"
            className={INPUT + ' w-full pl-9'}
          />
        </div>
        <Select value={fSchool} onChange={setFSchool}><option value="all">All schools</option>{uniq(tab === 'people' ? rows : regs, 'school').map(s => <option key={s} value={s}>{s}</option>)}</Select>
        <Select value={fClass} onChange={setFClass}><option value="all">All classes / grades</option>{uniq(tab === 'people' ? rows : regs, 'klass').map(c => <option key={c} value={c}>{c}</option>)}</Select>
        {tab === 'people' ? (
          <>
            <Select value={fSource} onChange={setFSource}><option value="all">All sources</option>{uniq(rows, 'source').map(s => <option key={s} value={s}>{s}</option>)}</Select>
            <Select value={fStatus} onChange={setFStatus}><option value="all">All statuses</option>{uniq(rows, 'status').map(s => <option key={s} value={s}>{s}</option>)}</Select>
          </>
        ) : (
          <>
            <Select value={fSource} onChange={setFSource}><option value="all">All registration types</option>{uniq(regs, 'source').map(s => <option key={s} value={s}>{s}</option>)}</Select>
            <Select value={fBatch} onChange={setFBatch}><option value="all">All batches</option>{registrationBatches.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</Select>
            {canViewCredentials ? (
              <button onClick={() => setShowPw(v => !v)} className={INPUT + ' cursor-pointer text-left lg:col-span-2'}>{showPw ? 'Hide temporary passwords' : 'Reveal temporary passwords'}</button>
            ) : (
              <div className={INPUT + ' lg:col-span-2 text-muted-foreground'}>Credentials restricted to administrators</div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2">
        <label className="flex items-center gap-2 text-xs font-bold text-foreground">
          <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} disabled={activeRows.length === 0} className="accent-primary" />
          Select all filtered ({activeRows.length})
        </label>
        {selectedVisibleRows.length > 0 && <span className="text-xs text-primary font-black">{selectedVisibleRows.length} selected</span>}
        {selectedVisibleRows.length > 0 && <button onClick={() => setSelectedRows(new Set())} className="text-xs font-bold text-muted-foreground hover:text-foreground">Clear selection</button>}
        {hasActiveFilters && (
          <button onClick={clearAllFilters} className="text-xs font-bold text-primary hover:underline">
            Reset filters
          </button>
        )}
        <span className="ml-auto hidden text-[10px] text-muted-foreground sm:inline">Ctrl/Cmd + P prints selected rows, or all filtered rows when none are selected.</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Sort</span>
          <Select value={sortKey} onChange={setSortKey}>
            {(tab === 'people'
              ? ['registered', 'name', 'type', 'school', 'klass', 'source', 'status']
              : ['registered', 'name', 'school', 'klass', 'source', 'batch', 'status', 'account']
            ).map(k => <option key={k} value={k}>{SORT_LABELS[k as SortKey]}</option>)}
          </Select>
          <button onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')} className="px-3 py-2 rounded-xl border border-border bg-background text-xs font-black text-foreground">
            {sortDir === 'asc' ? 'Ascending' : 'Descending'}
          </button>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-background p-1">
          {(['table', 'cards'] as const).map(v => (
            <button key={v} onClick={() => setView(v)} className={`min-h-11 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest ${view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {v === 'table' ? 'Table' : 'Cards'}
            </button>
          ))}
        </div>
      </div>

      {err && tab === 'people' && <div className="px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">{err}</div>}
      {tab === 'registrations' && regsError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <div>
            <p className="text-sm font-black text-foreground">Registration records are temporarily unavailable</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Your data is safe. Retry the live register without leaving this page.</p>
          </div>
          <button onClick={() => void loadRegistrations()} disabled={regsLoading} className="rounded-xl bg-foreground px-4 py-2 text-xs font-black text-background disabled:opacity-50">
            {regsLoading ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {/* Datasheet */}
      {view === 'cards' ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleRows.map((row: any) => {
            const rc = row.rcCode || (row.portalUserId ? accessCardCodeForStudent(row.portalUserId) : null);
            return (
              <div key={`${tab}-${row.type ?? ''}-${row.id}`} className="rounded-2xl border border-border bg-card p-4 hover:border-primary/40 transition-colors flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input type="checkbox" checked={selectedRows.has(rowSelectionKey(row))} onChange={() => toggleRow(row)} className="mt-1 accent-primary shrink-0" aria-label={`Select ${row.name}`} />
                      <div className="min-w-0">
                        <p className="font-bold text-foreground break-words">{row.name || 'Unnamed'}</p>
                        <p className="text-xs text-muted-foreground break-all mt-0.5">{row.email || row.phone || '—'}</p>
                      </div>
                    </div>
                    {tab === 'people' ? (
                      <span className={`shrink-0 text-[9px] font-black px-2 py-0.5 rounded-full border ${TYPE_COLOR[row.type] ?? 'bg-muted text-foreground border-border'}`}>{row.type}</span>
                    ) : (
                      <span className={`shrink-0 text-[10px] font-black ${ACCT_COLOR[row.account] ?? 'text-muted-foreground'}`}>{row.account}</span>
                    )}
                  </div>

                  {/* RC Code + Family / Sibling Strip */}
                  {(rc || row.type === 'Student' || (row.type === 'Parent' && row.familyChildren?.length > 0)) && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {rc && (
                        <button
                          type="button"
                          onClick={() => void copy(rc, `${row.id}:rc`, `Copied ${rc}`)}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-black text-primary hover:bg-primary/20 transition-colors"
                          title="Tap to copy RC student number"
                        >
                          {rc}{copied === `${row.id}:rc` ? ' ✓' : ''}
                        </button>
                      )}
                      {tab === 'people' && row.type === 'Student' && row.sessionStatus === 'confirmed_current' && (
                        <span className="inline-flex items-center rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-800 dark:text-sky-200">
                          This Term
                        </span>
                      )}
                      {tab === 'people' && row.type === 'Student' && row.sessionStatus === 'carryover_unconfirmed' && (
                        <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                          Old Term
                        </span>
                      )}
                      {tab === 'people' && row.type === 'Student' && (
                        row.parentLinked ? (
                          <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            ✓ {row.parentName ? `Parent: ${row.parentName}` : 'Parent linked'}
                            {row.siblingCount > 0 ? ` · +${row.siblingCount} sibling${row.siblingCount !== 1 ? 's' : ''}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                            Needs parent claim
                          </span>
                        )
                      )}
                      {tab === 'people' && row.type === 'Parent' && Array.isArray(row.familyChildren) && row.familyChildren.length > 0 && (
                        <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {row.familyChildren.length} {row.familyChildren.length === 1 ? 'child' : 'siblings'}: {row.familyChildren.slice(0, 3).join(', ')}{row.familyChildren.length > 3 ? '…' : ''}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                    <div><p className="text-muted-foreground text-[10px] uppercase font-black">School</p><p className="text-foreground truncate">{row.school || '—'}</p></div>
                    <div><p className="text-muted-foreground text-[10px] uppercase font-black">Class / Grade</p><p className="text-foreground truncate">{row.klass || '—'}</p></div>
                    {tab === 'registrations' ? (
                      <>
                        <div><p className="text-muted-foreground text-[10px] uppercase font-black">Type</p><p className="text-foreground truncate">{row.source || '—'}</p></div>
                        <div><p className="text-muted-foreground text-[10px] uppercase font-black">Batch</p><p className="text-foreground truncate">{row.batchName || '—'}</p></div>
                      </>
                    ) : (
                      <>
                        <div><p className="text-muted-foreground text-[10px] uppercase font-black">Source</p><p className="text-foreground truncate">{row.source || '—'}</p></div>
                        <div><p className="text-muted-foreground text-[10px] uppercase font-black">Registered</p><p className="text-foreground truncate">{fmtDate(row.registered)}</p></div>
                      </>
                    )}
                  </div>

                  {tab === 'registrations' && canViewCredentials && (
                    <div className="mt-3 rounded-xl border border-border bg-background p-3">
                      <p className="text-[10px] uppercase font-black text-muted-foreground">Temporary password</p>
                      <button
                        onClick={() => showPw && copy(row.password, row.id + 'cp', 'Password copied')}
                        disabled={!showPw || !row.password}
                        className="font-mono text-amber-700 dark:text-amber-300 text-sm hover:text-amber-800 dark:hover:text-amber-200 disabled:cursor-default"
                      >
                        {showPw ? (row.password || '—') : '••••••'}{copied === row.id + 'cp' && ' ✓'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-border/60">
                  {tab === 'people' ? (
                    <>
                      <button type="button" onClick={() => setInspectRow(row)} className="min-h-10 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[10px] font-black uppercase tracking-widest">
                        Details
                      </button>
                      <button type="button" onClick={() => router.push(row.href)} className="min-h-10 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-[10px] font-black uppercase tracking-widest">
                        Open
                      </button>
                      {row.type === 'Student' && (
                        <>
                          <button
                            onClick={() => router.push(`/dashboard/reports/builder?student=${encodeURIComponent(row.id)}`)}
                            className="min-h-10 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-[10px] font-black uppercase tracking-widest"
                          >
                            Write Report
                          </button>
                          {rc && (
                            <button
                              onClick={() => window.open(`/result-check/${encodeURIComponent(rc)}?via=qr`, '_blank', 'noopener,noreferrer')}
                              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-primary/30 text-primary hover:bg-primary/10 text-[10px] font-black uppercase tracking-widest"
                            >
                              Result Card
                            </button>
                          )}
                          {rc && !row.parentLinked && (
                            <button
                              onClick={() => void copy(`${window.location.origin}/parent-claim?code=${encodeURIComponent(rc)}`, `${row.id}:claim`, 'Copied parent claim link')}
                              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 text-[10px] font-black uppercase tracking-widest"
                            >
                              Copy Claim Link
                            </button>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <button onClick={() => copy(row.email, row.id + 'ce', 'Email copied')} className="min-h-10 px-3 py-1.5 rounded-lg border border-border text-foreground text-[10px] font-black uppercase tracking-widest">Copy Email</button>
                      {canViewCredentials && showPw && row.password && <button onClick={() => copy(row.password, row.id + 'cp2', 'Password copied')} className="min-h-10 px-3 py-1.5 rounded-lg border border-border text-foreground text-[10px] font-black uppercase tracking-widest">Copy Password</button>}
                      {row.portalUserId && (
                        <button onClick={() => window.open(resultCheckHref(row), '_blank', 'noopener,noreferrer')} className="min-h-10 px-3 py-1.5 rounded-lg border border-primary/30 text-primary text-[10px] font-black uppercase tracking-widest">Result Card</button>
                      )}
                      {canViewCredentials && <button onClick={() => printCards([row])} className="min-h-10 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-black uppercase tracking-widest">Print Card</button>}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {activeCount === 0 && !regsLoading && !regsError && <div className="sm:col-span-2 xl:col-span-3 px-3 py-12 text-center text-muted-foreground text-sm">No records match your filters.</div>}
          {tab === 'registrations' && regsLoading && <div className="sm:col-span-2 xl:col-span-3 px-3 py-12 text-center text-muted-foreground text-sm">Loading registration records…</div>}
        </div>
      ) : (
        <div className="border border-border rounded-2xl overflow-hidden bg-card">
          <div className="overflow-auto max-h-[64vh]">
            {tab === 'people' ? (
              <table className="w-full text-sm min-w-[960px]">
                <thead className="sticky top-0 z-10 bg-muted text-[10px] uppercase tracking-widest text-muted-foreground shadow-sm">
                  <tr>
                    <th className="px-3 py-3"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} className="accent-primary" aria-label="Select all filtered records" /></th>
                    {['Name', 'Type', 'RC Code', 'Parent / Family', 'Email / Phone', 'School', 'Class / Grade', 'Source', 'Actions'].map(h => (
                      <th key={h} className="text-left font-black px-3 py-3 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(visibleRows as Rec[]).map(r => (
                    <tr key={`${r.type}-${r.id}`} onClick={() => router.push(r.href)} className="border-t border-border even:bg-muted/30 hover:bg-primary/5 cursor-pointer transition-colors">
                      <td className="px-3 py-2.5"><input type="checkbox" checked={selectedRows.has(rowSelectionKey(r))} onChange={() => toggleRow(r)} onClick={(e) => e.stopPropagation()} className="accent-primary" aria-label={`Select ${r.name}`} /></td>
                      <td className="px-3 py-2.5 font-bold text-foreground whitespace-nowrap">{r.name}</td>
                      <td className="px-3 py-2.5"><span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${TYPE_COLOR[r.type] ?? 'bg-muted text-foreground border-border'}`}>{r.type}</span></td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-xs" onClick={(e) => e.stopPropagation()}>
                        {r.rcCode ? (
                          <button type="button" onClick={() => void copy(r.rcCode, `${r.id}:trc`, `Copied ${r.rcCode}`)} className="text-primary font-bold hover:underline">
                            {r.rcCode}
                          </button>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                        {r.type === 'Student' ? (
                          r.parentLinked ? (
                            <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                              {r.parentName || 'Linked'}{r.siblingCount ? ` (+${r.siblingCount})` : ''}
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-300 font-semibold">Unlinked</span>
                          )
                        ) : r.type === 'Parent' && r.familyChildren?.length ? (
                          <span className="text-foreground">{r.familyChildren.slice(0, 2).join(', ')}{r.familyChildren.length > 2 ? ` +${r.familyChildren.length - 2}` : ''}</span>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap text-xs">{r.email || r.phone || '—'}</td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.school || '—'}</td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.klass || '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap"><span className="text-[10px] font-bold text-muted-foreground">{r.source}</span></td>
                      <td className="px-3 py-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => setInspectRow(r)} className="text-[10px] font-black uppercase tracking-wider text-primary hover:underline">Details</button>
                          <button type="button" onClick={() => router.push(r.href)} className="text-[10px] font-black uppercase tracking-wider text-foreground hover:underline">Open</button>
                          {r.type === 'Student' && (
                            <button type="button" onClick={() => router.push(`/dashboard/reports/builder?student=${encodeURIComponent(r.id)}`)} className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 hover:underline">Report</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {peopleFiltered.length === 0 && <tr><td colSpan={10} className="px-3 py-12 text-center text-muted-foreground text-sm">No records match your filters.</td></tr>}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm min-w-[1020px]">
                <thead className="sticky top-0 z-10 bg-muted text-[10px] uppercase tracking-widest text-muted-foreground shadow-sm">
                  <tr>
                    <th className="px-3 py-3"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} className="accent-primary" aria-label="Select all filtered registrations" /></th>
                    {['Name', 'RC Code', 'Login Email', ...(canViewCredentials ? ['Password'] : []), 'Grade', 'School', 'Batch', 'Account', 'Registered', 'Actions'].map(h => (
                      <th key={h} className="text-left font-black px-3 py-3 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(visibleRows as Reg[]).map(r => {
                    const rc = r.rcCode || (r.portalUserId ? accessCardCodeForStudent(r.portalUserId) : null);
                    return (
                      <tr key={r.id} className="border-t border-border even:bg-muted/30 hover:bg-primary/5 transition-colors">
                        <td className="px-3 py-2.5"><input type="checkbox" checked={selectedRows.has(rowSelectionKey(r))} onChange={() => toggleRow(r)} className="accent-primary" aria-label={`Select ${r.name}`} /></td>
                        <td className="px-3 py-2.5 font-bold text-foreground whitespace-nowrap">{r.name}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-xs">
                          {rc ? (
                            <button type="button" onClick={() => void copy(rc, `${r.id}:rrc`, `Copied ${rc}`)} className="text-primary font-bold hover:underline">{rc}</button>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap"><button onClick={() => copy(r.email, r.id + 'e', 'Email copied')} className="hover:text-foreground" title="Copy email">{r.email || '—'}{copied === r.id + 'e' && ' ✓'}</button></td>
                        {canViewCredentials && (
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono"><button onClick={() => showPw && copy(r.password, r.id + 'p', 'Password copied')} disabled={!showPw || !r.password} className="text-amber-700 dark:text-amber-300 hover:text-amber-800 dark:hover:text-amber-200 disabled:cursor-default" title={showPw ? 'Copy temporary password' : 'Reveal passwords to enable copying'}>{showPw ? (r.password || '—') : '••••••'}{copied === r.id + 'p' && ' ✓'}</button></td>
                        )}
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.klass || '—'}</td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.school || '—'}</td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.batchName || '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap"><span className={`text-[10px] font-black ${ACCT_COLOR[r.account] ?? 'text-muted-foreground'}`}>{r.account}</span></td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{r.registered ? new Date(r.registered).toLocaleDateString('en-GB') : '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {r.portalUserId ? (
                            <div className="flex items-center gap-2">
                              <button onClick={() => window.open(resultCheckHref(rowForReg(r)), '_blank', 'noopener,noreferrer')} className="text-[10px] font-black uppercase tracking-widest text-primary hover:text-primary/80">
                                Result
                              </button>
                              {canViewCredentials && (
                                <button onClick={() => printCards([r])} className="text-[10px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-300 hover:underline">
                                  Card
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] font-bold text-muted-foreground">No live account</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {regsFiltered.length === 0 && <tr><td colSpan={12} className="px-3 py-12 text-center text-muted-foreground text-sm">{regsError ? 'Use Retry above to load registration records.' : regsLoading || !regsLoaded ? 'Loading registration records…' : 'No registrations match your filters.'}</td></tr>}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-40">Previous</button>
          <span role="status" className="text-sm">Page {currentPage} of {pageCount}</span>
          <button disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-40">Next</button>
        </div>
      )}
      <p className="text-[10px] text-muted-foreground px-1">
        Showing <span className="text-foreground font-bold">{visibleRows.length}</span> of {activeCount} filtered ({totalCount} total) {tab === 'people' ? 'records' : 'registrations'} ·
        {tab === 'people' ? ' tap any RC code to copy ·' : canViewCredentials ? ' reveal credentials before copying ·' : ' credential secrets are restricted ·'} live data, no stale copies.
      </p>

      {/* Quick-Inspect Record Detail Drawer */}
      {inspectRow && (() => {
        const rc = inspectRow.rcCode || (inspectRow.portalUserId ? accessCardCodeForStudent(inspectRow.portalUserId) : null);
        const waDigits = String(inspectRow.phone || '').replace(/[^\d]/g, '');
        const waHref = waDigits ? `https://wa.me/${waDigits.startsWith('0') ? `234${waDigits.slice(1)}` : waDigits}` : null;
        const copySummary = () => {
          const lines = [
            `${inspectRow.name || 'Record'} (${inspectRow.type || 'Student'})`,
            rc ? `RC Code: ${rc}` : null,
            inspectRow.school ? `School: ${inspectRow.school}` : null,
            inspectRow.klass ? `Class / Grade: ${inspectRow.klass}` : null,
            inspectRow.email ? `Email: ${inspectRow.email}` : null,
            inspectRow.phone ? `Phone: ${inspectRow.phone}` : null,
            inspectRow.parentName ? `Parent: ${inspectRow.parentName}` : null,
          ].filter(Boolean).join('\n');
          void copy(lines, `${inspectRow.id}:summary`, 'Record summary copied');
        };
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4" onClick={() => setInspectRow(null)}>
            <div
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border bg-muted/20">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-black text-foreground truncate">{inspectRow.name || 'Unnamed'}</h3>
                    {inspectRow.type && (
                      <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${TYPE_COLOR[inspectRow.type] ?? 'bg-muted text-foreground border-border'}`}>
                        {inspectRow.type}
                      </span>
                    )}
                    {inspectRow.sessionStatus === 'confirmed_current' && (
                      <span className="text-[9px] font-black px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200">
                        This Term
                      </span>
                    )}
                    {inspectRow.sessionStatus === 'carryover_unconfirmed' && (
                      <span className="text-[9px] font-black px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200">
                        Old Term
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {inspectRow.school || 'No school'} · {inspectRow.klass || 'No class'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectRow(null)}
                  aria-label="Close record details"
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                {/* Identity & Contact Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">RC Access Code</p>
                    {rc ? (
                      <button
                        type="button"
                        onClick={() => void copy(rc, `${inspectRow.id}:drc`, `Copied ${rc}`)}
                        className="font-mono text-sm font-black text-primary hover:underline"
                      >
                        {rc} {copied === `${inspectRow.id}:drc` ? '✓' : '· Tap to copy'}
                      </button>
                    ) : <p className="text-muted-foreground">—</p>}
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Status &amp; Source</p>
                    <p className="font-bold text-foreground capitalize">
                      {inspectRow.status || 'Active'} · <span className="text-muted-foreground font-semibold">{inspectRow.source || 'Portal'}</span>
                    </p>
                    <p className="text-[10px] text-muted-foreground">Registered: {fmtDate(inspectRow.registered)}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Email</p>
                    {inspectRow.email ? (
                      <button
                        type="button"
                        onClick={() => void copy(inspectRow.email, `${inspectRow.id}:dem`, 'Email copied')}
                        className="font-semibold text-foreground hover:text-primary break-all text-left"
                      >
                        {inspectRow.email} {copied === `${inspectRow.id}:dem` ? '✓' : ''}
                      </button>
                    ) : <p className="text-muted-foreground">—</p>}
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Phone / WhatsApp</p>
                    {inspectRow.phone ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <a href={`tel:${inspectRow.phone}`} className="font-bold text-foreground hover:text-primary">{inspectRow.phone}</a>
                        {waHref && (
                          <a href={waHref} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-black text-[10px] hover:bg-emerald-500/25">
                            WhatsApp
                          </a>
                        )}
                      </div>
                    ) : <p className="text-muted-foreground">—</p>}
                  </div>
                </div>

                {/* Family / Sibling Section */}
                {(inspectRow.type === 'Student' || (inspectRow.type === 'Parent' && inspectRow.familyChildren?.length > 0)) && (
                  <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-1.5">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Family &amp; Parent Link</p>
                    {inspectRow.type === 'Student' ? (
                      inspectRow.parentLinked ? (
                        <p className="text-emerald-700 dark:text-emerald-300 font-bold">
                          ✓ Linked to {inspectRow.parentName || 'Parent'}
                          {inspectRow.siblingCount > 0 ? ` · ${inspectRow.siblingCount} linked sibling${inspectRow.siblingCount === 1 ? '' : 's'}` : ''}
                        </p>
                      ) : (
                        <p className="text-amber-800 dark:text-amber-300 font-bold">
                          Not yet linked to a parent portal — share the Parent Claim link below.
                        </p>
                      )
                    ) : (
                      <p className="text-foreground font-bold">
                        Linked children ({inspectRow.familyChildren.length}): {inspectRow.familyChildren.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => { const h = inspectRow.href; setInspectRow(null); router.push(h); }}
                  className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-[11px] font-black uppercase tracking-wider"
                >
                  Open Profile
                </button>
                {profile?.role === 'admin' && [
                  ...(inspectRow.type === 'Student' ? [['Send login', '/dashboard/students/resend-credentials']] : []),
                  ...(['Student', 'Teacher', 'Parent', 'School'].includes(inspectRow.type) ? [['Account', '/dashboard/users']] : []),
                ].map(([label, page]) => (
                  <Link key={page} href={`${page}?search=${encodeURIComponent(inspectRow.email || inspectRow.name)}`} className="px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-[11px] font-black uppercase tracking-wider">{label}</Link>
                ))}
                {inspectRow.type === 'Student' && (
                  <button
                    type="button"
                    onClick={() => { const sid = inspectRow.id; setInspectRow(null); router.push(`/dashboard/reports/builder?student=${encodeURIComponent(sid)}`); }}
                    className="px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-[11px] font-black uppercase tracking-wider"
                  >
                    Write Report
                  </button>
                )}
                {rc && (
                  <button
                    type="button"
                    onClick={() => window.open(`/result-check/${encodeURIComponent(rc)}?via=qr`, '_blank', 'noopener,noreferrer')}
                    className="px-3 py-2 rounded-xl border border-primary/30 bg-primary/10 text-primary text-[11px] font-black uppercase tracking-wider"
                  >
                    Result Card
                  </button>
                )}
                {rc && inspectRow.type === 'Student' && !inspectRow.parentLinked && (
                  <button
                    type="button"
                    onClick={() => void copy(`${window.location.origin}/parent-claim?code=${encodeURIComponent(rc)}`, `${inspectRow.id}:dclaim`, 'Copied parent claim link')}
                    className="px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-[11px] font-black uppercase tracking-wider"
                  >
                    Copy Claim Link
                  </button>
                )}
                <button
                  type="button"
                  onClick={copySummary}
                  className="ml-auto px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] font-bold"
                >
                  Copy Details
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function rowForReg(r: Reg): Reg {
  return r;
}
