'use client';

import { FilterTabs, PILL, SearchBox } from '@/components/reports/builder/ResultScreens';

export type ReadinessFilterTab = 'all' | 'missing' | 'unsaved' | 'saved';

/** Finds a learner on the marks sheet and says in one line how the class did. */
export function TermReadinessStrip({ totalStudents, scoredCount, missingCount, unsavedCount, savedCount, avgScore, highestScore, passRate, activeFilter, onChangeFilter, searchQuery, onChangeSearch }: {
  totalStudents: number;
  scoredCount: number;
  missingCount: number;
  unsavedCount: number;
  savedCount: number;
  avgScore: number;
  highestScore: number;
  passRate: number;
  activeFilter: ReadinessFilterTab;
  onChangeFilter: (tab: ReadinessFilterTab) => void;
  searchQuery: string;
  onChangeSearch: (words: string) => void;
}) {
  return (
    <div className="space-y-2 border-b border-border px-4 py-3">
      {totalStudents > 6 && (
        <div className="flex flex-col gap-2 lg:flex-row-reverse lg:items-center">
          <FilterTabs value={activeFilter} onChange={onChangeFilter} tabs={[['all', 'All', totalStudents], ['missing', 'No marks', missingCount], ['unsaved', 'Not saved', unsavedCount], ['saved', 'Saved', savedCount]]} />
          <SearchBox label="Find a learner on this sheet" value={searchQuery} onChange={onChangeSearch} />
        </div>
      )}
      {scoredCount > 0 && (
        <p className="flex flex-wrap gap-2">
          <span className={`${PILL} border-primary/25 bg-primary/10 text-primary`}>Average {avgScore}</span>
          <span className={`${PILL} border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200`}>Highest {highestScore}</span>
          <span className={`${PILL} border-border bg-muted text-foreground`}>{passRate}% passed</span>
        </p>
      )}
    </div>
  );
}
