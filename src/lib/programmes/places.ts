/**
 * Where a learner learns.
 *
 *   Home  — portal_users.class_id. One class. Joining a programme never changes it.
 *   Extra — a special programme or online class they also attend: an active line in the class register.
 *
 * The database answers the same question in learner_class_ids(); keep the two the same.
 */
export type LearnerPlace = { class_id: string; class_name: string; school_id: string | null; school_name: string | null; type: 'school' | 'online' | 'special'; home: boolean };

const one = (value: any) => (Array.isArray(value) ? value[0] : value) ?? null;

/** Classes beside the home class. Empty for almost every learner. */
export async function extraPlaces(db: any, learnerId: string, homeClassId: string | null): Promise<LearnerPlace[]> {
  const { data, error } = await db
    .from('class_term_rosters')
    .select('class_id, classes!inner(id, name, status, school_id, schools(name), academic_offerings!inner(enrollment_type))')
    .eq('student_id', learnerId)
    .eq('status', 'active')
    .eq('classes.status', 'active')
    .in('classes.academic_offerings.enrollment_type', ['special', 'online']);
  if (error) throw new Error(`classes this learner attends: ${error.message}`);
  const places = new Map<string, LearnerPlace>();
  for (const row of (data ?? []) as any[]) {
    const room = one(row.classes);
    if (!room || room.id === homeClassId) continue;
    places.set(room.id, {
      class_id: room.id, class_name: room.name, school_id: room.school_id ?? null, school_name: one(room.schools)?.name ?? null,
      type: one(room.academic_offerings)?.enrollment_type, home: false,
    });
  }
  return [...places.values()];
}

/** The same learner, seen as a member of another of their classes. */
export function learnerIn<T extends { class_id?: string | null }>(learner: T, place: LearnerPlace): T {
  return { ...learner, class_id: place.class_id, section_class: place.class_name, school_id: place.school_id, school_name: place.school_name, enrollment_type: place.type };
}

/** The learner once for home, and once for each extra class. A failed look-up never hides the home class. */
export async function learnerViews<T extends { id: string; class_id?: string | null }>(db: any, learner: T): Promise<T[]> {
  try {
    return [learner, ...(await extraPlaces(db, learner.id, learner.class_id ?? null)).map((place) => learnerIn(learner, place))];
  } catch (cause) {
    console.error('[places]', cause);
    return [learner];
  }
}

/** Ids of every class a learner is in: home first, then the programmes beside it. */
export async function learnerClassIds(db: any, learner: { id: string; class_id?: string | null }): Promise<string[]> {
  return (await learnerViews(db, learner)).map((view) => view.class_id).filter((id): id is string => !!id);
}

/** Is this learner in that class, at home or beside it? */
export async function learnerInClass(db: any, learner: { id: string; class_id?: string | null }, classId: string): Promise<boolean> {
  return learner.class_id === classId || (await learnerClassIds(db, learner)).includes(classId);
}
