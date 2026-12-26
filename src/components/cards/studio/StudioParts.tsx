'use client';

import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ChevronDownIcon, EllipsisVerticalIcon, XMarkIcon } from '@/lib/icons';
import type { ReportStatusInput } from '@/lib/cards/report-status';

/** Phone-first building blocks for Card Studio: every control is at least 44px on touch. */

export type CardRecord = ReportStatusInput & {
  id: string; name: string; email: string; tempPassword?: string | null; roleLabel: string;
  school: string; badge: string;
  /** Today's class. Printed cards always use this. */
  gradeLevel: string; sectionClass: string; classId?: string | null;
  profileUrl: string; schoolId: string | null; isHidden?: boolean;
  /** In the class last term; nobody has said they are back yet. */
  awaitingReturn?: boolean;
  /** Where they were in the term being looked at. Lists and filters use this. */
  then?: { grade: string; section: string; school: string; movedTo: string | null };
};

export type DbCard = {
  id: string; card_number: string; verification_code: string; status: string;
  issued_at: string | null; expires_at: string | null; holder_id: string; holder_type: string;
};

export const CARD_STATUS_TEXT: Record<string, { label: string; tone: string }> = {
  active: { label: 'Card ready', tone: 'text-emerald-800 dark:text-emerald-300' },
  revoked: { label: 'Card cancelled', tone: 'text-rose-700 dark:text-rose-300' },
  expired: { label: 'Card expired', tone: 'text-amber-800 dark:text-amber-300' },
  unissued: { label: 'No card yet', tone: 'text-amber-800 dark:text-amber-300' },
};

export function resultText(r: ReportStatusInput): { label: string; dot: string } {
  if (r.has_published_report && r.has_draft_report) return { label: 'Published, plus a draft', dot: 'bg-emerald-500' };
  if (r.has_published_report) return { label: 'Result published', dot: 'bg-emerald-500' };
  if (r.has_draft_report) return { label: 'Draft result', dot: 'bg-sky-500' };
  return { label: 'No result', dot: 'bg-muted-foreground/40' };
}

/* ── One actions menu, used for a person, a class, or the whole list ─────── */

export type StudioAction = {
  label: string;
  hint?: string;
  icon?: ReactNode;
  onSelect: () => void;
  tone?: 'danger' | 'primary';
  disabled?: boolean;
  hidden?: boolean;
};
export type StudioMenu = { title: string; description: string; groups: Array<{ label?: string; extra?: ReactNode; actions: StudioAction[] }> };

