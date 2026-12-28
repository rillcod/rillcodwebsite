export type Taker = { id: string; is_active: boolean; school_id: string | null; places: Array<{ school_id: string }> };
export type Taught = { id: string; school_id: string | null; teacher_id: string | null };

export const worksIn = (t: Taker, school: string) => t.school_id === school || t.places.some((p) => p.school_id === school);

/**
 * Who takes a class when its teacher leaves the school: somebody already in that school, the one with the fewest
 * classes there, then the fewest in all. Nobody is guessed from outside the school: a person chooses that.
 */
export function whoTakes(room: Taught, leaving: string, teachers: readonly Taker[], rooms: readonly Taught[]): string | null {
  const school = room.school_id;
  if (!school) return null;
  const load = (id: string, here: boolean) => rooms.filter((r) => r.teacher_id === id && (!here || r.school_id === school)).length;
  const able = teachers.filter((t) => t.id !== leaving && t.is_active && worksIn(t, school));
  able.sort((a, b) => load(a.id, true) - load(b.id, true) || load(a.id, false) - load(b.id, false) || a.id.localeCompare(b.id));
  return able[0]?.id ?? null;
}
