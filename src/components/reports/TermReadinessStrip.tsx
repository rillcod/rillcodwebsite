'use client';

import React from 'react';

export type ReadinessFilterTab = 'all' | 'missing' | 'unsaved' | 'saved';

export interface TermReadinessStripProps {
  totalStudents: number;
  scoredCount: number;
  publishedCount: number;
  missingCount: number;
  unsavedCount: number;
  savedCount: number;
  avgScore: number;
  highestScore: number;
  passRate: number;
  activeFilter: ReadinessFilterTab;
  onChangeFilter: (tab: ReadinessFilterTab) => void;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  showSearch: boolean;
}

/**
 * 1-Glance End-of-Term Readiness Strip for teachers:
 * visual progress bar (Published vs Scored vs Missing) + 1-tap filter tabs + live class stats.
 */
export function TermReadinessStrip({
  totalStudents,
  scoredCount,
  publishedCount,
  missingCount,
  unsavedCount,
  savedCount,
  avgScore,
  highestScore,
  passRate,
  activeFilter,
  onChangeFilter,
  searchQuery,
  onChangeSearch,
  showSearch,
}: TermReadinessStripProps) {
  const safeTotal = Math.max(1, totalStudents);
  const scoredPct = Math.min(100, Math.round((scoredCount / safeTotal) * 100));
  const publishedPct = Math.min(100, Math.round((publishedCount / safeTotal) * 100));
  const allDone = totalStudents > 0 && publishedCount >= totalStudents;

  return (
    <div className="border-b border-border bg-muted/20 px-3 py-2.5 space-y-2 text-[11px]">
      {/* Row 1: Visual Term Readiness Progress + Class Metrics */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="h-2 w-24 sm:w-32 shrink-0 rounded-full bg-border overflow-hidden relative" aria-hidden="true">
            <div
              className="absolute inset-y-0 left-0 bg-primary/45 transition-all"
              style={{ width: `${scoredPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-emerald-600 transition-all"
              style={{ width: `${publishedPct}%` }}
            />
          </div>
          <span className="font-black text-foreground tabular-nums truncate">
            {allDone
              ? `✓ All ${totalStudents} Published`
              : `${scoredCount}/${totalStudents} Scored · ${publishedCount} Published${missingCount > 0 ? ` · ${missingCount} Missing` : ''}`}
          </span>
        </div>

        {scoredCount > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-bold text-muted-foreground tabular-nums">
            <span>
              Avg: <strong className="text-foreground">{avgScore}/100</strong>
            </span>
            <span>
              Top: <strong className="text-emerald-700 dark:text-emerald-400">{highestScore}/100</strong>
            </span>
            <span>
              Pass: <strong className="text-foreground">{passRate}%</strong>
            </span>
          </div>
        )}
      </div>

      {/* Row 2: 1-Tap Filter Pills + Quick Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${totalStudents})` },
              { id: 'missing', label: `Missing (${missingCount})` },
              { id: 'unsaved', label: `Unsaved (${unsavedCount})` },
              { id: 'saved', label: `Saved (${savedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeFilter(tab.id)}
              className={`min-h-7 rounded-lg px-2.5 py-1 font-black transition-colors touch-manipulation ${
                activeFilter === tab.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {showSearch && (
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Find student…"
            aria-label="Filter students in batch score sheet"
            className="h-7 w-full sm:w-40 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        )}
      </div>
    </div>
  );
}
