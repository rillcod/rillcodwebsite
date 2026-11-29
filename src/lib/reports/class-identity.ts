/**
 * Smart Class (Grade) vs Section (Cohort / Arm) identity resolution.
 *
 * Across Rillcod partner schools and bootcamps:
 * - `student_grade` represents the learner's school class level (e.g. "JSS 1", "Basic 4", "SS 2").
 * - `section_class` represents the Rillcod teaching section, arm, or cohort (e.g. "JSS 1A", "Teen Dev", "Python Cohort").
 *
 * Older reports or quick imports sometimes stored the school grade inside `section_class`
 * while leaving `student_grade` empty, or stored the exact same string ("JSS 1") in both fields,
 * causing report cards and broadsheets to print "Class: — / Section: JSS 1" or repeat "JSS 1" twice.
 */

export interface ResolvedClassIdentity {
  /** Resolved school class / grade label (e.g. "JSS 1", "Basic 4"), or null if none can be determined. */
  classLabel: string | null;
  /** Resolved section / arm / cohort label, or null when empty or identical to `classLabel`. */
  sectionLabel: string | null;
  /** Raw trimmed section string (even when identical to `classLabel`), useful when a single fallback label is needed. */
  rawSection: string | null;
  /** True when `sectionLabel` is non-empty and meaningfully distinct from `classLabel`. */
  hasDistinctSection: boolean;
  /** Compact combined label for tables/broadsheets, e.g. "JSS 1 · JSS 1A" or "JSS 1" or "Teen Dev". */
  combinedLabel: string;
}

const SCHOOL_GRADE_PREFIX_RE =
  /^(?:kg|kindergarten|nursery|pre[-\s]?nursery|reception|creche|basic|primary|pry|grade|year|jss|js|junior\s+secondary|ss|sss|senior\s+secondary)\s*\d+/i;

const CANONICAL_GRADE_EXTRACT_RE =
  /\b(KG\s*\d+|Nursery\s*\d+|Basic\s*\d+|Primary\s*\d+|Pry\s*\d+|Grade\s*\d+|Year\s*\d+|JSS\s*\d+|JS\s*\d+|SSS?\s*\d+)(?=[A-Za-z]?\b)/i;

function cleanLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return null;
  return trimmed;
}

function normalizeCompareKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^pry(\d+)/, 'primary$1')
    .replace(/^js(\d+)/, 'jss$1')
    .replace(/^sss(\d+)/, 'ss$1');
}

function normalizeExtractedGrade(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (/^js\s*\d+$/i.test(compact)) return compact.replace(/^js\s*/i, 'JSS ');
  if (/^jss\s*\d+$/i.test(compact)) return compact.replace(/^jss\s*/i, 'JSS ');
  if (/^sss?\s*\d+$/i.test(compact)) return compact.replace(/^sss?\s*/i, 'SS ');
  if (/^pry\s*\d+$/i.test(compact)) return compact.replace(/^pry\s*/i, 'Primary ');
  if (/^kg\s*\d+$/i.test(compact)) return compact.replace(/^kg\s*/i, 'KG ');
  return compact.replace(/^[a-z]+/i, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

/**
 * Infers a canonical school class/grade from a section name when `student_grade` is blank.
 * Example: "JSS 2A" -> "JSS 2", "Basic 4 - Coding" -> "Basic 4", "Teen Developers" -> null.
 */
export function inferGradeFromSection(sectionClass: unknown): string | null {
  const cleaned = cleanLabel(sectionClass);
  if (!cleaned) return null;
  if (SCHOOL_GRADE_PREFIX_RE.test(cleaned)) {
    const match = cleaned.match(CANONICAL_GRADE_EXTRACT_RE);
    if (match?.[1]) return normalizeExtractedGrade(match[1]);
  }
  const embedded = cleaned.match(CANONICAL_GRADE_EXTRACT_RE);
  if (embedded?.[1]) return normalizeExtractedGrade(embedded[1]);
  return null;
}

export function resolveReportClassIdentity(input: {
  studentGrade?: unknown;
  sectionClass?: unknown;
}): ResolvedClassIdentity {
  const explicitGrade = cleanLabel(input.studentGrade);
  const rawSection = cleanLabel(input.sectionClass);
  const inferredGrade = explicitGrade ? null : inferGradeFromSection(rawSection);
  const classLabel = explicitGrade || inferredGrade || null;

  const isSame =
    Boolean(classLabel && rawSection) &&
    normalizeCompareKey(classLabel!) === normalizeCompareKey(rawSection!);

  const sectionLabel = rawSection && !isSame ? rawSection : null;
  const hasDistinctSection = Boolean(sectionLabel);

  const combinedLabel =
    classLabel && sectionLabel
      ? `${classLabel} · ${sectionLabel}`
      : classLabel || rawSection || '—';

  return {
    classLabel,
    sectionLabel,
    rawSection,
    hasDistinctSection,
    combinedLabel,
  };
}
