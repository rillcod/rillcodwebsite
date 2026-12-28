'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PlusIcon } from '@/lib/icons';
import { classifyBillingSection, extractParentGrade, nextSequentialReceiptNo, normalizeCollectionClass } from '@/lib/billing/class-grouping';
import { registerRole } from '@/lib/billing/doc-coverage';
import { inSection, readRegister } from '@/lib/billing/document-set';
import { listMessage, listPages, listWorkbook, type ListExport } from '@/lib/billing/list-export';
import { downloadStructuredDocx, downloadStructuredPdf } from '@/lib/billing/office-export';
import { buildStatementHtml, sortStatementRows, type ManualSheetEntry, type SheetBankAccount, type StatementSection, type StatementSort, type StatementTerm } from '@/lib/billing/statement-html';
import { downloadXlsxWorkbook } from '@/lib/finance/export-xlsx';
import { nameTokenKey } from '@/lib/finance/extract-finance-rows';
import {
  addUp, deleteList, LIST_CHANGED, LIST_TERMS, listName, matchesRow, narrowLists, newRowId, notOnList, portalClass, portalId, portalMatcher, portalPayments,
  rowFromPortal, savedLists, sessionName, TERM_NAMES, tidyList, usualPaymentDate, writeList, type PortalLearner, type SavedList,
} from '@/lib/finance/learner-list';
import { normalizePaymentDate } from '@/lib/finance/parse-payment-upload';
import { financeStore } from '@/lib/finance/workspace-sync';
import { printHtml } from '@/lib/print/print-document';
import type { AiPreloadRow } from './AiFinanceBatchImportModal';
import { ClassSelect, FIELD, LearnerListRow, otherClasses } from './LearnerListRow';
import { chip, PaperSteps, QUIET, SECTION_NAMES } from './term-papers-ui';

const SORTS: Array<[StatementSort, string]> = [
  ['class_name', 'Class, then name'], ['section_class', 'Section, then class'], ['name_asc', 'Name'], ['date_desc', 'Newest payment'],
  ['date_asc', 'Oldest payment'], ['amount_desc', 'Highest amount'], ['receipt_asc', 'Receipt number'],
];
const SECTIONS: StatementSection[] = ['all', 'primary', 'junior_secondary', 'senior_secondary', 'secondary'];

export interface PapersChoice { year: string; terms: StatementTerm[]; others: Record<number, StatementTerm[]>; section: StatementSection }

interface Props {
  schoolId: string;
  schoolName: string;
  academicYear: string;
  termNumber: string;
  defaultRate: string;
  currency: string;
  preparedBy: string;
  bankAccounts: SheetBankAccount[];
  logoSrc: string;
  /** Rows of a saved paper opened again for changes */
  recalledEntries?: ManualSheetEntry[] | null;
  editingRef?: string | null;
  startOnAll?: boolean;
  onSaveEdited?: (info: { ref: string; amount: number; studentCount: number; html: string; entries: ManualSheetEntry[] }) => void;
  onRowsChanged?: (rows: ManualSheetEntry[]) => void;
  onImport: (rows?: AiPreloadRow[]) => void;
  onChangePeriod: (year: string, term: StatementTerm) => void;
  onSeePapers: (choice: PapersChoice) => void;
}

