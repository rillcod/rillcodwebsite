'use client';

import { CheckIcon, ChevronDownIcon } from '@/lib/icons';

export type ResultListSort = 'name' | 'grade' | 'score' | 'status' | 'school' | 'date';

export type ResultLearnerRow = {
  id: string;
  name: string;
  className: string;
  schoolName: string;
  email: string | null;
  parentEmail: string | null;
  grade: string | null;
  score: number | null;
  /** 'unknown' when the results could not be loaded: never shown as "no report". */
  status: 'published' | 'draft' | 'none' | 'unknown';
  /** Drafts waiting beside a published report. */
  extraDrafts: number;
  /** Today's class, when a past term is shown and it has changed. */
  movedTo: string | null;
};

const STATUS: Record<ResultLearnerRow['status'], { label: string; look: string }> = {
  published: { label: 'Published', look: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' },
  draft: { label: 'Draft', look: 'bg-amber-500/15 text-amber-900 dark:text-amber-300' },
  none: { label: 'No report', look: 'bg-muted text-muted-foreground' },
  unknown: { label: 'Not loaded', look: 'bg-muted text-muted-foreground' },
};

const COLUMNS = 'lg:grid-cols-[2.75rem_minmax(0,1.5fr)_minmax(0,1.2fr)_5.5rem_7rem]';

/**
 * The learners on the Publish page. With no report open it uses the whole width, in
 * columns. Beside an open report (and on a phone) each learner is one short row.
 */
export function ResultLearnerList({
  rows, wide, openId, selected, sortBy, sortDir, showSchool, empty, onSort, onOpen, onOpenDraft, onTick,
}: {
  rows: ResultLearnerRow[];
  wide: boolean;
  openId: string | null;
  selected: ReadonlySet<string>;
  sortBy: ResultListSort;
  sortDir: 'asc' | 'desc';
  /** More than one school is in the list. */
  showSchool: boolean;
  empty: string;
  onSort: (by: ResultListSort) => void;
  onOpen: (id: string) => void;
  onOpenDraft: (id: string) => void;
  onTick: (id: string) => void;
}) {
  if (rows.length === 0) {
    return <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">{empty}</p>;
  }

  const heading = (by: ResultListSort, label: string) => (
    <button
      type="button"
      onClick={() => onSort(by)}
      aria-label={`Sort by ${label.toLowerCase()}`}
      className={`flex min-h-10 items-center gap-1 text-left text-sm font-semibold hover:text-foreground ${sortBy === by ? 'text-foreground' : 'text-muted-foreground'}`}
    >
      {label}
      {sortBy === by && <ChevronDownIcon className={`h-3.5 w-3.5 ${sortDir === 'asc' ? 'rotate-180' : ''}`} />}
    </button>
  );

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {wide && (
        <div className={`hidden border-b border-border bg-muted/50 pr-3 lg:grid lg:items-center lg:gap-x-3 ${COLUMNS}`}>
          <span />
          {heading('name', 'Name')}
          {heading('grade', 'Class')}
          {heading('score', 'Result')}
          {heading('status', 'Status')}
        </div>
      )}
      <ul className={`divide-y divide-border ${wide ? '' : 'lg:max-h-[26rem] lg:overflow-y-auto'}`}>
        {rows.map((row) => {
          const open = row.id === openId;
          const ticked = selected.has(row.id);
          const status = STATUS[row.status];
          const place = [row.className, showSchool ? row.schoolName : ''].filter(Boolean).join(', ') || row.email;
          const result = row.grade && (
            <span aria-label={`Grade ${row.grade}`} className="text-sm font-bold text-foreground">{row.grade}</span>
          );
          return (
            <li
              key={row.id}
              data-learner={row.id}
              className={`relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-1 pr-3 transition-colors hover:bg-muted/60 ${open ? 'bg-primary/10' : ''} ${wide ? `lg:gap-x-3 ${COLUMNS}` : ''}`}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={ticked}
                aria-label={`Tick ${row.name}`}
                onClick={() => onTick(row.id)}
                className="z-10 flex h-full min-h-11 w-11 items-center justify-center"
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded border ${ticked ? 'border-primary bg-primary' : 'border-muted-foreground/50 bg-background'}`}>
                  {ticked && <CheckIcon className="h-3.5 w-3.5 text-primary-foreground" />}
                </span>
              </button>

              <div className="min-w-0 py-2.5">
                {/* The name is the button; its hit area covers the whole row. */}
                <button
                  type="button"
                  aria-current={open ? 'true' : undefined}
                  onClick={() => onOpen(row.id)}
                  className={`block !min-h-0 w-full break-words text-left text-sm font-semibold leading-snug after:absolute after:inset-0 ${open ? 'text-primary' : 'text-foreground'}`}
                >
                  {row.name}
                </button>
                <p className={`mt-0.5 line-clamp-2 text-xs text-muted-foreground ${wide ? 'lg:hidden' : ''}`} title={place ?? undefined}>{place}</p>
                {!row.parentEmail && <p className="mt-0.5 text-xs text-muted-foreground">No parent email</p>}
                {row.movedTo && <p className="mt-0.5 truncate text-xs font-medium text-sky-700 dark:text-sky-300">Now in {row.movedTo}</p>}
              </div>

              {wide && (
                <div className="hidden min-w-0 py-2.5 lg:block">
                  <p className="break-words text-sm text-foreground">{row.className || '–'}</p>
                  {showSchool && row.schoolName && <p className="truncate text-xs text-muted-foreground">{row.schoolName}</p>}
                </div>
              )}
              {wide && (
                <div className="hidden lg:block">
                  {result ? <>{result}{row.score != null && <span className="ml-1.5 text-sm text-muted-foreground">{Math.round(row.score)}%</span>}</> : <span className="text-sm text-muted-foreground">–</span>}
                </div>
              )}

              <div className={`flex flex-col items-end gap-1 py-2.5 ${wide ? 'lg:items-start' : ''}`}>
                <span className="flex items-center gap-2">
                  <span className={wide ? 'lg:hidden' : ''}>{result}</span>
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${status.look}`}>{status.label}</span>
                </span>
                {row.extraDrafts > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenDraft(row.id)}
                    className="z-10 min-h-8 whitespace-nowrap text-xs font-semibold text-amber-800 underline underline-offset-2 dark:text-amber-300"
                  >
                    {row.extraDrafts} more draft{row.extraDrafts === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
