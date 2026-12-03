'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BuildingOfficeIcon, ChevronDownIcon, PencilSquareIcon } from '@/lib/icons';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import type { TermReadinessSummary } from '@/lib/reports/term-readiness';

interface AdminTermReadinessBoardProps {
  summary: TermReadinessSummary;
  activeSchoolFilter: string;
  term?: string | null;
  period?: string | null;
  onSelectSchool: (schoolName: string) => void;
}

export function AdminTermReadinessBoard({
  summary,
  activeSchoolFilter,
  term,
  period,
  onSelectSchool,
}: AdminTermReadinessBoardProps) {
  const [expanded, setExpanded] = useState(false);

  if (summary.schools.length <= 1) return null;

  return (
    <section
      aria-label="Partner School Term Readiness"
      className="rounded-2xl border border-primary/25 bg-card shadow-sm overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BuildingOfficeIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-wider text-foreground">
              School Term Readiness · {summary.totals.schoolsComplete}/{summary.totals.schoolCount} Schools Complete
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.totals.published} of {summary.totals.totalStudents} published ({summary.totals.completionPct}%)
              {summary.totals.drafts > 0 ? ` · ${summary.totals.drafts} drafts waiting` : ''}
              {summary.totals.pending > 0 ? ` · ${summary.totals.pending} pending` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden sm:block h-2 w-28 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${summary.totals.completionPct}%` }}
            />
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-black text-primary">
            {expanded ? 'Hide schools' : 'Inspect schools'}
            <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-border p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {summary.schools.map((row) => {
              const isSelected = activeSchoolFilter === row.schoolName;
              const isComplete = row.completionPct === 100 && row.totalStudents > 0;
              return (
                <div
                  key={row.schoolName}
                  className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? 'border-primary bg-primary/5'
                      : isComplete
                        ? 'border-emerald-500/25 bg-emerald-500/[0.03]'
                        : 'border-border bg-background/60'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-black text-foreground leading-snug">{row.schoolName}</p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                          isComplete
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : row.drafts > 0
                              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {row.completionPct}%
                      </span>
                    </div>
                    {row.teachers.length > 0 && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        Teacher: {row.teachers.join(', ')}
                      </p>
                    )}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full transition-all ${isComplete ? 'bg-emerald-500' : 'bg-primary'}`}
                        style={{ width: `${row.completionPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                      <span className="text-emerald-700 dark:text-emerald-300">{row.published} published</span>
                      {row.drafts > 0 && (
                        <span className="text-amber-700 dark:text-amber-300">{row.drafts} draft{row.drafts === 1 ? '' : 's'}</span>
                      )}
                      {row.pending > 0 && (
                        <span className="text-muted-foreground">{row.pending} pending</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1 border-t border-border/60">
                    <button
                      type="button"
                      onClick={() => onSelectSchool(isSelected ? '' : row.schoolName)}
                      className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-black transition-colors ${
                        isSelected
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border bg-card text-foreground hover:bg-muted'
                      }`}
                    >
                      {isSelected ? '✓ Filtered' : 'View School'}
                    </button>
                    <Link
                      href={learnerReportHref('write', {
                        schoolId: row.schoolId ?? undefined,
                        term: term ?? undefined,
                        period: period ?? undefined,
                        from: 'results',
                      })}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-[11px] font-black text-primary hover:bg-primary/20"
                    >
                      <PencilSquareIcon className="h-3.5 w-3.5" />
                      Write
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
