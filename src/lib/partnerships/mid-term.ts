/**
 * Smart academic term window & mid-term joiner calculations for partnership terms.
 *
 * Many partner schools sign on during an active term rather than on Day 1.
 * This pure helper calculates where in the term a school is starting, how many
 * weeks remain, and a clean pro-rata fee suggestion without ever forcing it.
 */

export type TermWindowInput = {
  start_date: string | null;
  end_date: string | null;
  term_label?: string | null;
  academic_year?: string | null;
};

export type TermWindowAnalysis = {
  totalWeeks: number;
  elapsedWeeks: number;
  remainingWeeks: number;
  currentWeek: number;
  fraction: number;
  isMidTerm: boolean;
  summaryLabel: string;
};

const MS_PER_DAY = 86_400_000;

function parseIsoDay(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const clean = String(iso).slice(0, 10);
  const ms = Date.parse(`${clean}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function toIsoDay(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Find the currently active term (by date range or `is_current`) and the next upcoming term.
 */
export function resolveActiveAndNextTerms<
  T extends TermWindowInput & { id: string; is_current?: boolean },
>(terms: T[], todayIso: string = toIsoDay()): { active: T | null; next: T | null } {
  const todayMs = parseIsoDay(todayIso);

  const byRange =
    todayMs != null
      ? terms.find((t) => {
          const s = parseIsoDay(t.start_date);
          const e = parseIsoDay(t.end_date);
          return s != null && e != null && todayMs >= s && todayMs <= e;
        }) ?? null
      : null;

  const active = byRange ?? terms.find((t) => t.is_current) ?? null;

  const upcoming = terms
    .filter((t) => {
      if (active && t.id === active.id) return false;
      const s = parseIsoDay(t.start_date);
      return s != null && (todayMs == null || s > todayMs);
    })
    .sort((a, b) => (parseIsoDay(a.start_date) ?? 0) - (parseIsoDay(b.start_date) ?? 0));

  return { active, next: upcoming[0] ?? null };
}

/**
 * Analyze a term window for a given effective start date.
 * Returns null if the term has no usable start/end dates.
 */
export function analyzeTermWindow(
  term: TermWindowInput | null | undefined,
  effectiveFromIso?: string | null,
  todayIso: string = toIsoDay(),
): TermWindowAnalysis | null {
  if (!term) return null;
  const startMs = parseIsoDay(term.start_date);
  const endMs = parseIsoDay(term.end_date);
  if (startMs == null || endMs == null || endMs <= startMs) return null;

  const totalDays = Math.max(7, Math.round((endMs - startMs) / MS_PER_DAY) + 1);
  const totalWeeks = Math.max(1, Math.round(totalDays / 7));

  const chosenMs = parseIsoDay(effectiveFromIso) ?? parseIsoDay(todayIso) ?? startMs;
  const clampedMs = Math.min(Math.max(chosenMs, startMs), endMs);

  const elapsedDays = Math.max(0, Math.floor((clampedMs - startMs) / MS_PER_DAY));
  const elapsedWeeks = Math.min(totalWeeks - 1, Math.floor(elapsedDays / 7));
  const remainingWeeks = Math.max(1, totalWeeks - elapsedWeeks);
  const currentWeek = Math.min(totalWeeks, elapsedWeeks + 1);
  const isMidTerm = elapsedDays >= 7 && clampedMs < endMs;
  const fraction = remainingWeeks / totalWeeks;
  const pct = Math.round(fraction * 100);

  const summaryLabel = isMidTerm
    ? `Mid-term start · Week ${currentWeek} of ${totalWeeks} (${remainingWeeks} wk${remainingWeeks === 1 ? '' : 's'} left · ${pct}%)`
    : `Full term · ${totalWeeks} week${totalWeeks === 1 ? '' : 's'}`;

  return {
    totalWeeks,
    elapsedWeeks,
    remainingWeeks,
    currentWeek,
    fraction,
    isMidTerm,
    summaryLabel,
  };
}

/**
 * Suggest a clean pro-rata fee for a mid-term joiner.
 * Rounds to the nearest 500 for typical Naira amounts (>= 2,000), or nearest 10 for smaller currencies.
 */
export function suggestProRataAmount(
  fullAmount: number,
  remainingWeeks: number,
  totalWeeks: number,
): number {
  if (!Number.isFinite(fullAmount) || fullAmount <= 0) return 0;
  if (!Number.isFinite(totalWeeks) || totalWeeks <= 0) return fullAmount;
  const clampedRemaining = Math.min(Math.max(1, remainingWeeks), totalWeeks);
  if (clampedRemaining >= totalWeeks) return Math.round(fullAmount);

  const raw = (fullAmount * clampedRemaining) / totalWeeks;
  if (fullAmount >= 2000) {
    return Math.max(500, Math.round(raw / 500) * 500);
  }
  return Math.max(1, Math.round(raw / 10) * 10);
}

/**
 * Plain-English note recorded on mid-term deals so invoices and MoUs explain the start point.
 */
export function buildMidTermNote(
  term: TermWindowInput,
  analysis: TermWindowAnalysis,
): string {
  const period = [term.term_label, term.academic_year].filter(Boolean).join(', ');
  const suffix = period ? ` in ${period}` : '';
  return `Mid-term onboarding: Week ${analysis.currentWeek} of ${analysis.totalWeeks} (${analysis.remainingWeeks} week${analysis.remainingWeeks === 1 ? '' : 's'} remaining${suffix}).`;
}
