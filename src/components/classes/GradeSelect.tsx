'use client';

import { SINGLE_GRADES } from '@/lib/classes/naming';

const LEVELS = [['Nursery', 'Nursery'], ['Primary', 'Basic'], ['Junior secondary', 'JSS'], ['Senior secondary', 'SS']] as const;

/** The classes schools know, in the groups schools know: Nursery, Primary, Junior and Senior. */
export function SchoolClassOptions({ without = [] }: { without?: readonly string[] }) {
  return <>{LEVELS.map(([label, start]) => {
    const some = SINGLE_GRADES.filter((g) => g.startsWith(`${start} `) && !without.includes(g));
    return some.length > 0 && <optgroup key={label} label={label}>{some.map((g) => <option key={g} value={g}>{g}</option>)}</optgroup>;
  })}</>;
}

/** The sections schools use to split one class. */
export const SCHOOL_SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'Gold', 'Silver', 'Diamond', 'Ruby', 'Emerald', 'Pearl', 'Blue', 'Red', 'Green', 'Yellow', 'Science', 'Art', 'Commercial'] as const;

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
      aria-label={`Class in school for ${name}`}
      value={value}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
      className={`min-h-11 w-28 shrink-0 rounded-lg border bg-background px-2 text-base font-semibold text-foreground disabled:opacity-60 sm:text-sm ${value ? 'border-border' : 'border-amber-500'}`}
    >
      {!value && <option value="">Class?</option>}
      {value && !all.includes(value) && <option value={value}>{value}</option>}
      {first.length > 0 && <optgroup label="This class">{first.map((g) => <option key={g} value={g}>{g}</option>)}</optgroup>}
      <SchoolClassOptions without={first} />
    </select>
  );
}
