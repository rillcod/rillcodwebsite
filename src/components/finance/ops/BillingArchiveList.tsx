'use client';

import React, { useMemo, useState } from 'react';
import { ShieldCheckIcon } from '@/lib/icons';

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
}

/**
 * Extracted Saved & Published Billing Documents archive list with search,
 * type filter, and full CRUD controls (View/Re-Pull, Edit, Switch Type, Archive).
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
  onSwitchType,
  onArchive,
  onRestore,
  onDeletePermanent,
  onArchiveAll,
}: BillingArchiveListProps<TDocType>) {
  const [termFilter, setTermFilter] = useState<string>('all');
  const uniqueTerms = useMemo(
    () => Array.from(new Set(docs.map((d) => d.term).filter(Boolean))),
    [docs],
  );
  if (docs.length === 0 && !showArchived) return null;

  const docTypes = Object.keys(docMeta) as TDocType[];
  const q = archiveQuery.trim().toLowerCase();
  const filteredDocs = docs.filter((doc) => {
    const matchType = archiveTypeFilter === 'all' || doc.type === archiveTypeFilter;
    const matchTerm = termFilter === 'all' || doc.term === termFilter;
    const matchQuery =
      !q ||
      doc.school.toLowerCase().includes(q) ||
      doc.ref.toLowerCase().includes(q) ||
      doc.term.toLowerCase().includes(q) ||
      (doc.invoiceNumber || '').toLowerCase().includes(q) ||
      (docMeta[doc.type]?.title || '').toLowerCase().includes(q);
    return matchType && matchTerm && matchQuery;
  });

  return (
    <div className="pt-2 space-y-3 rounded-2xl border border-border bg-muted/20 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheckIcon className="w-4 h-4 text-primary" />
        <p className="text-[10px] font-black uppercase tracking-widest text-foreground">
          Preserved Document Vault ({filteredDocs.length} of {docs.length})
        </p>
        <span className="text-[10px] text-muted-foreground hidden sm:inline">
          · Every generated document is held here by school, year &amp; term for instant recall
        </span>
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
              {showArchived ? 'Hide Archived' : 'Show Archived'}
            </button>
          )}
          {docs.some((d) => !d.archived) && (
            <button
              type="button"
              onClick={onArchiveAll}
              className="text-[9px] text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 uppercase tracking-widest font-black"
            >
              Archive all
            </button>
          )}
        </div>
      </div>

      {/* Search, Year/Term & Document Type filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          aria-label="Search saved finance documents"
          value={archiveQuery}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder="Retrieve by school, ref number, invoice #, or term…"
          className="flex-1 min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
        />
        {uniqueTerms.length > 1 && (
          <select
            aria-label="Filter saved documents by term and session"
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
            className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
          >
            <option value="all">All Years &amp; Terms</option>
            {uniqueTerms.map((t) => (
              <option key={`arch-term-${t}`} value={t}>
                {t}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Filter saved documents by type"
          value={archiveTypeFilter}
          onChange={(e) => onChangeTypeFilter(e.target.value as 'all' | TDocType)}
          className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-base sm:text-xs font-bold text-foreground outline-none focus:border-primary"
        >
          <option value="all">All Document Types</option>
          {docTypes.map((k) => (
            <option key={`arch-filter-${k}`} value={k}>
              {docMeta[k].short}
            </option>
          ))}
        </select>
      </div>

      {filteredDocs.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
          No saved documents match your filter.
        </p>
      ) : (
        <div className="space-y-2">
          {filteredDocs.map((doc) => {
            const meta = docMeta[doc.type] ?? Object.values(docMeta)[0];
            const isEditingThis = editingRef === doc.ref;
            const isRecallingThis = recallingRef === doc.ref;
            const tone =
              doc.type === 'payment_register'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : doc.type === 'attendance_roster'
                  ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : doc.type === 'fee_slips'
                    ? 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400'
                    : doc.type === 'manual_sheet'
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
                      {doc.hasSnapshot ? (
                        <span className="text-[9px] font-bold text-sky-700 dark:text-sky-300 bg-sky-500/10 px-1.5 py-0.5 rounded-full">
                          Full Entry
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded-full">
                          Auto Re-Pull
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
                      {doc.school} · {doc.term}
                      {doc.studentCount ? ` · ${doc.studentCount} students` : ''}
                      {doc.amount && doc.currency
                        ? ` · ${doc.currency === 'USD' ? '$' : '₦'}${doc.amount.toLocaleString('en-NG')}`
                        : ''}
                      {doc.updatedAt ? ' · Updated' : ''}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpen(doc)}
                    className="min-h-10 sm:min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-[10px] font-black uppercase tracking-wider bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 text-center"
                  >
                    {doc.hasHtml ? 'View' : 'Re-Pull'}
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
                  <select
                    aria-label={`Change document type for ${doc.ref}`}
                    value=""
                    disabled={isRecallingThis}
                    onChange={(e) => {
                      const next = e.target.value as TDocType;
                      if (next) onSwitchType(doc, next);
                    }}
                    className="col-span-2 sm:col-span-1 min-h-10 sm:min-h-8 rounded-lg border border-border bg-background px-2.5 py-1.5 sm:py-1 text-base sm:text-[10px] font-bold text-foreground outline-none focus:border-primary"
                  >
                    <option value="">Switch Type…</option>
                    {docTypes
                      .filter((k) => k !== doc.type)
                      .map((k) => (
                        <option key={`sw-${doc.ref}-${k}`} value={k}>
                          → {docMeta[k].short}
                        </option>
                      ))}
                  </select>
                  {doc.archived ? (
                    onRestore && (
                      <button
                        type="button"
                        onClick={() => onRestore(doc)}
                        className="min-h-8 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20"
                      >
                        Restore
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => onArchive(doc)}
                      className="min-h-8 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 hover:bg-amber-500/20"
                    >
                      Archive
                    </button>
                  )}
                  {onDeletePermanent && (
                    <button
                      type="button"
                      onClick={() => onDeletePermanent(doc)}
                      title="Permanently delete this document from the vault"
                      className="min-h-8 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">
        <strong>View</strong> opens the printable copy · <strong>Edit</strong> restores every saved setting &amp; receipt for in-place updates (or auto-pulls live records on older docs) · <strong>Switch Type</strong> converts the document into another format.
      </p>
    </div>
  );
}
