'use client';

import { useMemo } from 'react';
import { termClassSummary, type TermStudent } from '@/lib/reports/term-students';

export type PastTermClass = ReturnType<typeof termClassSummary>[number];

/**
 * Classes as they were in a finished term. Classes are renamed and regrouped
 * each term, so last term's class is often missing from today's class list.
 */
export function PastTermClassPicker({ students, sessionLabel, selectedName, selectedSchoolId, loading, error, onRetry, onPick }: {
  students: TermStudent[];
  sessionLabel: string;
  selectedName: string;
  selectedSchoolId: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onPick: (cls: PastTermClass) => void;
}) {
  const classes = useMemo(() => termClassSummary(students), [students]);
  const schools = useMemo(() => {
    const map = new Map<string, PastTermClass[]>();
    for (const c of classes) map.set(c.school_name || 'No school', [...(map.get(c.school_name || 'No school') ?? []), c]);
    return [...map.entries()];
  }, [classes]);
  const selected = classes.find((c) => c.name === selectedName && (!selectedSchoolId || c.school_id === selectedSchoolId));
  const withResults = students.filter((s) => s.reports.length > 0).length;

  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
        <p>{error}</p>
        <button type="button" onClick={onRetry} className="min-h-10 rounded-lg border border-border bg-card px-3 text-xs font-bold">Try again</button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-sky-500/30 bg-sky-500/[0.06] p-3">
      <label className="block text-xs font-bold text-foreground" htmlFor="past-term-class">
        Classes as they were in {sessionLabel}
      </label>
      <select
        id="past-term-class"
        value={selected?.key ?? ''}
        disabled={loading || classes.length === 0}
        onChange={(e) => {
          const next = classes.find((c) => c.key === e.target.value);
          if (next) onPick(next);
        }}
        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground"
      >
        <option value="" disabled>
          {loading ? 'Loading classes…' : classes.length === 0 ? 'No class records for this term' : 'Choose a class…'}
        </option>
        {schools.map(([school, rows]) => (
          <optgroup key={school} label={school}>
            {rows.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name} ({[
                  `${c.published} published`,
                  c.drafts > 0 ? `${c.drafts} draft` : '',
                  `${c.students} students`,
                ].filter(Boolean).join(', ')})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {!loading && (
        <p className="text-xs text-muted-foreground">
          {withResults} student{withResults === 1 ? '' : 's'} had a result this term. Students who have changed class are listed under the class they were in then.
        </p>
      )}
    </div>
  );
}