export function ActionSheet({ menu, onClose }: { menu: StudioMenu | null; onClose: () => void }) {
  return (
    <Dialog open={!!menu} onOpenChange={(open) => { if (!open) onClose(); }}>
      {menu && (
        <DialogContent className="gap-3 bg-card sm:max-w-sm sm:p-4">
          <div className="pr-12">
            <DialogTitle className="break-words text-base font-bold text-foreground">{menu.title}</DialogTitle>
            <DialogDescription className="mt-0.5 break-words text-xs text-muted-foreground">{menu.description}</DialogDescription>
          </div>
          {menu.groups.map((group, i) => {
            const actions = group.actions.filter((a) => !a.hidden);
            if (actions.length === 0) return null;
            return (
              <div key={group.label ?? i} className="border-t border-border pt-2">
                {group.label && <p className="px-2 pb-1 text-xs font-semibold text-muted-foreground">{group.label}</p>}
                {group.extra}
                {actions.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    disabled={a.disabled}
                    // Run first: printing opens a window, which browsers only allow straight from the tap.
                    onClick={() => { a.onSelect(); onClose(); }}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm font-medium transition-colors hover:bg-muted disabled:opacity-40 sm:min-h-11 ${
                      a.tone === 'danger' ? 'text-rose-700 dark:text-rose-300' : a.tone === 'primary' ? 'text-primary' : 'text-foreground'
                    }`}
                  >
                    {a.icon && <span className="shrink-0 [&_svg]:h-5 [&_svg]:w-5">{a.icon}</span>}
                    <span className="min-w-0">
                      <span className="block break-words">{a.label}</span>
                      {a.hint && <span className="block text-xs font-normal text-muted-foreground">{a.hint}</span>}
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
        </DialogContent>
      )}
    </Dialog>
  );
}

/* ── One filter panel ─────────────────────────────────────────────────────── */

export type FilterField = {
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
};

export function FilterSheet({ open, onClose, fields, extra, resultLabel, canReset, onReset }: {
  open: boolean; onClose: () => void; fields: FilterField[]; extra?: ReactNode;
  resultLabel: string; canReset: boolean; onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-4 bg-card sm:max-w-xl">
        <div className="pr-12">
          <DialogTitle className="text-base font-bold text-foreground">Filters</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">Changes show straight away.</DialogDescription>
        </div>
        {extra}
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.key} className="block min-w-0 text-xs font-semibold text-muted-foreground">
              {f.label}
              <select
                value={f.value}
                onChange={(e) => f.onChange(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-medium text-foreground sm:min-h-11 sm:text-sm"
              >
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="sticky bottom-0 -mb-1 flex gap-2 bg-card pt-2">
          <button type="button" onClick={onReset} disabled={!canReset} className="min-h-12 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-40 sm:min-h-11">
            Clear all
          </button>
          <button type="button" onClick={onClose} className="min-h-12 flex-1 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground sm:min-h-11">
            {resultLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type StudioChip = { key: string; label: string; onClear: () => void };
export type StudioSuggestion = { key: string; label: string; count: number; onPick: () => void };

export function ChipRow({ chips, suggestions, onReset }: { chips: StudioChip[]; suggestions: StudioSuggestion[]; onReset: () => void }) {
  if (chips.length === 0 && suggestions.length === 0) return null;
  const base = 'inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold md:min-h-9';
  return (
    <div className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 scrollbar-none md:mx-0 md:flex-wrap md:px-0">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={c.onClear} aria-label={`Remove filter: ${c.label}`} className={`${base} border-primary/40 bg-primary/10 text-primary`}>
          <span className="max-w-[14rem] truncate">{c.label}</span>
          <XMarkIcon className="h-3.5 w-3.5 shrink-0" />
        </button>
      ))}
      {suggestions.map((s) => (
        <button key={s.key} type="button" onClick={s.onPick} className={`${base} border-dashed border-border bg-background text-muted-foreground hover:text-foreground`}>
          {s.label} <span className="font-mono text-foreground">{s.count}</span>
        </button>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={onReset} className="min-h-11 shrink-0 px-2 text-xs font-semibold text-muted-foreground underline underline-offset-2 md:min-h-9">
          Clear all
        </button>
      )}
    </div>
  );
}

/* ── People ───────────────────────────────────────────────────────────────── */

export function TickBox({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={onChange}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted">
      <span className={`flex h-5 w-5 items-center justify-center rounded-md border-2 text-xs font-black ${checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50 bg-background'}`}>
        {checked ? '✓' : ''}
      </span>
    </button>
  );
}

export function MoreButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-haspopup="dialog" onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground">
      <EllipsisVerticalIcon className="h-5 w-5" />
    </button>
  );
}

/** The one thing you most likely want next for this person's card. */
export type MainAction = { label: string; onClick: () => void; busy: boolean; strong: boolean };

export function MainActionButton({ action, name }: { action: MainAction; name: string }) {
  return (
    <button type="button" onClick={action.onClick} disabled={action.busy} aria-label={`${action.label}: ${name}`}
      className={`min-h-11 shrink-0 rounded-xl px-3 text-xs font-bold disabled:opacity-50 md:min-h-9 ${
        action.strong ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border bg-background text-foreground hover:bg-muted'
      }`}>
      {action.busy ? 'Working…' : action.label}
    </button>
  );
}

export function HolderRow({ r, status, code, showSchool, underClass, selected, onToggle, main, onMore }: {
  r: CardRecord; status: string; code: string; showSchool: boolean; selected: boolean;
  /** The heading above already names the class. */
  underClass?: boolean;
  onToggle: () => void; main: MainAction; onMore: () => void;
}) {
  const card = CARD_STATUS_TEXT[status] ?? CARD_STATUS_TEXT.unissued;
  const result = resultText(r);
  const place = r.then ?? { grade: r.gradeLevel, section: r.sectionClass, school: r.school, movedTo: null };
  const grade = place.section.toLowerCase().includes(place.grade.toLowerCase()) ? '' : place.grade;
  const where = [...(underClass ? [] : [grade, place.section]), showSchool ? place.school : ''].filter(Boolean).join(' · ')
    || (underClass ? '' : r.badge || r.roleLabel);
  return (
    <div className={`flex items-center gap-1 py-2 pl-1 pr-1 sm:gap-2 sm:pl-2 sm:pr-2 ${selected ? 'bg-primary/5' : ''}`}>
      <TickBox checked={selected} label={`Select ${r.name}`} onChange={onToggle} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-bold leading-snug text-foreground">
          {r.name}{r.isHidden && <span className="ml-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">Hidden</span>}
        </p>
        {where && <p className="line-clamp-2 break-words text-xs text-muted-foreground">{where}</p>}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
          <span className={`font-medium ${card.tone}`}>{card.label}</span>
          {r.roleLabel === 'Student' && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><span className={`h-2 w-2 rounded-full ${result.dot}`} />{result.label}</span>
          )}
          {r.then?.movedTo && <span className="font-medium text-sky-800 dark:text-sky-300">Now in {r.then.movedTo}</span>}
        </p>
      </div>
      <span className="hidden shrink-0 select-all font-mono text-xs text-muted-foreground lg:block">{code}</span>
      <MainActionButton action={main} name={r.name} />
      <MoreButton label={`More for ${r.name}`} onClick={onMore} />
    </div>
  );
}

export function GroupHeader({ title, count, note, open, onToggle, selected, onSelect, onMore, small }: {
  title: string; count: number; note?: string; open?: boolean; onToggle?: () => void;
  selected?: boolean; onSelect?: () => void; onMore: () => void; small?: boolean;
}) {
  const text = (
    <span className="min-w-0 flex-1 text-left">
      <span className={`block break-words leading-snug text-foreground ${small ? 'text-xs font-semibold' : 'text-sm font-bold'}`}>{title}</span>
      <span className="block text-xs text-muted-foreground">{count} {count === 1 ? 'person' : 'people'}{note ? ` · ${note}` : ''}</span>
    </span>
  );
  return (
    <div className={`flex items-center gap-1 pl-1 pr-1 sm:pl-2 sm:pr-2 ${small ? 'border-b border-border/60 bg-muted/20 py-0.5' : 'border-b border-border bg-muted/40 py-1'}`}>
      {onSelect && <TickBox checked={!!selected} label={`Select everyone in ${title}`} onChange={onSelect} />}
      {onToggle ? (
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1">
          {text}
          <ChevronDownIcon className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      ) : <div className="flex min-h-11 min-w-0 flex-1 items-center px-1">{text}</div>}
      <MoreButton label={`More for ${title}`} onClick={onMore} />
    </div>
  );
}
