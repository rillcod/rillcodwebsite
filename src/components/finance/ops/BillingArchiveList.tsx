'use client';

import React, { useMemo, useState } from 'react';
import { ShieldCheckIcon } from '@/lib/icons';
import { coverageSlot, findDuplicateDocs, periodLabel, registerRole, type DocCoverage } from '@/lib/billing/doc-coverage';

export interface BillingArchiveDocMeta {
  title: string;
  short: string;
  code: string;
  emoji: string;
}

export interface BillingArchiveDocItem<TDocType extends string = string> {
  ref: string;
  type: TDocType;
  school: string;
  term: string;
  amount?: number;
  currency?: string;
  invoiceNumber?: string;
  studentCount?: number;
  date: string;
  updatedAt?: string;
  hasHtml?: boolean;
  hasSnapshot?: boolean;
  archived?: boolean;
  archiveId?: string;
  schoolId?: string;
  academicYear?: string;
  termNumber?: string;
  coverage?: DocCoverage | null;
  replacedBy?: string[];
}

export interface BillingArchiveListProps<TDocType extends string> {
  docs: BillingArchiveDocItem<TDocType>[];
  docMeta: Record<TDocType, BillingArchiveDocMeta>;
  archiveQuery: string;
  onChangeQuery: (q: string) => void;
  archiveTypeFilter: 'all' | TDocType;
  onChangeTypeFilter: (t: 'all' | TDocType) => void;
  editingRef?: string | null;
  recallingRef?: string | null;
  showArchived?: boolean;
  onToggleShowArchived?: () => void;
  onOpen: (doc: BillingArchiveDocItem<TDocType>) => void;
  onEdit: (doc: BillingArchiveDocItem<TDocType>) => void;
  onSwitchType: (doc: BillingArchiveDocItem<TDocType>, nextType: TDocType) => void;
  onArchive: (doc: BillingArchiveDocItem<TDocType>) => void;
  onRestore?: (doc: BillingArchiveDocItem<TDocType>) => void;
  onDeletePermanent?: (doc: BillingArchiveDocItem<TDocType>) => void;
  onArchiveAll: () => void;
  /** Show several term documents as one printable view (nothing is saved). */
  onViewAsOne?: (docs: BillingArchiveDocItem<TDocType>[], title: string) => void;
  onTidyDuplicates?: () => void;
  schoolFilter?: { name: string; showAll: boolean; onChange: (showAll: boolean) => void };
}

function fmtVaultDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

const SECTION_NAMES: Record<string, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  junior_secondary: 'Junior Secondary',
  senior_secondary: 'Senior Secondary',
};

/** An SBS made from the learner list is shown as SBS, not under the list's own name (CS). */
function shownType<T extends string>(d: BillingArchiveDocItem<T>): T {
  return (d.type === 'manual_sheet' && registerRole(d.ref) === 'statement' ? 'billing_statement' : d.type) as T;
}

/** Print order inside a term set: SBS, CS, Settlement. */
const SET_ORDER = ['billing_statement', 'manual_sheet', 'settlement_pack'];

const docKey = (d: BillingArchiveDocItem) => d.archiveId || d.ref;

/** Sessions a document belongs to: its real coverage first, then the saved year. */
function sessionOf(d: BillingArchiveDocItem): string {
  const y = d.coverage?.periods[0]?.slice(0, 4) || d.academicYear?.match(/\d{4}/)?.[0];
  return y ? `${y}/${Number(y) + 1} session` : 'Other documents';
}

/** Term numbers a document covers; a multi-term document answers to each of its terms. */
function termsOf(d: BillingArchiveDocItem): string[] {
  if (d.coverage?.periods.length) return d.coverage.periods.map((p) => p.slice(-1));
  // A master register covers several terms that were not recorded: show it under every term.
  if (d.coverage) return ['1', '2', '3'];
  return d.termNumber ? [String(d.termNumber)] : [];
}

function sortKey(d: BillingArchiveDocItem): string {
  return `${shownType(d)}|${d.coverage?.section ?? ''}|${d.coverage?.periods.join(',') || d.termNumber || '9'}|${d.ref}`;
}

/**
 * Extracted Saved & Published Billing Documents archive list with search,
 * type filter, and full CRUD controls (View, Edit, Archive/Restore/Delete).
 */
