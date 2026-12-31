/** A weekly project written for a class. It is open once its lesson has been marked as taught. */
export type SetProject = { id: string; class_id: string | null; term_id: string | null; title: string | null; is_active: boolean | null; curriculum_week_number: number | null };
type Handed = { assignment_id: string; grade: number | null; status: string | null };
export type ClassProjects = {
  set: number; open: number; handedIn: number; marked: number; toMark: number;
  /** The first project learners cannot see yet. */
  next: { title: string; week: number | null } | null;
};

/** Where one class stands with its weekly projects this term. */
export function projectsOfClass(projects: readonly SetProject[], work: readonly Handed[]): ClassProjects {
  const open = new Set(projects.filter((one) => one.is_active).map((one) => one.id));
  const handed = work.filter((one) => open.has(one.assignment_id) && !['draft', 'missing'].includes(one.status ?? ''));
  const marked = handed.filter((one) => one.grade != null).length;
  const next = projects.filter((one) => !one.is_active).sort((a, b) => (a.curriculum_week_number ?? 99) - (b.curriculum_week_number ?? 99))[0];
  return {
    set: projects.length, open: open.size, handedIn: handed.length, marked, toMark: handed.length - marked,
    next: next ? { title: next.title?.trim() || 'The next project', week: next.curriculum_week_number } : null,
  };
}