/** Step 1 of the term papers: who paid. Step 2 prints every paper from this same list. */
export function LearnerListPanel(props: Props) {
  const { schoolId, schoolName, academicYear, termNumber, defaultRate, currency, preparedBy, bankAccounts, logoSrc, recalledEntries, editingRef, startOnAll = false, onSaveEdited, onRowsChanged, onImport, onChangePeriod, onSeePapers } = props;
  const term: StatementTerm = termNumber === '2' || termNumber === '3' ? termNumber : '1';
  const pricingKey = `rillcod_manual_sheet_pricing_${schoolId}`;
  const [pricing, setPricing] = useState<{ unitPrice?: string; classPrices?: Record<string, string>; showSplit?: boolean; rillcodPct?: string }>(() => {
    try { return JSON.parse(localStorage.getItem(pricingKey) || '{}') ?? {}; } catch { return {}; }
  });
  const [oldCopy, setOldCopy] = useState(() => (recalledEntries?.length ? recalledEntries : null));
  const [version, setVersion] = useState(0);
  const [showAll, setShowAll] = useState(startOnAll);
  const [section, setSection] = useState<StatementSection>('all');
  const [search, setSearch] = useState('');
  const [noReceipt, setNoReceipt] = useState(false);
  const [sort, setSort] = useState<StatementSort>('class_name');
  const [portal, setPortal] = useState<PortalLearner[]>([]);
  const [portalState, setPortalState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [tool, setTool] = useState<'none' | 'portal' | 'fees' | 'many' | 'more'>('none');
  const [receiptFrom, setReceiptFrom] = useState('');
  const [dateForAll, setDateForAll] = useState('');
  const [blankRows, setBlankRows] = useState(25);
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [person, setPerson] = useState<PortalLearner | null>(null);
  const [cls, setCls] = useState('');
  const [typedClass, setTypedClass] = useState(false);
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState('');
  const [date, setDate] = useState(() => usualPaymentDate(academicYear, term));
  const [pickAt, setPickAt] = useState(0);
  const [picking, setPicking] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const receiptRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const reload = () => setVersion((v) => v + 1);
    window.addEventListener(LIST_CHANGED, reload);
    return () => window.removeEventListener(LIST_CHANGED, reload);
  }, []);

  // `version` moves whenever any screen changes a list, so this is always the saved copy.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lists = useMemo(() => savedLists(schoolId), [schoolId, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => readRegister(schoolId, academicYear, term), [schoolId, academicYear, term, version]);
  const plain = (list: ManualSheetEntry[]) => JSON.stringify(list.map((r) => [r.full_name, r.class_label, Number(r.amount) || 0, r.receipt_no, r.payment_date || '']).sort());
  const oldDiffers = Boolean(oldCopy) && plain(oldCopy!) !== plain(rows);

  const save = useCallback((next: ManualSheetEntry[]) => {
    writeList(schoolId, academicYear, term, next);
  }, [schoolId, academicYear, term]);
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; onRowsChanged?.(rows); }, [rows, onRowsChanged]);

  /** Every change that touches many rows can be taken back. */
  const saveWithUndo = (next: ManualSheetEntry[], message: string) => {
    const before = rows;
    save(next);
    toast.success(message, { action: { label: 'Undo', onClick: () => save(before) } });
  };

  useEffect(() => {
    let left = false;
    const qs = new URLSearchParams({ mode: 'collection_directory', schoolId, academicYear, termNumber: term });
    fetch(`/api/billing/docs/data?${qs}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (left) return;
        setPortal(json.data?.students ?? []);
        setPortalState('ready');
      })
      .catch(() => { if (!left) setPortalState('failed'); });
    return () => { left = true; };
  }, [schoolId, academicYear, term]);

  const feeFor = useCallback((label: string) => {
    const own = pricing.classPrices?.[normalizeCollectionClass(label)] || pricing.classPrices?.[extractParentGrade(label)];
    return Math.max(0, parseFloat(String(own || pricing.unitPrice || defaultRate || '0').replace(/,/g, '')) || 0);
  }, [pricing, defaultRate]);
  const setFees = (patch: typeof pricing) => {
    const next = { ...pricing, ...patch };
    setPricing(next);
    // The same record keeps what Who has paid saves, so only what changed here is written over it.
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(pricingKey) || '{}') ?? {}; } catch { /* a broken copy is replaced */ }
    financeStore.setItem(pricingKey, JSON.stringify({ ...saved, ...patch }));
  };

  const money = (n: number) => `${currency === 'USD' ? '$' : '₦'}${Math.round(n).toLocaleString('en-NG')}`;
  const others = useMemo(() => otherClasses([...rows.map((r) => r.class_label), ...portal.map((s) => s.section_class || s.grade)]), [rows, portal]);
  const shared = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of rows) {
      const k = r.receipt_no.trim().toLowerCase();
      if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }, [rows]);
  const missing = rows.filter((r) => !r.receipt_no.trim()).length;
  const shown = useMemo(
    () => sortStatementRows(rows.filter((r) => inSection(r.class_label, section) && matchesRow(r, search) && (!noReceipt || !r.receipt_no.trim())), sort),
    [rows, section, search, noReceipt, sort],
  );
  const all = useMemo(() => narrowLists(lists, section, search), [lists, section, search]);
  const waiting = useMemo(() => portalPayments(rows, portal, feeFor), [rows, portal, feeFor]);
  const unlisted = useMemo(() => notOnList(rows, portal), [rows, portal]);
  const match = useMemo(() => portalMatcher(portal), [portal]);

  const suggestions = useMemo(() => {
    const q = name.trim().toLowerCase();
    if (q.length < 2 || person) return [];
    return unlisted.filter((s) => s.full_name.toLowerCase().includes(q)).slice(0, 6);
  }, [name, person, unlisted]);

  const choose = (s: PortalLearner) => {
    setPerson(s);
    setName(s.full_name);
    const own = portalClass(s);
    if (own) setCls(own);
    setAmount(String(Number(s.existing_amount) || feeFor(own || cls) || ''));
    if (s.existing_receipt_no) setReceipt(s.existing_receipt_no);
    if (s.existing_paid_on) setDate(s.existing_paid_on);
    setPicking(false);
    setTimeout(() => receiptRef.current?.focus(), 10);
  };

  const add = () => {
    const typed = name.trim();
    if (!typed) {
      toast.error('Type the learner’s name first.');
      nameRef.current?.focus();
      return;
    }
    const known = person ?? match(typed);
    const label = normalizeCollectionClass(cls) || (known ? portalClass(known) : '');
    const row: ManualSheetEntry = {
      uid: newRowId(),
      student_id: known ? portalId(known) : null,
      full_name: known?.full_name ?? typed,
      class_label: label || '—',
      amount: parseFloat(amount.replace(/,/g, '')) || feeFor(label),
      receipt_no: receipt.trim(),
      payment_date: date,
      on_system: Boolean(known),
    };
    const put = () => {
      save([...rowsRef.current, row]);
      setName('');
      setPerson(null);
      setReceipt(receipt.trim() ? nextSequentialReceiptNo(receipt.trim()) : '');
      setPickAt(0);
      nameRef.current?.focus();
    };
    const had = rows.find((r) => (row.student_id && r.student_id === row.student_id) || nameTokenKey(r.full_name) === nameTokenKey(row.full_name));
    if (had) {
      toast.warning(`${had.full_name} is already on this list.`, { action: { label: 'Add another payment', onClick: put } });
      return;
    }
    put();
  };

  const change = useCallback((uid: string, patch: Partial<ManualSheetEntry>) => {
    save(rowsRef.current.map((r) => {
      if (r.uid !== uid) return r;
      const next = { ...r, ...patch };
      // A new class brings its fee only when nothing was entered.
      if (patch.class_label && !(r.amount > 0)) next.amount = feeFor(patch.class_label);
      return next;
    }));
  }, [save, feeFor]);
  const remove = useCallback((row: ManualSheetEntry) => {
    const before = rowsRef.current;
    save(before.filter((r) => r.uid !== row.uid));
    toast(`Removed ${row.full_name || 'the row'}`, { action: { label: 'Undo', onClick: () => save(before) } });
  }, [save]);
  const copy = useCallback((row: ManualSheetEntry) => {
    const at = rowsRef.current.findIndex((r) => r.uid === row.uid);
    const next = [...rowsRef.current];
    next.splice(at + 1, 0, { ...row, uid: newRowId(), receipt_no: row.receipt_no ? nextSequentialReceiptNo(row.receipt_no) : '' });
    save(next);
  }, [save]);

  const bringIn = (people: PortalLearner[], what: string) => {
    saveWithUndo([...rows, ...people.map((s) => rowFromPortal(s, feeFor))], `Added ${people.length} ${what}.`);
    setTool('none');
  };
  const tidy = () => {
    const out = tidyList(rows, portal, (raw) => normalizePaymentDate(raw));
    if (!out.changed && !out.removed) {
      toast.info('The list is already tidy.');
      return;
    }
    saveWithUndo(out.rows, [`${out.changed} tidied`, out.linked && `${out.linked} joined to their accounts`, out.removed && `${out.removed} repeated removed`].filter(Boolean).join(', '));
  };
  const onShown = (fn: (r: ManualSheetEntry) => ManualSheetEntry) => {
    const ids = new Set(shown.map((r) => r.uid));
    return rows.map((r) => (ids.has(r.uid) ? fn(r) : r));
  };
  const numberReceipts = () => {
    let next = receiptFrom.trim();
    if (!next) {
      toast.error('Type the first receipt number.');
      return;
    }
    const given = new Map<string, string>();
    for (const r of shown) {
      if (r.receipt_no.trim()) continue;
      given.set(r.uid, next);
      next = nextSequentialReceiptNo(next) || next;
    }
    saveWithUndo(rows.map((r) => (given.has(r.uid) ? { ...r, receipt_no: given.get(r.uid)! } : r)), `Gave ${given.size} receipt numbers.`);
    setReceiptFrom(next);
  };

  // ── The list as a file. The papers themselves are printed in step 2. ──
  const current: SavedList[] = showAll
    ? all.map((l) => ({ ...l, rows: sortStatementRows(l.rows, sort) }))
    : [{ key: `${academicYear}|${term}`, year: academicYear, term, label: listName(academicYear, term), rows: shown, totalAmount: addUp(shown) }];
  const file = (): ListExport => ({
    schoolName: schoolName || 'School', lists: current, part: section === 'all' ? '' : SECTION_NAMES[section], currency, preparedBy, logoSrc,
    split: { show: Boolean(pricing.showSplit), rillcodPct: Number(pricing.rillcodPct ?? 70) || 0 },
  });
  const slug = `learner-list-${(schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const count = current.reduce((n, l) => n + l.rows.length, 0);
  const build = (mode: 'filled' | 'blank', role: 'billing_statement' | 'collection_schedule' = 'collection_schedule', whole = false) => {
    const used = whole ? [{ ...current[0], rows, totalAmount: addUp(rows) }] : current;
    const several = used.length > 1;
    return buildStatementHtml({
      schoolName, academicYear, termNumber: term, termLabel: listName(academicYear, term), currency, preparedBy, logoSrc,
      bankAccounts: role === 'billing_statement' ? bankAccounts : [],
      entries: used[0]?.rows ?? [], visibleEntries: used[0]?.rows ?? [], allTermsMode: several, selectedTermBuckets: several ? used : [],
      sectionScope: whole ? 'all' : section, activeClassFilter: '', docRole: role, docRefInput: whole ? editingRef ?? '' : '', sheetNote: note,
      unitPrice: String(pricing.unitPrice ?? ''), classInput: '', resolveFeeForClass: feeFor,
      showSplit: Boolean(pricing.showSplit) && role === 'billing_statement', rillcodPct: String(pricing.rillcodPct ?? '70'),
      pdfDisplayMode: 'detailed', sortBy: sort, groupByClass: false, segregateByTerm: true, segregateByYear: true, segregateBySection: true,
      groupOrder: 'term_section', splitTermsByPage: false, summaryPlacement: role === 'billing_statement' ? 'embedded' : 'none',
      effectiveShowBottomSummary: true, blankRowCount: blankRows,
    }, mode, false, false);
  };
  const saveEdited = () => {
    if (!editingRef || !onSaveEdited) return;
    const built = build('filled', registerRole(editingRef) === 'statement' ? 'billing_statement' : 'collection_schedule', true);
    onSaveEdited({ ref: editingRef, amount: built.amount, studentCount: built.studentCount, html: built.html, entries: rows });
  };

  const seePapers = () => {
    const wanted = showAll ? all : [{ year: academicYear, term }];
    const others: PapersChoice['others'] = {};
    for (const l of wanted) if (l.year !== academicYear) (others[Number(l.year)] ??= []).push(l.term);
    onSeePapers({ year: academicYear, terms: wanted.filter((l) => l.year === academicYear).map((l) => l.term), others, section });
  };
  const editMany = () => {
    const from = showAll ? lists : [{ year: academicYear, term, rows }];
    onImport(from.flatMap((l) => l.rows.map((r) => ({
      uid: r.uid, student_id: r.student_id, on_system: r.on_system, student_name: r.full_name, class_label: r.class_label,
      term_number: l.term, academic_year: l.year, amount: Number(r.amount) || 0, receipt_no: r.receipt_no || '', payment_date: r.payment_date || '',
    }))));
  };
  const openList = (year: string, next: StatementTerm) => {
    setShowAll(false);
    setSearch('');
    setOldCopy(null);
    setDate(usualPaymentDate(year, next));
    onChangePeriod(year, next);
  };
  const dropList = (l: SavedList) => {
    const whole = readRegister(schoolId, l.year, l.term);
    deleteList(schoolId, l.year, l.term);
    toast(`Removed the list for ${l.label}`, { action: { label: 'Undo', onClick: () => writeList(schoolId, l.year, l.term, whole) } });
  };
  const dropEverything = () => {
    if (!window.confirm(`Remove every learner list of ${schoolName || 'this school'}, for every term?\n\nThey can be brought back from “Saved records and history”.`)) return;
    lists.forEach((l) => deleteList(schoolId, l.year, l.term));
    toast.success('Every list is removed.');
  };

  const years = [...new Set([academicYear, ...lists.map((l) => l.year)])].sort().reverse();
  const inTerm = (year: string, t: StatementTerm) => (year === academicYear && t === term ? rows.length : lists.find((l) => l.year === year && l.term === t)?.rows.length ?? 0);
  const totalRows = lists.reduce((n, l) => n + l.rows.length, 0);
  const pool = showAll ? lists.flatMap((l) => l.rows) : rows;
  const toolButton = (id: typeof tool, label: string) => (
    <button type="button" aria-expanded={tool === id} onClick={() => setTool(tool === id ? 'none' : id)} className={tool === id ? `${QUIET} border-primary text-primary` : QUIET}>{label}</button>
  );

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <PaperSteps step={1} onGo={seePapers} />
      {oldDiffers && !showAll && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3">
          <p className="min-w-[14rem] flex-1 text-sm text-foreground">
            {editingRef ? `${editingRef} was` : 'The saved paper was'} made with {oldCopy!.length} learner{oldCopy!.length === 1 ? '' : 's'}, {money(addUp(oldCopy!))}. {rows.length ? `Today’s list has ${rows.length}, ${money(addUp(rows))}, and is shown below.` : 'Today’s list is empty.'}
          </p>
          <button type="button" onClick={() => { saveWithUndo(oldCopy!.map((r) => ({ ...r })), 'The list is back as it was in that paper.'); setOldCopy(null); }} className={QUIET}>Put that list back</button>
          {rows.length > 0 && <button type="button" onClick={() => setOldCopy(null)} className={QUIET}>Keep today’s list</button>}
        </div>
      )}
      <div className="space-y-4 rounded-xl border border-border bg-muted/25 p-3 sm:p-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-foreground">Term</p>
            {lists.length > 1 && (
              <button type="button" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)} className="min-h-11 px-2 text-sm font-bold text-primary">
                {showAll ? 'Back to one term' : `See every term (${totalRows})`}
              </button>
            )}
          </div>
          {years.map((year) => (
            <div key={year} className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-sm font-semibold text-foreground">{sessionName(year)}</span>
              {LIST_TERMS.filter((t) => year === academicYear || inTerm(year, t) > 0).map((t) => {
                const on = !showAll && year === academicYear && t === term;
                return (
                  <button key={t} type="button" aria-pressed={on} onClick={() => openList(year, t)} className={chip(on)}>
                    {TERM_NAMES[t]} {inTerm(year, t) > 0 && <span className="font-semibold opacity-80">{inTerm(year, t)}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-foreground">Section</p>
          <div className="flex flex-wrap gap-2">
            {SECTIONS.map((s) => (
              <button key={s} type="button" aria-pressed={section === s} onClick={() => setSection(s)} className={chip(section === s)}>
                {s === 'all' ? 'Everyone' : SECTION_NAMES[s]} <span className="font-semibold opacity-80">{pool.filter((r) => inSection(r.class_label, s)).length}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {!showAll && portalState === 'ready' && (waiting.added > 0 || waiting.filled > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 px-3 py-3">
          <p className="min-w-[14rem] flex-1 text-sm text-foreground">
            {[waiting.added > 0 && `${waiting.added} learner${waiting.added === 1 ? '' : 's'} paid on the portal this term and ${waiting.added === 1 ? 'is' : 'are'} not on this list.`, waiting.filled > 0 && `${waiting.filled} receipt number${waiting.filled === 1 ? ' is' : 's are'} on the portal.`].filter(Boolean).join(' ')}
          </p>
          <button type="button" onClick={() => saveWithUndo(waiting.rows, 'The portal payments are on the list.')} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90">Bring them in</button>
        </div>
      )}

      {!showAll && (
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="space-y-2 rounded-xl border border-border p-3">
          <p className="text-sm font-bold text-foreground">Add a learner who paid</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_auto]">
            <div className="relative col-span-2 lg:col-span-1">
              <input
                ref={nameRef}
                type="text"
                aria-label="Learner's name"
                autoComplete="off"
                value={name}
                onFocus={() => setPicking(true)}
                onBlur={() => setTimeout(() => setPicking(false), 150)}
                onChange={(e) => { setName(e.target.value); setPerson(null); setPickAt(0); setPicking(true); }}
                onKeyDown={(e) => {
                  if (!picking || suggestions.length === 0) return;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPickAt((i) => (i + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length);
                  } else if (e.key === 'Escape') setPicking(false);
                  else if (e.key === 'Enter') {
                    e.preventDefault();
                    choose(suggestions[pickAt] ?? suggestions[0]);
                  }
                }}
                placeholder="Type a name"
                className={FIELD}
              />
              {picking && suggestions.length > 0 && (
                <div className="absolute inset-x-0 top-full z-30 mt-1 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                  {suggestions.map((s, i) => (
                    <button key={s.id} type="button" onMouseDown={(e) => { e.preventDefault(); choose(s); }} className={`block min-h-11 w-full px-3 py-2 text-left text-sm ${i === pickAt ? 'bg-primary/10' : 'hover:bg-muted'}`}>
                      <span className="font-semibold text-foreground">{s.full_name}</span> <span className="text-muted-foreground">{portalClass(s) || 'no class'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {typedClass ? (
              <input type="text" aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)} onBlur={() => { if (!cls.trim()) setTypedClass(false); }} placeholder="Type the class" className={FIELD} />
            ) : (
              <ClassSelect
                value={cls}
                others={others}
                label="Class"
                onChange={(next) => {
                  if (next === 'other') { setTypedClass(true); setCls(''); return; }
                  setCls(next);
                  if (feeFor(next)) setAmount(String(feeFor(next)));
                }}
                extra={<option value="other">Another class</option>}
              />
            )}
            <input type="number" inputMode="numeric" min={0} aria-label="Amount paid" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={feeFor(cls) ? String(feeFor(cls)) : 'Amount'} className={FIELD} />
            <input ref={receiptRef} type="text" aria-label="Receipt number" value={receipt} onChange={(e) => setReceipt(e.target.value)} placeholder="Receipt no." className={FIELD} />
            <input type="date" aria-label="Date paid" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
            <button type="submit" className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 lg:col-span-1">
              <PlusIcon className="h-4 w-4" /> Add
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        {!showAll && toolButton('portal', portalState === 'loading' ? 'Reading the portal…' : 'Add from the portal')}
        {toolButton('fees', 'Fees')}
        {!showAll && rows.length > 0 && toolButton('many', 'Fill many at once')}
        {!showAll && rows.length > 0 && <button type="button" onClick={tidy} className={QUIET}>Tidy this list</button>}
        {toolButton('more', 'Print or download the list')}
      </div>

      {tool === 'portal' && !showAll && (
        <div className="space-y-2 rounded-xl border border-border p-3 text-sm text-foreground">
          {portalState === 'failed' && <p>The portal could not be read. Close this and open it again.</p>}
          {portalState === 'ready' && unlisted.length === 0 && <p>Everyone on the portal is already on this list.</p>}
          {unlisted.length > 0 && (
            <>
              <p>Only learners who are not on the list yet are added. Everyone on the list counts as paid, so remove those who have not.</p>
              <div className="flex flex-wrap gap-2">
                {unlisted.some((s) => s.has_term_report) && (
                  <button type="button" className={QUIET} onClick={() => bringIn(unlisted.filter((s) => s.has_term_report), 'learners with a result this term')}>
                    Learners with a result this term ({unlisted.filter((s) => s.has_term_report).length})
                  </button>
                )}
                {section !== 'all' && (
                  <button type="button" className={QUIET} onClick={() => bringIn(unlisted.filter((s) => inSection(portalClass(s), section)), `${SECTION_NAMES[section]} learners`)}>
                    {SECTION_NAMES[section]} only ({unlisted.filter((s) => inSection(portalClass(s), section)).length})
                  </button>
                )}
                <button type="button" className={QUIET} onClick={() => bringIn(unlisted, 'learners')}>Everyone ({unlisted.length})</button>
              </div>
            </>
          )}
        </div>
      )}

      {tool === 'fees' && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold text-foreground">Usual fee
              <input type="number" inputMode="numeric" min={0} value={pricing.unitPrice ?? ''} onChange={(e) => setFees({ unitPrice: e.target.value })} placeholder={defaultRate || '20000'} className={`${FIELD} mt-1 max-w-40`} />
            </label>
            {!showAll && shown.length > 0 && (
              <button type="button" className={QUIET} onClick={() => saveWithUndo(onShown((r) => ({ ...r, amount: feeFor(r.class_label) || r.amount })), `Set the fee for ${shown.length} learners.`)}>
                Use these fees for the {shown.length} shown
              </button>
            )}
          </div>
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-primary">A different fee for some classes</summary>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {['Nursery 1', 'Nursery 2', 'Nursery 3', 'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6', 'JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3'].map((c) => (
                <label key={c} className="text-xs font-semibold text-foreground">{c}
                  <input
                    type="number"
                    min={0}
                    value={pricing.classPrices?.[c] ?? ''}
                    onChange={(e) => {
                      const next = { ...(pricing.classPrices ?? {}), [c]: e.target.value };
                      if (!e.target.value) delete next[c];
                      setFees({ classPrices: next });
                    }}
                    placeholder={pricing.unitPrice || defaultRate || 'Usual'}
                    className={`${FIELD} mt-1`}
                  />
                </label>
              ))}
            </div>
          </details>
        </div>
      )}

      {tool === 'many' && !showAll && (
        <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
          <div className="flex items-end gap-2">
            <label className="flex-1 text-sm font-semibold text-foreground">First receipt number
              <input type="text" value={receiptFrom} onChange={(e) => setReceiptFrom(e.target.value)} placeholder="WOF-001" className={`${FIELD} mt-1`} />
            </label>
            <button type="button" onClick={numberReceipts} className={QUIET}>Number the blank ones</button>
          </div>
          <div className="flex items-end gap-2">
            <label className="flex-1 text-sm font-semibold text-foreground">Date paid
              <input type="date" value={dateForAll} onChange={(e) => setDateForAll(e.target.value)} className={`${FIELD} mt-1`} />
            </label>
            <button type="button" disabled={!dateForAll} onClick={() => saveWithUndo(onShown((r) => ({ ...r, payment_date: dateForAll })), `Set the date for ${shown.length} learners.`)} className={`${QUIET} disabled:opacity-50`}>Set for the {shown.length} shown</button>
          </div>
        </div>
      )}

      {tool === 'more' && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <p className="text-sm text-muted-foreground">This is only the list you see now. The papers for the school are in the next step.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!count} className={`${QUIET} disabled:opacity-50`} onClick={() => printHtml(build('filled').html)}>Print the list</button>
            <button type="button" disabled={!count} className={`${QUIET} disabled:opacity-50`} onClick={() => downloadXlsxWorkbook(`${slug}.xlsx`, listWorkbook(file()))}>Excel</button>
            <button type="button" disabled={!count} className={`${QUIET} disabled:opacity-50`} onClick={() => downloadStructuredDocx(`${slug}.docx`, listPages(file()), 'portrait')}>Word</button>
            <button type="button" disabled={!count} className={`${QUIET} disabled:opacity-50`} onClick={() => void downloadStructuredPdf(`${slug}.pdf`, listPages(file()), 'portrait')}>PDF</button>
            <button type="button" disabled={!count} className={`${QUIET} disabled:opacity-50`} onClick={() => { void navigator.clipboard.writeText(listMessage(file())).then(() => toast.success('Copied. Paste it in WhatsApp.'), () => toast.error('It could not be copied.')); }}>Copy for WhatsApp</button>
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <label className="text-sm font-semibold text-foreground">Blank sheet to fill by pen
              <select value={blankRows} onChange={(e) => setBlankRows(Number(e.target.value))} className={`${FIELD} mt-1`}>
                <option value={15}>15 rows, wide</option>
                <option value={25}>25 rows, one page</option>
                <option value={40}>40 rows, two pages</option>
              </select>
            </label>
            <button type="button" className={QUIET} onClick={() => printHtml(build('blank').html)}>Print a blank sheet</button>
            <label className="min-w-48 flex-1 text-sm font-semibold text-foreground">Note at the bottom
              <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Can be left empty" className={`${FIELD} mt-1`} />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 border-t border-border pt-2">
            {totalRows > 0 && <button type="button" onClick={editMany} className="min-h-11 text-sm font-semibold text-primary">Move learners between terms or sections</button>}
            {!showAll && rows.length > 0 && <button type="button" onClick={() => saveWithUndo([], 'This list is now empty.')} className="min-h-11 text-sm font-semibold text-rose-700 dark:text-rose-300">Empty this list</button>}
            {lists.length > 0 && <button type="button" onClick={dropEverything} className="min-h-11 text-sm font-semibold text-rose-700 dark:text-rose-300">Remove every term’s list</button>}
          </div>
        </div>
      )}

      {(showAll || rows.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm font-bold text-foreground">{count} learner{count === 1 ? '' : 's'}, {money(current.reduce((n, l) => n + l.totalAmount, 0))}</p>
          {!showAll && missing > 0 && <button type="button" aria-pressed={noReceipt} onClick={() => setNoReceipt((v) => !v)} className={chip(noReceipt)}>No receipt number <span className="font-semibold opacity-80">{missing}</span></button>}
          <input type="search" aria-label="Find a learner" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a learner" className={`${FIELD} sm:w-48`} />
          <select aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value as StatementSort)} className={`${FIELD} sm:w-52`}>
            {SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
      )}

      {showAll ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-foreground">
                <tr><th className="px-3 py-2">Term</th><th className="px-3 py-2 text-right">Primary</th><th className="px-3 py-2 text-right">JSS</th><th className="px-3 py-2 text-right">SSS</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2"><span className="sr-only">Remove</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {all.map((l) => {
                  const part = (s: string) => l.rows.filter((r) => classifyBillingSection(r.class_label) === s);
                  return (
                    <tr key={l.key}>
                      <td className="px-3 py-1"><button type="button" onClick={() => openList(l.year, l.term)} className="min-h-11 text-left font-bold text-primary">{l.label}</button></td>
                      {['primary', 'junior_secondary', 'senior_secondary'].map((s) => <td key={s} className="px-3 py-1 text-right text-foreground">{part(s).length || '–'}</td>)}
                      <td className="whitespace-nowrap px-3 py-1 text-right font-bold text-foreground">{l.rows.length}, {money(l.totalAmount)}</td>
                      <td className="px-3 py-1 text-right"><button type="button" onClick={() => dropList(l)} aria-label={`Remove the list for ${l.label}`} className="min-h-11 px-2 text-sm text-rose-700 dark:text-rose-300 font-semibold">Remove</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {search.trim() && all.map((l) => (
            <div key={l.key}>
              <p className="mb-1 text-sm font-bold text-foreground">{l.label}</p>
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {l.rows.map((r) => (
                  <li key={r.uid} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-foreground">
                    <span className="font-semibold">{r.full_name} <span className="font-normal text-muted-foreground">{r.class_label}</span></span>
                    <span className="tabular-nums">{money(r.amount)}{r.receipt_no ? `, receipt ${r.receipt_no}` : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-dashed border-border p-6 text-center">
          <p className="text-sm text-foreground">Nobody is on the list for {listName(academicYear, term)} yet.</p>
          <button type="button" onClick={() => onImport()} className={QUIET}>Import a photo, Excel or PDF</button>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-foreground">Nobody matches what you chose above.</p>
      ) : (
        <div className="max-h-[65dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {shown.map((r, i) => (
            <LearnerListRow key={r.uid} row={r} number={i + 1} others={others} shared={shared.has(r.receipt_no.trim().toLowerCase())} onChange={change} onRemove={remove} onCopy={copy} />
          ))}
        </div>
      )}

      {(rows.length > 0 || showAll) && (
        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
          {editingRef && onSaveEdited && <button type="button" onClick={saveEdited} className={QUIET}>Save changes to {editingRef}</button>}
          <button type="button" onClick={seePapers} className="min-h-12 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground hover:bg-primary/90">Next: see and print the papers</button>
        </div>
      )}
    </div>
  );
}
