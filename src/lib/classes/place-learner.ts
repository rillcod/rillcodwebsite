import { bulkClassCoversGrade, buildBulkPlacementPool } from '@/lib/students/bulk-placement';
import { pickDestinationClass, type PromotionClassRow } from './class-promotion';
import { SINGLE_GRADES } from './naming';

/** The class in school a class takes, when it takes only some of them. */
export function gradesOf(cls: PromotionClassRow | null | undefined): string[] {
  const all = SINGLE_GRADES.filter((g) => cls && bulkClassCoversGrade(cls, g));
  return all.length === SINGLE_GRADES.length ? [] : all;
}

/**
 * Where a new learner belongs, worked out from the school and the class in school. The closest class
 * comes first, and the teacher's own before another teacher's. Every class that fits is returned, so
 * a school with two of them is asked which one instead of being guessed for.
 */
export function placeLearner(classes: PromotionClassRow[], at: { schoolId: string; grade: string; teacherId?: string | null }) {
  const { pool } = buildBulkPlacementPool(classes.filter((c) => c.school_id === at.schoolId), { schoolId: at.schoolId });
  if (!at.grade) return { pick: null, fits: [] as PromotionClassRow[], others: pool };
  const pick = pickDestinationClass(pool, { schoolId: at.schoolId, targetGrade: at.grade, preferTeacherId: at.teacherId });
  const fits = pool.filter((c) => bulkClassCoversGrade(c, at.grade));
  return { pick, fits, others: pool.filter((c) => !fits.includes(c)) };
}
