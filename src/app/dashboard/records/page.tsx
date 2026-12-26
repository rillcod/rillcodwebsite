'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { roleHasCapability } from '@/lib/auth/capabilities';

import Link from 'next/link';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { toast } from 'sonner';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { cardPreviewPage } from '@/lib/cards/preview-page';
import { accessCardCodeForStudent } from '@/lib/access-card-code';
import { PeopleList, PeopleTools, type PeopleFilter } from '@/components/people/PeopleList';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import type { ListStudent } from '@/lib/classes/class-list';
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

const ACTION = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40';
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
const SORTS = [
  { value: 'registered:desc', label: 'Newest first' }, { value: 'registered:asc', label: 'Oldest first' },
  { value: 'name:asc', label: 'Name, A to Z' }, { value: 'school:asc', label: 'School' }, { value: 'klass:asc', label: 'Class' },
  { value: 'type:asc', label: 'Type' }, { value: 'status:asc', label: 'Status' }, { value: 'batch:asc', label: 'Batch' }, { value: 'account:asc', label: 'Account' },
];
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

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Every word typed is somewhere on the record, in any order. A phone or code also matches without its spaces. */
function matches(values: Array<string | null | undefined>, typed: string): boolean {
  const all = plain(values.filter(Boolean).join(' | '));
  const tight = normCompact(typed);
  return plain(typed).split(/\s+/).every((word) => all.includes(word)) || (tight.length >= 4 && values.some((value) => normCompact(value).includes(tight)));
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
    const qs = params.toString();
    const targetUrl = `/dashboard/records${qs ? `?${qs}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, '', targetUrl);
    }
  }, [tab, q, fType, fSchool, fClass, fSource, fStatus, fFamily]);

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
    const mq = !s || matches([r.name, r.email, r.phone, r.rcCode, r.school, r.klass, r.parentName, r.parentEmail, ...(r.siblingNames ?? []), ...(r.familyChildren ?? [])], s);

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
    const rc = r.rcCode || (r.portalUserId ? accessCardCodeForStudent(r.portalUserId) : '');
    const mq = !s || matches([r.name, r.email, rc, r.school, r.klass, r.batchName], s);
    return mq && (fSchool === 'all' || r.school === fSchool) && (fClass === 'all' || r.klass === fClass)
      && (fSource === 'all' || r.source === fSource) && (fBatch === 'all' || r.batchId === fBatch)
      && (fAccount === 'all' || r.account === fAccount);
  }).sort(compareRows), [regs, q, fSchool, fClass, fSource, fBatch, fAccount, compareRows]);

  const activeRows: Array<Rec | Reg> = tab === 'people' ? peopleFiltered : regsFiltered;
  const { visibleRecords: visibleRows, currentPage, pageCount } = cardPreviewPage(activeRows, page);
  useEffect(() => { setPage(1); }, [activeRows]);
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

  const choices = (list: string[]) => list.map((value) => ({ value, label: value }));
  const from: any[] = tab === 'people' ? rows : regs;
  const familyChoices: Array<[FamilyFilter, string, number]> = [
    ['current_term', 'In class this term', familyStats.currentTermStudents], ['old_term', 'Not confirmed this term', familyStats.oldTermStudents],
    ['linked', 'Parent linked', familyStats.linkedStudents], ['unlinked', 'No parent linked', familyStats.unlinkedStudents],
    ['siblings', 'Has brothers or sisters', familyStats.siblingRecords], ['qr_claim', 'Parent joined by code', familyStats.qrClaims], ['consent_form', 'From a consent form', familyStats.consentForms],
  ];
  const filters: PeopleFilter[] = [
    { key: 'school', label: 'School', value: fSchool, choices: choices(uniq(from, 'school')), onChange: setFSchool },
    { key: 'class', label: 'Class', value: fClass, choices: choices(uniq(from, 'klass').sort(compareClassNames)), onChange: setFClass },
    ...(tab === 'people' ? [
      { key: 'family', label: 'Term and family', value: fFamily, choices: familyChoices.filter(([key, , n]) => n > 0 || key === fFamily).map(([value, label, n]) => ({ value, label: `${label} (${n})` })), onChange: (value: string) => setFFamily(value as FamilyFilter) },
      { key: 'source', label: 'Where they came from', value: fSource, choices: choices(uniq(rows, 'source')), onChange: setFSource },
      { key: 'status', label: 'Status', value: fStatus, choices: choices(uniq(rows, 'status')), onChange: setFStatus },
    ] : [
      { key: 'account', label: 'Account', value: fAccount, choices: Object.keys(acctCounts).map((value) => ({ value, label: `${value} (${acctCounts[value]})` })), onChange: setFAccount },
      { key: 'source', label: 'How it was made', value: fSource, choices: choices(uniq(regs, 'source')), onChange: setFSource },
      { key: 'batch', label: 'Batch', value: fBatch, choices: registrationBatches.map((batch) => ({ value: batch.id, label: batch.label })), onChange: setFBatch },
    ]),
  ];

  function exportCsv() {
    // Standard exports never include reusable login secrets.
    const head = ['Name', 'RC Code', 'Email', 'Grade', 'School', 'Registration Type', 'Batch', 'Status', 'Account', 'Registered'];
    const lines = regsFiltered.map(r => [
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
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${tab}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  const [listOpen, setListOpen] = useState(false);
  /** Everyone chosen, or everyone on the screen, for the shared list window. */
  const listPeople = (): ListStudent[] => ((selectedVisibleRows.length ? selectedVisibleRows : peopleFiltered) as Rec[]).map((r) => ({
    id: r.id, full_name: r.name, kind: r.type, rc: r.rcCode || null, email: r.email || null, contact: r.phone || r.email || null,
    school_name: r.school || null, class_name: r.klass || null, programme: r.program || null, status: r.status || null, registered: r.registered ? fmtDate(r.registered) : null,
    parent_name: r.parentName ?? null, parent_email: r.parentEmail ?? null,
    family: r.type === 'Student' ? (r.parentLinked ? r.parentName || 'Parent linked' : 'No parent linked')
      : r.type === 'Parent' && r.familyChildren?.length ? r.familyChildren.join(', ') : null,
  }));

  async function printList(explicitRows?: Array<Rec | Reg>, mode: 'print' | 'save' = 'print') {
    if (tab === 'people') { if (activeRows.length) setListOpen(true); return; }
    const data = (explicitRows ?? regsFiltered) as Reg[];
    const includeCredentials = canViewCredentials && showPw;
    if (!data.length || printing) return;
    const preview = mode === 'print' ? window.open('', '_blank') : null;
    if (mode === 'print' && !preview) {
      toast.error('Your browser blocked the print window. Allow pop-ups or use Download PDF.');
      return;
    }
    if (preview) preview.document.body.textContent = 'Preparing your records PDF...';
    setPrinting(true);
    try {
      const title = includeCredentials ? 'Registration Credentials' : 'Registration Records';
      const columns = includeCredentials
        ? ['#', 'Name', 'RC Code', 'Login email', 'Password', 'Grade', 'School', 'Batch', 'Status', 'Account', 'Registered']
        : ['#', 'Name', 'RC Code', 'Login email', 'Grade', 'School', 'Batch', 'Status', 'Account', 'Registered'];
      const pdfRows = data.map((row, index) => {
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
      {listOpen && (
        <ClassListMaker
          people={listPeople()}
          start={{ title: fType === 'all' ? 'People' : `${fType}s`, columns: ['name', 'kind', 'rc', 'contact', 'school', 'class', 'family'], sort: 'screen', group: 'none' }}
          session={fSchool !== 'all' ? fSchool : ''}
          onClose={() => setListOpen(false)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tab === 'people' ? 'People' : 'Registrations'}</h1>
          <p className="text-sm text-muted-foreground">{tab === 'people' ? 'Learners, parents and teachers. Tap a name to see everything and act on it.' : 'Every login made here, with the batch it came from.'}</p>
        </div>
        <div role="group" aria-label="What to show" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1">
          {([['people', 'People'], ['registrations', 'Registrations']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => switchTab(key)} className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${tab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>{label}</button>
          ))}
        </div>
      </div>

      <PeopleTools
        search={q} onSearch={setQ}
        kinds={tab === 'people' ? typeCounts : {}} kind={tab === 'people' ? fType : 'all'} total={totalCount} onKind={(kind) => setFType(fType === kind ? 'all' : kind)}
        filters={filters}
        sort={`${sortKey}:${sortDir}`} sorts={SORTS.filter((choice) => tab === 'registrations' || !/^(batch|account)/.test(choice.value)).filter((choice) => tab === 'people' || !choice.value.startsWith('type'))}
        onSort={(value) => { const [key, dir] = value.split(':'); setSortKey(key as SortKey); setSortDir(dir as 'asc' | 'desc'); }}
        onClear={clearAllFilters}
        onPrint={() => void printList(selectedVisibleRows.length ? selectedVisibleRows : undefined)}
        printing={printing ? 'Preparing…' : selectedVisibleRows.length ? `Print ${selectedVisibleRows.length} picked` : 'Print a list'}
        count={printing ? 0 : activeCount}
        onRefresh={() => void (tab === 'people' ? loadPeople() : loadRegistrations())} busy={tab === 'people' ? loading : regsLoading}
        more={tab === 'registrations' ? (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            {canViewCredentials && <button type="button" aria-pressed={showPw} onClick={() => setShowPw((v) => !v)} className={ACTION}>{showPw ? 'Hide passwords' : 'Show passwords'}</button>}
            {canViewCredentials && <button type="button" disabled={!regsFiltered.length} onClick={() => void printCards(selectedVisibleRows.length ? (selectedVisibleRows as Reg[]) : regsFiltered)} className={ACTION}>Print login cards</button>}
            <button type="button" disabled={printing || !activeCount} onClick={() => void printList(selectedVisibleRows.length ? selectedVisibleRows : undefined, 'save')} className={ACTION}>Download PDF</button>
            <button type="button" disabled={!activeCount} onClick={exportCsv} className={ACTION}>Excel</button>
          </div>
        ) : undefined}
      />

      {selectedVisibleRows.length > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-x-4 rounded-xl border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-foreground">
          <span className="py-3">{selectedVisibleRows.length} picked</span>
          <button type="button" onClick={() => setSelectedRows(new Set())} className="min-h-11 text-primary hover:underline">Clear</button>
        </p>
      )}
      {((tab === 'people' && err) || (tab === 'registrations' && regsError)) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          <span>{tab === 'people' ? err : regsError}</span>
          <button type="button" onClick={() => void (tab === 'people' ? loadPeople() : loadRegistrations())} className={ACTION}>Try again</button>
        </div>
      )}

      {tab === 'people' ? (
        <PeopleList
          rows={visibleRows as Rec[]} total={activeCount}
          picked={(row) => selectedRows.has(rowSelectionKey(row as Rec))} onPick={(row) => toggleRow(row as Rec)}
          allPicked={allVisibleSelected} onPickAll={toggleAllVisible}
          onOpen={setInspectRow} onCopy={(row) => void copy(row.rcCode, `${row.id}:rc`, `Copied ${row.rcCode}`)} copied={copied}
          empty={loading ? 'Loading people…' : err ? 'The list could not be loaded.' : 'Nobody matches. Try fewer letters, or clear the filters.'}
        />
      ) : (
        <section aria-label="Registrations" className="overflow-hidden rounded-2xl border border-border bg-card">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-border bg-muted/40 px-3 text-sm font-semibold text-foreground sm:px-4">
            <input type="checkbox" className="h-5 w-5 accent-primary" checked={allVisibleSelected} disabled={!activeRows.length} onChange={toggleAllVisible} /> Pick all {activeCount}
          </label>
          {!regsFiltered.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{regsLoading || (!regsLoaded && !regsError) ? 'Loading registrations…' : regsError ? 'Registration records could not be loaded.' : 'Nothing matches.'}</p> : (
            <ul className="divide-y divide-border">
              {(visibleRows as Reg[]).map((r) => {
                const rc = r.rcCode || (r.portalUserId ? accessCardCodeForStudent(r.portalUserId) : null);
                return (
                  <li key={r.id} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                    <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-primary" checked={selectedRows.has(rowSelectionKey(r))} onChange={() => toggleRow(r)} aria-label={`Pick ${r.name}`} />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="flex flex-wrap items-center gap-x-2"><span className="break-words text-base font-bold text-foreground">{r.name}</span><span className={`font-semibold ${ACCT_COLOR[r.account] ?? 'text-muted-foreground'}`}>{r.account}</span></p>
                      <p className="break-words text-muted-foreground">{[r.klass, r.school, r.batchName, r.registered ? fmtDate(r.registered) : ''].filter(Boolean).join(' · ')}</p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {r.email && <button type="button" onClick={() => void copy(r.email, r.id + 'e', 'Email copied')} className={`${ACTION} max-w-full break-all`}>{copied === r.id + 'e' ? 'Copied' : r.email}</button>}
                        {canViewCredentials && showPw && r.password && <button type="button" onClick={() => void copy(r.password, r.id + 'p', 'Password copied')} className={`${ACTION} font-mono`}>{copied === r.id + 'p' ? 'Copied' : r.password}</button>}
                        {rc && <button type="button" onClick={() => void copy(rc, `${r.id}:rrc`, `Copied ${rc}`)} className={`${ACTION} font-mono`}>{copied === `${r.id}:rrc` ? 'Copied' : rc}</button>}
                        {r.portalUserId ? <>
                          <button type="button" onClick={() => window.open(resultCheckHref(r), '_blank', 'noopener,noreferrer')} className={ACTION}>Result</button>
                          {canViewCredentials && <button type="button" onClick={() => void printCards([r])} className={ACTION}>Print card</button>}
                        </> : <span className="self-center text-muted-foreground">No live account</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-40">Previous</button>
          <span role="status" className="text-sm">Page {currentPage} of {pageCount}</span>
          <button disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-40">Next</button>
        </div>
      )}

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
                    <h3 className="text-base font-semibold text-foreground truncate">{inspectRow.name || 'Unnamed'}</h3>
                    {inspectRow.type && (
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${TYPE_COLOR[inspectRow.type] ?? 'bg-muted text-foreground border-border'}`}>
                        {inspectRow.type}
                      </span>
                    )}
                    {inspectRow.sessionStatus === 'confirmed_current' && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200">
                        In class this term
                      </span>
                    )}
                    {inspectRow.sessionStatus === 'carryover_unconfirmed' && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200">
                        Not confirmed this term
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
                  className="min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto text-sm">
                {/* Identity & Contact Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">Card code</p>
                    {rc ? (
                      <button
                        type="button"
                        onClick={() => void copy(rc, `${inspectRow.id}:drc`, `Copied ${rc}`)}
                        className="font-mono text-sm font-semibold text-primary hover:underline"
                      >
                        {rc} {copied === `${inspectRow.id}:drc` ? '✓' : '· Tap to copy'}
                      </button>
                    ) : <p className="text-muted-foreground">—</p>}
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">Status</p>
                    <p className="font-bold text-foreground capitalize">
                      {inspectRow.status || 'Active'} · <span className="text-muted-foreground font-semibold">{inspectRow.source || 'Portal'}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">Registered: {fmtDate(inspectRow.registered)}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3 space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">Email</p>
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
                    <p className="text-xs font-semibold text-muted-foreground">Phone / WhatsApp</p>
                    {inspectRow.phone ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <a href={`tel:${inspectRow.phone}`} className="font-bold text-foreground hover:text-primary">{inspectRow.phone}</a>
                        {waHref && (
                          <a href={waHref} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold text-xs hover:bg-emerald-500/25">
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
                    <p className="text-xs font-semibold text-muted-foreground">Family</p>
                    {inspectRow.type === 'Student' ? (
                      inspectRow.parentLinked ? (
                        <p className="text-emerald-700 dark:text-emerald-300 font-bold">
                          ✓ Linked to {inspectRow.parentName || 'Parent'}
                          {inspectRow.siblingCount > 0 ? ` · ${inspectRow.siblingCount} linked sibling${inspectRow.siblingCount === 1 ? '' : 's'}` : ''}
                        </p>
                      ) : (
                        <p className="text-amber-800 dark:text-amber-300 font-bold">
                          No parent yet. Send the parent link below.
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
                  className="min-h-11 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold"
                >
                  Open record
                </button>
                {profile?.role === 'admin' && [
                  ...(inspectRow.type === 'Student' ? [['Send login', '/dashboard/students/resend-credentials']] : []),
                  ...(['Student', 'Teacher', 'Parent', 'School'].includes(inspectRow.type) ? [['Account', '/dashboard/users']] : []),
                ].map(([label, page]) => (
                  <Link key={page} href={`${page}?search=${encodeURIComponent(inspectRow.email || inspectRow.name)}`} className="min-h-11 inline-flex items-center px-3 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-sm font-semibold">{label}</Link>
                ))}
                {inspectRow.type === 'Student' && (
                  <button
                    type="button"
                    onClick={() => { const sid = inspectRow.id; setInspectRow(null); router.push(`/dashboard/reports/builder?student=${encodeURIComponent(sid)}`); }}
                    className="min-h-11 inline-flex items-center px-3 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-sm font-semibold"
                  >
                    Write report
                  </button>
                )}
                {rc && (
                  <button
                    type="button"
                    onClick={() => window.open(`/result-check/${encodeURIComponent(rc)}?via=qr`, '_blank', 'noopener,noreferrer')}
                    className="min-h-11 inline-flex items-center px-3 rounded-xl border border-primary/30 bg-primary/10 text-primary text-sm font-semibold"
                  >
                    Result
                  </button>
                )}
                {rc && inspectRow.type === 'Student' && !inspectRow.parentLinked && (
                  <button
                    type="button"
                    onClick={() => void copy(`${window.location.origin}/parent-claim?code=${encodeURIComponent(rc)}`, `${inspectRow.id}:dclaim`, 'Copied parent claim link')}
                    className="min-h-11 inline-flex items-center px-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-sm font-semibold"
                  >
                    Copy parent link
                  </button>
                )}
                <button
                  type="button"
                  onClick={copySummary}
                  className="ml-auto min-h-11 inline-flex items-center px-3 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-sm font-bold"
                >
                  Copy details
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