export function BillingArchiveList<TDocType extends string>({
  docs,
  docMeta,
  archiveQuery,
  onChangeQuery,
  archiveTypeFilter,
  onChangeTypeFilter,
  editingRef,
  recallingRef,
  showArchived = false,
  onToggleShowArchived,
  onOpen,
  onEdit,
  onArchive,
  onRestore,
  onDeletePermanent,
  onArchiveAll,
  onViewAsOne,
  onTidyDuplicates,
  schoolFilter,
}: BillingArchiveListProps<TDocType>) {
  const [termFilter, setTermFilter] = useState<string>('all');
  const [sessionFilter, setSessionFilter] = useState<string>('all');
  const sessions = useMemo(() => Array.from(new Set(docs.map(sessionOf))).sort().reverse(), [docs]);
  // A session that is not in this school's list any more must not hide everything.
  const activeSession = sessions.includes(sessionFilter) ? sessionFilter : 'all';
  const duplicates = useMemo(
    () => findDuplicateDocs(docs.map((d) => ({
      id: docKey(d),
      ref: d.ref,
      schoolId: d.schoolId ?? null,
      savedAt: d.updatedAt || d.date,
      archived: Boolean(d.archived),
      coverage: d.coverage ?? null,
    }))),
    [docs],
  );
  if (docs.length === 0 && !showArchived && !schoolFilter) return null;

  const docTypes = Object.keys(docMeta) as TDocType[];
  const q = archiveQuery.trim().toLowerCase();
  const filteredDocs = docs.filter((doc) => {
    const matchType = archiveTypeFilter === 'all' || shownType(doc) === archiveTypeFilter;
    const matchTerm = (activeSession === 'all' || sessionOf(doc) === activeSession)
      && (termFilter === 'all' || termsOf(doc).includes(termFilter));
    const matchQuery =
      !q ||
      doc.school.toLowerCase().includes(q) ||
      doc.ref.toLowerCase().includes(q) ||
      doc.term.toLowerCase().includes(q) ||
      (doc.invoiceNumber || '').toLowerCase().includes(q) ||
      (docMeta[shownType(doc)]?.title || '').toLowerCase().includes(q);
    return matchType && matchTerm && matchQuery;
  });

  // School → session → documents in section and term order.
  const groups = new Map<string, { school: string; session: string; docs: BillingArchiveDocItem<TDocType>[] }>();
  for (const d of filteredDocs) {
    const session = sessionOf(d);
    const key = `${d.schoolId || d.school}|${session}`;
    const g = groups.get(key);
    if (g) g.docs.push(d);
    else groups.set(key, { school: d.school, session, docs: [d] });
  }
  const orderedGroups = Array.from(groups.entries())
    .sort(([, a], [, b]) => a.school.localeCompare(b.school) || b.session.localeCompare(a.session))
    .map(([key, g]) => {
      const sorted = [...g.docs].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
      // Same kind + section with its own document for two or more terms: can be viewed as one.
      const sets = new Map<string, BillingArchiveDocItem<TDocType>[]>();
      for (const d of docs) {
        if (`${d.schoolId || d.school}|${sessionOf(d)}` !== key) continue;
        if (d.archived || !d.hasHtml || !d.coverage?.periods.length || duplicates.has(docKey(d))) continue;
        const slot = coverageSlot(d.schoolId ?? null, d.coverage);
        sets.set(slot, [...(sets.get(slot) ?? []), d]);
      }
      const viewable = Array.from(sets.values())
        .filter((s) => s.length > 1)
        .map((s) => [...s].sort((a, b) => sortKey(a).localeCompare(sortKey(b))));
      // Everything of the session in term order, ready to open as one.
      const ready = Array.from(sets.values()).flat().sort((a, b) =>
        `${a.coverage!.periods.join()}|${a.coverage!.section}`.localeCompare(`${b.coverage!.periods.join()}|${b.coverage!.section}`)
        || SET_ORDER.indexOf(shownType(a)) - SET_ORDER.indexOf(shownType(b)));
      return { key, ...g, docs: sorted, viewable, ready };
    });

  const renderDoc = (doc: BillingArchiveDocItem<TDocType>) => {
    const meta = docMeta[shownType(doc)] ?? Object.values(docMeta)[0];
    const isEditingThis = editingRef === doc.ref;
    const isRecallingThis = recallingRef === doc.ref;
    const replacedBy = duplicates.get(docKey(doc)) ?? (doc.archived ? doc.replacedBy : undefined);
    const periods = doc.coverage?.periods ?? [];
    const coverageText = periods.length > 0
      ? [SECTION_NAMES[doc.coverage!.section], periods.map((p) => periodLabel(p).split(' · ')[0]).join(' + ')].filter(Boolean).join(' · ')
      : doc.term;
    const tone =
      doc.type === 'payment_register'
        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
        : doc.type === 'attendance_roster'
          ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
          : doc.type === 'fee_slips'
            ? 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400'
            : shownType(doc) === 'manual_sheet'
              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : doc.type === 'settlement_pack'
                ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                : 'bg-violet-500/10 text-violet-600 dark:text-violet-400';

    return (
      <div
        key={`${doc.ref}-${doc.type}-${doc.date}`}
        className={`flex flex-col sm:flex-row sm:items-center gap-2.5 px-3 py-2.5 bg-card border rounded-xl transition-colors ${
          doc.archived
            ? 'border-amber-500/30 bg-amber-500/[0.03] opacity-90'
            : isEditingThis
              ? 'border-primary ring-2 ring-primary/25 bg-primary/[0.03]'
              : 'border-border'
        }`}
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className={`w-9 h-9 rounded-md flex flex-col items-center justify-center shrink-0 ${tone}`}>
            <span className="text-xs leading-none">{meta.emoji}</span>
            <span className="text-[7px] font-black tracking-wider mt-0.5">{meta.code}</span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-xs font-black text-foreground">{meta.title}</p>
              <span className="text-[9px] font-mono font-bold text-muted-foreground">{doc.ref}</span>
              {doc.invoiceNumber && doc.invoiceNumber !== doc.ref && (
                <span className="text-[9px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded-full uppercase tracking-widest">
                  → {doc.invoiceNumber}
                </span>
              )}
              {replacedBy && replacedBy.length > 0 ? (
                <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded-full">
                  Replaced by {replacedBy.join(' and ')}
                </span>
              ) : periods.length > 1 && !doc.archived && (
                <span className="text-[10px] font-bold text-muted-foreground border border-border px-1.5 py-0.5 rounded-full">
                  Several terms in one
                </span>
              )}
              {doc.archived && (
                <span className="text-[9px] font-black text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                  Archived
                </span>
              )}
              {isEditingThis && (
                <span className="text-[9px] font-black text-primary uppercase tracking-wider">
                  ● Editing
                </span>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground truncate">
              {coverageText}
              {doc.studentCount ? ` · ${doc.studentCount} students` : ''}
              {doc.amount && doc.currency
                ? ` · ${doc.currency === 'USD' ? '$' : '₦'}${doc.amount.toLocaleString('en-NG')}`
                : ''}
              {fmtVaultDate(doc.updatedAt || doc.date) ? ` · ${fmtVaultDate(doc.updatedAt || doc.date)}` : ''}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => onOpen(doc)}
            className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 text-center"
          >
            {doc.hasHtml ? 'View' : 'Open'}
          </button>
          <button
            type="button"
            disabled={isRecallingThis}
            onClick={() => onEdit(doc)}
            title="Recall full saved entry and receipts into the editor above to edit or update"
            className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20 disabled:opacity-50 text-center"
          >
            {isRecallingThis ? 'Loading…' : 'Edit'}
          </button>
          {doc.archived ? (
            onRestore && (
              <button
                type="button"
                onClick={() => onRestore(doc)}
                className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20 text-center"
              >
                Restore
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => onArchive(doc)}
              className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 hover:bg-amber-500/20 text-center"
            >
              Archive
            </button>
          )}
          {onDeletePermanent && (
            <button
              type="button"
              onClick={() => onDeletePermanent(doc)}
              title="Permanently delete this document from the vault"
              className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20 text-center"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="pt-2 space-y-3 rounded-2xl border border-border bg-muted/20 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheckIcon className="w-4 h-4 text-primary" />
        <p className="text-sm font-bold text-foreground">
          Saved papers ({filteredDocs.length === docs.length ? docs.length : `${filteredDocs.length} of ${docs.length}`})
        </p>
        <div className="ml-auto flex items-center gap-3">
          {onToggleShowArchived && (
            <button
              type="button"
              onClick={onToggleShowArchived}
              className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border transition-colors ${
                showArchived
                  ? 'border-amber-600/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {showArchived ? 'Hide archived' : 'Show archived'}
            </button>
          )}
        </div>
      </div>

      {duplicates.size > 0 && onTidyDuplicates && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          <p className="flex-1 min-w-[12rem] text-xs font-semibold text-amber-900 dark:text-amber-200">
            {duplicates.size === 1 ? '1 document repeats' : `${duplicates.size} documents repeat`} what other saved documents already cover.
          </p>
          <button
            type="button"
            onClick={onTidyDuplicates}
            className="min-h-10 sm:min-h-8 px-3 rounded-lg border border-amber-600/40 bg-card text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15"
          >
            Tidy up duplicates
          </button>
        </div>
      )}

      {/* Search, Year/Term & Document Type filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          aria-label="Search saved finance documents"
          value={archiveQuery}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder="Search by school, term, document or invoice number"
          className="flex-1 min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
        />
        {schoolFilter && (
          <select
            aria-label="Which school's documents to show"
            value={schoolFilter.showAll ? 'all' : 'one'}
            onChange={(e) => schoolFilter.onChange(e.target.value === 'all')}
            className="min-h-11 sm:max-w-[14rem] rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
          >
            <option value="one">{schoolFilter.name}</option>
            <option value="all">All schools</option>
          </select>
        )}
        {sessions.length > 1 && (
          <select
            aria-label="Filter saved documents by session"
            value={activeSession}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
          >
            <option value="all">All sessions</option>
            {sessions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <select
          aria-label="Filter saved documents by term"
          value={termFilter}
          onChange={(e) => setTermFilter(e.target.value)}
          className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
        >
          <option value="all">All terms</option>
          <option value="1">First Term</option>
          <option value="2">Second Term</option>
          <option value="3">Third Term</option>
        </select>
        <select
          aria-label="Filter saved documents by type"
          value={archiveTypeFilter}
          onChange={(e) => onChangeTypeFilter(e.target.value as 'all' | TDocType)}
          className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
        >
          <option value="all">Every kind of paper</option>
          {docTypes.map((k) => (
            <option key={`arch-filter-${k}`} value={k}>
              {docMeta[k].short}
            </option>
          ))}
        </select>
      </div>

      {filteredDocs.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
          {docs.length === 0 ? 'No saved documents here yet. They appear as soon as you print or save one.' : 'Nothing matches these filters.'}
        </p>
      ) : (
        <div className="space-y-4">
        {orderedGroups.map((group) => (
        <section key={group.key} className="space-y-2" aria-label={`${group.school}, ${group.session}`}>
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-1.5">
            <p className="flex-1 min-w-[12rem] text-xs font-black text-foreground">
              {group.school || 'School not recorded'} <span className="font-semibold text-muted-foreground">· {group.session}</span>
            </p>
            {onViewAsOne && group.ready.length > 1 && (
              <button
                type="button"
                onClick={() => onViewAsOne(group.ready, `${group.school} · ${group.session}`)}
                className="min-h-11 rounded-xl border border-primary bg-primary/10 px-3 text-sm font-bold text-primary hover:bg-primary/15"
              >
                Open all {group.ready.length} as one
              </button>
            )}
          </div>
          {onViewAsOne && group.viewable.length > 0 && (
            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer content-center font-semibold text-primary">Open one kind of paper for every term</summary>
              <div className="flex flex-wrap gap-2 pb-2">
            {group.viewable.map((set) => {
              const name = [SECTION_NAMES[set[0].coverage!.section], docMeta[shownType(set[0])]?.short].filter(Boolean).join(' ');
              return (
                <button
                  key={`${group.key}-${set[0].ref}`}
                  type="button"
                  onClick={() => onViewAsOne(set, `${group.school} · ${name} · ${group.session} (all terms)`)}
                  title={`Opens ${set.map((d) => d.ref).join(', ')} together, ready to print`}
                  className="min-h-10 sm:min-h-8 px-2.5 rounded-lg border border-primary/30 bg-primary/10 text-[11px] font-black text-primary hover:bg-primary/20"
                >
                  {name} ({set.length})
                </button>
              );
            })}
              </div>
            </details>
          )}
          {(() => {
            // The papers of one section and term are one line; each paper is still there when it is opened up.
            const sets = new Map<string, BillingArchiveDocItem<TDocType>[]>();
            for (const d of group.docs) {
              const c = d.coverage;
              const key = !d.archived && c?.periods.length === 1 ? `${c.periods[0]}|${c.section}` : docKey(d);
              sets.set(key, [...(sets.get(key) ?? []), d]);
            }
            return [...sets.entries()].map(([key, set]) => {
              if (set.length === 1) return renderDoc(set[0]);
              const papers = [...set].sort((a, b) => SET_ORDER.indexOf(shownType(a)) - SET_ORDER.indexOf(shownType(b)));
              const ready = papers.filter((d) => d.hasHtml && !duplicates.has(docKey(d)));
              const name = [periodLabel(papers[0].coverage!.periods[0]).split(' · ')[0], SECTION_NAMES[papers[0].coverage!.section]].filter(Boolean).join(', ');
              const learners = Math.max(0, ...papers.map((d) => d.studentCount ?? 0));
              return (
                <details key={key} className="rounded-xl border border-border bg-card" open={papers.some((d) => d.ref === editingRef) || undefined}>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-3 py-3">
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="block text-sm font-bold text-foreground">{name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {papers.length} papers{learners ? `, ${learners} learners` : ''} · tap to see each one
                      </span>
                    </span>
                    {onViewAsOne && ready.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => { e.preventDefault(); onViewAsOne(ready, `${group.school} · ${name} · ${group.session}`); }}
                        className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90"
                      >
                        Open and print
                      </button>
                    )}
                  </summary>
                  <div className="space-y-2 border-t border-border p-2">{papers.map(renderDoc)}</div>
                </details>
              );
            });
          })()}
        </section>
        ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>“Archive” puts a paper away. You can bring it back with “Show archived”.</p>
        {docs.some((d) => !d.archived) && (
          <button type="button" onClick={onArchiveAll} className="min-h-11 px-2 font-semibold text-primary">Archive every paper</button>
        )}
      </div>
    </div>
  );
}
