import type { PromotionClassRow } from './class-promotion';
import { parseGrades } from './naming';
import { gradesOf } from './place-learner';

/** From this many children, one grade fills a class of its own. Smaller grades share. */
export const OWN_CLASS = 15;

/** A child who is here this school year. */
export type SettleChild = {
  id: string;
  class_id: string;
  grade: string;
  /** Was already in the class last year. A child put there this year was put there on purpose. */
  carried: boolean;
  /** Classes a person took this child out of this year. They are never sent back there. */
  not_in?: ReadonlySet<string>;
};
export type Fill = { from: string; to: string; grade: string; ids: string[] };
export type Split = { key: string; school_id: string; teacher_id: string; program_id: string | null; grade: string; from: string[]; ids: string[] };

/**
 * Where children should sit now that they have moved up. It works inside one teacher's own classes in
 * one school and one programme, so a move never changes who teaches a child.
 *
 * fills:  children left in last year's class go to the class made for their grade.
 * splits: a grade with enough children for a class, still sharing with other grades.
 */
export function settle(rooms: readonly PromotionClassRow[], children: readonly SettleChild[]): { fills: Fill[]; splits: Split[] } {
  const fills = new Map<string, Fill>();
  const splits: Split[] = [];
  const takes = new Map(rooms.map((room) => [room.id, parseGrades(room.name).length ? gradesOf(room) : []]));
  const groups = new Map<string, PromotionClassRow[]>();
  for (const room of rooms) {
    // A class whose name gives no grade, like one for apps, takes everybody and is left alone.
    if (!takes.get(room.id)!.length || !room.school_id || !room.teacher_id) continue;
    const key = [room.school_id, room.teacher_id, room.program_id ?? ''].join('|');
    groups.set(key, [...(groups.get(key) ?? []), room]);
  }
  const isOwn = (room: PromotionClassRow, grade: string) => takes.get(room.id)!.length === 1 && takes.get(room.id)![0] === grade;

  for (const [key, mine] of groups) {
    const inside = new Set(mine.map((room) => room.id));
    const kids = children.filter((child) => inside.has(child.class_id));
    for (const grade of [...new Set(kids.map((child) => child.grade))].sort()) {
      const same = kids.filter((child) => child.grade === grade);
      const own = mine.filter((room) => isOwn(room, grade));
      const covering = mine.filter((room) => takes.get(room.id)!.includes(grade));
      if (!own.length && same.length >= OWN_CLASS) {
        const elsewhere = rooms.some((room) => room.school_id === mine[0].school_id && isOwn(room, grade));
        const homes = [...new Set(same.map((child) => child.class_id))];
        const alone = homes.length === 1 && covering.some((room) => room.id === homes[0]) && kids.every((child) => child.class_id !== homes[0] || child.grade === grade);
        if (!elsewhere && !alone) {
          splits.push({ key: `${key}|${grade}`, school_id: mine[0].school_id!, teacher_id: mine[0].teacher_id!, program_id: mine[0].program_id ?? null, grade, from: homes, ids: same.map((child) => child.id) });
          continue;
        }
      }
      // Two classes that both fit are a question for a person, not a guess.
      const to = own.length ? (own.length === 1 ? own[0] : null) : covering.length === 1 ? covering[0] : null;
      if (!to) continue;
      for (const child of same) {
        if (!child.carried || takes.get(child.class_id)!.includes(grade) || child.not_in?.has(to.id)) continue;
        const at = `${child.class_id}|${to.id}|${grade}`;
        const fill = fills.get(at) ?? { from: child.class_id, to: to.id, grade, ids: [] };
        fill.ids.push(child.id);
        fills.set(at, fill);
      }
    }
  }
  return { fills: [...fills.values()], splits };
}
