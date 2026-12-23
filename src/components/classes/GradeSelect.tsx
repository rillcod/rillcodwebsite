'use client';

import { SINGLE_GRADES } from '@/lib/classes/naming';

/** A learner's grade, changed where it is shown. The class's own grades come first; any grade can be chosen. */
export function GradeSelect({ name, value, first, disabled, onChange }: {
  name: string;
  value: string;
  /** The grades this class has. */
  first: readonly string[];
  disabled?: boolean;
  onChange: (grade: string) => void;
}) {
  const all: readonly string[] = SINGLE_GRADES;
  return (
    <select
      aria-label={`Grade for ${name}`}
      value={value}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
      className={`min-h-11 w-28 shrink-0 rounded-lg border bg-background px-2 text-base font-semibold text-foreground disabled:opacity-60 sm:text-sm ${value ? 'border-border' : 'border-amber-500'}`}
    >
      {!value && <option value="">Grade?</option>}
      {value && !all.includes(value) && <option value={value}>{value}</option>}
      {first.length > 0 && <optgroup label="This class">{first.map((g) => <option key={g} value={g}>{g}</option>)}</optgroup>}
      <optgroup label={first.length ? 'Other grades' : 'Grades'}>{all.filter((g) => !first.includes(g)).map((g) => <option key={g} value={g}>{g}</option>)}</optgroup>
    </select>
  );
}
