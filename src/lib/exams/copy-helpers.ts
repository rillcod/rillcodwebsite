/**
 * Smart helpers for copying exams across classes, arms, and sections.
 */

const GRADE_OR_ARM_RE =
  /\b((?:KG|Nursery|Basic|Primary|Pry|Grade|Year|JSS|JS|SSS?)\s*\d+(?:\s*[A-Za-z])?)\b/i;

/**
 * Extracts a short, human-readable class label from verbose Rillcod class names.
 * Example: "Word of Faith · Teen Dev · JSS 2A" -> "JSS 2A"
 *          "Basic 5 Gold" -> "Basic 5 Gold"
 */
export function compactClassDisplayName(rawName: string | null | undefined): string {
  const cleaned = String(rawName ?? '').trim();
  if (!cleaned) return '';
  if (cleaned.includes('·')) {
    const parts = cleaned.split('·').map((p) => p.trim()).filter(Boolean);
    const gradePart = parts.find((p) => GRADE_OR_ARM_RE.test(p));
    if (gradePart) return gradePart;
    return parts[parts.length - 1] || cleaned;
  }
  return cleaned;
}

/**
 * Smartly renames a copied exam title for the target class/section.
 * - If the source class name appears in the title, replaces it with the target class name.
 * - Else if a grade/arm token (e.g. "Basic 4", "JSS 1A") appears in the title, swaps it.
 * - Else appends " — <Target Class>".
 */
export function smartRenameExamTitle(
  sourceTitle: string,
  sourceClassName: string | null | undefined,
  targetClassName: string,
  customTitle?: string | null,
): string {
  const targetShort = compactClassDisplayName(targetClassName) || targetClassName.trim();
  if (customTitle && customTitle.trim()) {
    const baseCustom = customTitle.trim();
    if (!targetShort) return baseCustom;
    return baseCustom.toLowerCase().includes(targetShort.toLowerCase())
      ? baseCustom
      : `${baseCustom} — ${targetShort}`;
  }

  const cleanSource = sourceTitle.trim();
  if (!targetShort) return `${cleanSource} (Copy)`;

  const sourceShort = compactClassDisplayName(sourceClassName);
  if (sourceShort && sourceShort.toLowerCase() !== targetShort.toLowerCase()) {
    const escaped = sourceShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactRe = new RegExp(escaped, 'i');
    if (exactRe.test(cleanSource)) {
      return cleanSource.replace(exactRe, targetShort);
    }
  }

  // Fallback: swap any grade/arm token embedded in the source title
  const match = cleanSource.match(GRADE_OR_ARM_RE);
  if (match?.[1] && match[1].toLowerCase() !== targetShort.toLowerCase()) {
    return cleanSource.replace(GRADE_OR_ARM_RE, targetShort);
  }

  if (cleanSource.toLowerCase().includes(targetShort.toLowerCase())) {
    return `${cleanSource} (Copy)`;
  }

  return `${cleanSource} — ${targetShort}`;
}

/**
 * Fisher-Yates shuffle returning a new array without mutating input.
 * Used when copying exams across sibling arms (e.g. JSS 1A -> JSS 1B, JSS 1C)
 * to deter cross-class answer sharing.
 */
export function shuffleCopyItems<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
