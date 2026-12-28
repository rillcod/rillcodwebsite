// Central academic-session identity for all report / coverage / builder paths.
// Nigerian school calendar: Sept–Aug, three positional terms.
//
// HARD RULE: a session is ALWAYS the pair (academic year + term label).
// "Second Term" and "Third Term" are never interchangeable.
// "First Term 2025/2026" and "First Term 2026/2027" are never interchangeable.
// All write / coverage / filter logic must go through these helpers — do not
// re-derive term/year comparisons ad hoc in UI or API routes.

export const ACADEMIC_TERM_OPTIONS = [
  'First Term',
  'Second Term',
  'Third Term',
  'Mid-Term',
  'Termly',
  'Annual',
] as const;

export type PositionalTermLabel = 'First Term' | 'Second Term' | 'Third Term';
export type AcademicTermLabel = (typeof ACADEMIC_TERM_OPTIONS)[number];

/** Immutable session identity — the only safe unit for storage and matching. */
export type AcademicSession = {
  termLabel: string;
  periodLabel: string; // e.g. "2025/2026"
};

const TERM_RANK: Record<string, number> = {
  'first term': 1,
  'mid-term': 1.5,
  'second term': 2,
  'third term': 3,
  termly: 4,
  annual: 5,
};

const POSITIONAL = new Set(['first term', 'second term', 'third term']);

export function normalizeTermLabel(term: string | null | undefined): string {
  return String(term ?? '').trim();
}

export function normalizePeriodLabel(period: string | null | undefined): string {
  return String(period ?? '').trim();
}

export function termRank(term: string | null | undefined): number {
  return TERM_RANK[normalizeTermLabel(term).toLowerCase()] ?? 0;
}

export function isPositionalTerm(term: string | null | undefined): boolean {
  return POSITIONAL.has(normalizeTermLabel(term).toLowerCase());
}

/** Starting calendar year of "2025/2026" → 2025. */
export function academicYearStart(period: string | null | undefined): number {
  const m = normalizePeriodLabel(period).match(/(\d{4})/);
  return m ? parseInt(m[1], 10) : 0;
}

/** Canonical opaque key used for maps, dedupe, logs. Never reverse-engineer. */
export function sessionIdentityKey(
  termOrSession: string | AcademicSession | null | undefined,
  period?: string | null,
): string {
  if (termOrSession && typeof termOrSession === 'object') {
    return `${normalizePeriodLabel(termOrSession.periodLabel)}|${normalizeTermLabel(termOrSession.termLabel)}`;
  }
  return `${normalizePeriodLabel(period)}|${normalizeTermLabel(termOrSession as string)}`;
}

/** Exact identity match — Second ≠ Third; same term label across years ≠ same session. */
export function sessionsEqual(
  a: AcademicSession | { report_term?: string | null; report_period?: string | null } | null | undefined,
  b: AcademicSession | { report_term?: string | null; report_period?: string | null } | null | undefined,
): boolean {
  if (!a || !b) return false;
  const left = toSession(a);
  const right = toSession(b);
  if (!left.termLabel || !left.periodLabel || !right.termLabel || !right.periodLabel) return false;
  return sessionIdentityKey(left) === sessionIdentityKey(right);
}

export function toSession(
  input:
    | AcademicSession
    | { report_term?: string | null; report_period?: string | null; termLabel?: string; periodLabel?: string }
    | null
    | undefined,
): AcademicSession {
  if (!input) return { termLabel: '', periodLabel: '' };
  if ('termLabel' in input || 'periodLabel' in input) {
    return {
      termLabel: normalizeTermLabel((input as AcademicSession).termLabel),
      periodLabel: normalizePeriodLabel((input as AcademicSession).periodLabel),
    };
  }
  return {
    termLabel: normalizeTermLabel((input as { report_term?: string | null }).report_term),
    periodLabel: normalizePeriodLabel((input as { report_period?: string | null }).report_period),
  };
}

type ReportLike = {
  report_term?: string | null;
  report_period?: string | null;
  is_published?: boolean | null;
  updated_at?: string | null;
};

/** Newest-first: year → term → published → updated_at. */
export function compareReportsByPeriodDesc(a: ReportLike, b: ReportLike): number {
  const yearDiff = academicYearStart(b.report_period) - academicYearStart(a.report_period);
  if (yearDiff !== 0) return yearDiff;
  const termDiff = termRank(b.report_term) - termRank(a.report_term);
  if (termDiff !== 0) return termDiff;
  const pubDiff = Number(b.is_published ?? false) - Number(a.is_published ?? false);
  if (pubDiff !== 0) return pubDiff;
  return (b.updated_at ?? '').localeCompare(a.updated_at ?? '');
}

/** Compare two sessions chronologically: negative if a is before b. */
export function compareSessions(a: AcademicSession, b: AcademicSession): number {
  const yearDiff = academicYearStart(a.periodLabel) - academicYearStart(b.periodLabel);
  if (yearDiff !== 0) return yearDiff;
  return termRank(a.termLabel) - termRank(b.termLabel);
}

// ── Live calendar ────────────────────────────────────────────────────────────

/**
 * The day each term starts, as in `academic_terms`. A term runs until the next one
 * starts, holidays included, which is the same rule the database uses
 * (`live_academic_term_id`). Turning by the month put the screens on Second Term
 * from 1 January while the database refused its results until the 8th.
 */
const TERM_STARTS: ReadonlyArray<[number, PositionalTermLabel]> = [
  [901, 'First Term'],
  [430, 'Third Term'],
  [108, 'Second Term'],
];

export type TermStart = { term_label: string; academic_year: string; start_date: string | null };
/** One copy for the whole process: the server is built in separate bundles. */
const shared = globalThis as typeof globalThis & { __rillcodTermStarts?: Map<string, string> };

/** The dates saved in Settings. Read when the server starts and when a page opens. */
export function rememberTermStarts(rows: readonly TermStart[]): void {
  const starts = new Map(rows.flatMap((r) => (r.start_date ? [[`${r.academic_year}|${r.term_label}`, String(r.start_date).slice(0, 10)] as const] : [])));
  if (starts.size) shared.__rillcodTermStarts = starts;
}

/** The usual dates give the term; the saved dates then move it by one if they differ. */
export function liveAcademicSession(now = new Date()): AcademicSession {
  const month = now.getMonth() + 1;
  const day = month * 100 + now.getDate();
  // Before the first start of the calendar year it is still last September's term.
  const termLabel = TERM_STARTS.find(([start]) => day >= start)?.[1] ?? 'First Term';
  const first = month >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  const usual: AcademicSession = { termLabel, periodLabel: `${first}/${first + 1}` };

  const starts = shared.__rillcodTermStarts;
  if (!starts) return usual;
  const today = `${now.getFullYear()}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const startOf = (s: AcademicSession) => starts.get(`${s.periodLabel}|${s.termLabel}`);
  const own = startOf(usual);
  if (own && own > today) return priorAcademicSession(usual);
  const next = nextAcademicSession(usual);
  const nextStart = startOf(next);
  return nextStart && nextStart <= today ? next : usual;
}

export function getCurrentTermLabel(now = new Date()): PositionalTermLabel {
  return liveAcademicSession(now).termLabel as PositionalTermLabel;
}

/** Current academic session string on the Sept–Aug calendar (e.g. "2025/2026"). */
export function getCurrentAcademicYear(now = new Date()): string {
  return liveAcademicSession(now).periodLabel;
}

/** How long after a term begins a new result may still belong to the term before. */
const LATE_RESULT_DAYS = 21;
export type TermAsk = { live: AcademicSession; before: AcademicSession; days: number };

/** The question to ask before a new result is saved in a term that has only just begun. */
export function whichTermAsk(now = new Date()): TermAsk | null {
  const live = liveAcademicSession(now);
  const year = academicYearStart(live.periodLabel) + (live.termLabel === 'First Term' ? 0 : 1);
  const usual = TERM_STARTS.find(([, label]) => label === live.termLabel)![0];
  const saved = shared.__rillcodTermStarts?.get(`${live.periodLabel}|${live.termLabel}`);
  const [y, m, d] = saved ? saved.split('-').map(Number) : [year, Math.floor(usual / 100), usual % 100];
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(y, m - 1, d)) / 86_400_000);
  return days >= 0 && days < LATE_RESULT_DAYS ? { live, before: priorAcademicSession(live), days } : null;
}

/**
 * The academic year in force. A year typed into Settings long ago never holds the
 * platform back: once a new session starts, the calendar wins.
 */
export function academicYearInForce(saved: string | null | undefined, now = new Date()): string {
  const live = getCurrentAcademicYear(now);
  return academicYearStart(saved) > academicYearStart(live) ? normalizePeriodLabel(saved) : live;
}

export function academicYearOptions(now = new Date()): string[] {
  const base = now.getMonth() + 1 >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  return [base - 3, base - 2, base - 1, base, base + 1].map((y) => `${y}/${y + 1}`);
}

export type SelectableAcademicSession = {
  termLabel: PositionalTermLabel;
  periodLabel: string;
  isLive: boolean;
  isPrevious: boolean;
  label: string;
};

/**
 * Returns the live academic session plus the preceding positional terms in
 * reverse-chronological order (e.g. Current Term, Previous Term, and earlier
 * terms) for 1-tap term retrieval and term-reassignment pickers.
 */
export function recentSelectableSessions(
  now = new Date(),
  count = 6,
): SelectableAcademicSession[] {
  const live = liveAcademicSession(now);
  const items: SelectableAcademicSession[] = [];
  let cursor: AcademicSession = { ...live };
  const total = Math.max(1, Math.min(12, count));
  for (let i = 0; i < total; i += 1) {
    items.push({
      termLabel: cursor.termLabel as PositionalTermLabel,
      periodLabel: cursor.periodLabel,
      isLive: i === 0,
      isPrevious: i === 1,
      label: `${cursor.termLabel} · ${cursor.periodLabel}`,
    });
    cursor = priorAcademicSession(cursor);
  }
  return items;
}

/**
 * True when saved session is BEHIND the live calendar.
 * Future sessions (e.g. next-year First Term while still in current Third) are NOT stale.
 */
export function isStaleAcademicSession(
  savedTerm: string | null | undefined,
  savedPeriod: string | null | undefined,
  currentTerm: string = getCurrentTermLabel(),
  currentPeriod: string = getCurrentAcademicYear(),
): boolean {
  const saved = toSession({ report_term: savedTerm, report_period: savedPeriod });
  const live = toSession({ termLabel: currentTerm, periodLabel: currentPeriod });
  if (!saved.termLabel || !saved.periodLabel) return true;

  const savedY = academicYearStart(saved.periodLabel);
  const liveY = academicYearStart(live.periodLabel);
  if (savedY > 0 && liveY > 0 && savedY < liveY) return true;
  // Same year, older positional term (Second while live is Third).
  if (saved.periodLabel === live.periodLabel && saved.termLabel !== live.termLabel) {
    const a = termRank(saved.termLabel);
    const b = termRank(live.termLabel);
    if (a > 0 && b > 0 && a < b) return true;
  }
  return false;
}

/**
 * True when a saved session sits a whole academic year AHEAD of the live one.
 *
 * The mirror of isStaleAcademicSession, which by design only looks backwards.
 * That left one direction unwatched: the report builder offers five academic
 * years, and choosing the row below the right one files into NEXT session with
 * the same term label — so the screen reads correctly and only the year is
 * wrong. 76 reports drifted that way, 60 of them filed six months before their
 * session opened and already published to parents.
 *
 * A later term within the SAME year is not counted: writing up Third Term while
 * the calendar still says Second is ordinary end-of-term work.
 */
export function isFutureAcademicSession(
  savedTerm: string | null | undefined,
  savedPeriod: string | null | undefined,
  currentTerm: string = getCurrentTermLabel(),
  currentPeriod: string = getCurrentAcademicYear(),
): boolean {
  const saved = toSession({ report_term: savedTerm, report_period: savedPeriod });
  const live = toSession({ termLabel: currentTerm, periodLabel: currentPeriod });
  if (!saved.termLabel || !saved.periodLabel) return false;

  const savedY = academicYearStart(saved.periodLabel);
  const liveY = academicYearStart(live.periodLabel);
  const savedR = termRank(saved.termLabel);
  const liveR = termRank(live.termLabel);
  if (savedY <= 0 || liveY <= 0 || savedR <= 0 || liveR <= 0) return false;

  // Sessions laid end to end: three terms per academic year.
  const ahead = (savedY * 3 + savedR) - (liveY * 3 + liveR);

  // ANY session ahead of live counts, including the very next one.
  //
  // This began at `>= 2`, to keep preparing next year's First Term during the
  // current Third — which resolveSessionForWrite had always permitted. That
  // allowance is now gone: a score cannot belong to a term nobody has taught
  // yet, and the database refuses it outright
  // (guard_report_session_not_far_future). Leaving one session ahead legal here
  // would only mean the app waved a write through for Postgres to reject with a
  // raw error, instead of quietly correcting it to the live session.
  return ahead >= 1;
}

/** Where a session sits relative to the live calendar. */
export function academicSessionDrift(
  savedTerm: string | null | undefined,
  savedPeriod: string | null | undefined,
  currentTerm: string = getCurrentTermLabel(),
  currentPeriod: string = getCurrentAcademicYear(),
): 'behind' | 'live' | 'ahead' {
  if (isStaleAcademicSession(savedTerm, savedPeriod, currentTerm, currentPeriod)) return 'behind';
  if (isFutureAcademicSession(savedTerm, savedPeriod, currentTerm, currentPeriod)) return 'ahead';
  return 'live';
}

/**
 * Resolve what session a write should land on.
 * - Default: roll stale prior sessions up to live (Samuel fix), and pull a
 *   session that is a year ahead back DOWN to live for the same reason — a
 *   write cannot belong to a session that has not started.
 * - allowBackfill: keep the requested prior session (intentional unlock).
 * Never invent a hybrid identity (e.g. Third Term + previous year).
 */
export function resolveSessionForWrite(
  requestedTerm: string | null | undefined,
  requestedPeriod: string | null | undefined,
  opts?: { allowBackfill?: boolean; live?: AcademicSession; now?: Date },
): { session: AcademicSession; rolled: boolean } {
  const live = opts?.live ?? liveAcademicSession(opts?.now);
  const requested = toSession({ report_term: requestedTerm, report_period: requestedPeriod });
  if (opts?.allowBackfill) {
    return {
      session: {
        termLabel: requested.termLabel || live.termLabel,
        periodLabel: requested.periodLabel || live.periodLabel,
      },
      rolled: false,
    };
  }
  if (isStaleAcademicSession(requested.termLabel, requested.periodLabel, live.termLabel, live.periodLabel)) {
    return { session: { ...live }, rolled: true };
  }
  // A year ahead is corrected the same way. allowBackfill deliberately does not
  // cover this: backfilling means recording the PAST, never the future.
  if (isFutureAcademicSession(requested.termLabel, requested.periodLabel, live.termLabel, live.periodLabel)) {
    return { session: { ...live }, rolled: true };
  }
  return {
    session: {
      termLabel: requested.termLabel || live.termLabel,
      periodLabel: requested.periodLabel || live.periodLabel,
    },
    rolled: false,
  };
}

/**
 * True when an UPDATE on `existing` with `next` would destroy a prior session's history.
 * Callers MUST retarget (dedupe/insert current) instead of rewriting in place.
 */
export function wouldRewriteSessionIdentity(
  existing: { report_term?: string | null; report_period?: string | null } | null | undefined,
  next: AcademicSession,
): boolean {
  if (!existing) return false;
  const prev = toSession(existing);
  if (!prev.termLabel || !prev.periodLabel) return false;
  return !sessionsEqual(prev, next);
}

/**
 * PostgREST OR filter: match by canonical term_id OR exact (term + period) labels.
 * Keeps Second/Third and year boundaries strict while still finding legacy rows.
 */
export function coverageSessionOrFilter(input: {
  termId?: string | null;
  termLabel?: string | null;
  periodLabel?: string | null;
}): string | null {
  const termId = String(input.termId ?? '').trim();
  const term = normalizeTermLabel(input.termLabel);
  const period = normalizePeriodLabel(input.periodLabel);
  if (termId && term && period) {
    return `term_id.eq.${termId},and(report_term.eq."${term}",report_period.eq."${period}")`;
  }
  return null;
}

/** Human display: "2025/2026 · Third Term". */
export function formatAcademicSession(session: AcademicSession): string {
  const s = toSession(session);
  if (!s.periodLabel && !s.termLabel) return '';
  if (!s.periodLabel) return s.termLabel;
  if (!s.termLabel) return s.periodLabel;
  return `${s.periodLabel} · ${s.termLabel}`;
}

// ── Finance / class adapters (start-year storage vs full period label) ────────

/** "2025/2026" → "2025"; also accepts bare "2025". */
export function periodStartYear(period: string | null | undefined): string {
  const n = academicYearStart(period);
  return n > 0 ? String(n) : '';
}

/** "2025" or "2025/2026" → canonical "2025/2026". */
export function periodFromStartYear(yearOrPeriod: string | number | null | undefined): string {
  const raw = String(yearOrPeriod ?? '').trim();
  if (!raw) return '';
  if (raw.includes('/')) return normalizePeriodLabel(raw);
  const y = parseInt(raw.replace(/\D/g, '').slice(0, 4), 10);
  if (!Number.isFinite(y) || y < 2000) return '';
  return `${y}/${y + 1}`;
}

export function termNumberFromLabel(label: string | null | undefined): '1' | '2' | '3' {
  const rank = termRank(label);
  if (rank >= 2.5) return '3';
  if (rank >= 2) return '2';
  if (rank >= 1) return '1';
  const l = normalizeTermLabel(label).toLowerCase();
  if (l.includes('third')) return '3';
  if (l.includes('second')) return '2';
  return '1';
}

export function labelFromTermNumber(termNumber: string | number | null | undefined): PositionalTermLabel {
  const n = String(termNumber ?? '').trim();
  if (n === '3') return 'Third Term';
  if (n === '2') return 'Second Term';
  return 'First Term';
}

/** Advance one positional school term (Third → next year's First). */
export function nextAcademicSession(session: AcademicSession): AcademicSession {
  const s = toSession(session);
  const start = academicYearStart(s.periodLabel) || academicYearStart(getCurrentAcademicYear());
  const num = parseInt(termNumberFromLabel(s.termLabel), 10);
  if (num < 3) {
    return {
      termLabel: labelFromTermNumber(num + 1),
      periodLabel: `${start}/${start + 1}`,
    };
  }
  return {
    termLabel: 'First Term',
    periodLabel: `${start + 1}/${start + 2}`,
  };
}

/** Prior positional school term (First → previous year's Third). */
export function priorAcademicSession(session: AcademicSession): AcademicSession {
  const s = toSession(session);
  const start = academicYearStart(s.periodLabel) || academicYearStart(getCurrentAcademicYear());
  const num = parseInt(termNumberFromLabel(s.termLabel), 10);
  if (num > 1) {
    return {
      termLabel: labelFromTermNumber(num - 1),
      periodLabel: `${start}/${start + 1}`,
    };
  }
  return {
    termLabel: 'Third Term',
    periodLabel: `${start - 1}/${start}`,
  };
}

/**
 * Finance builder key used in invoice metadata:
 * academic_year = session-start calendar year ("2025"), term_number = "1"|"2"|"3".
 * Always pair with periodLabel + positional termLabel when writing display strings.
 */
export function liveSchoolTermRef(now = new Date()): {
  academicYear: string;
  termNumber: '1' | '2' | '3';
  periodLabel: string;
  termLabel: PositionalTermLabel;
} {
  const live = liveAcademicSession(now);
  return {
    academicYear: periodStartYear(live.periodLabel),
    termNumber: termNumberFromLabel(live.termLabel),
    periodLabel: live.periodLabel,
    termLabel: live.termLabel as PositionalTermLabel,
  };
}

/** Canonical display for finance docs: "2025/2026 · Third Term". */
export function schoolSessionDisplay(
  academicYearOrPeriod: string | number | null | undefined,
  termNumberOrLabel: string | number | null | undefined,
): string {
  const period =
    periodFromStartYear(academicYearOrPeriod) ||
    (typeof termNumberOrLabel === 'string' && termNumberOrLabel.includes('/')
      ? periodFromStartYear(termNumberOrLabel)
      : '');
  const term =
    typeof termNumberOrLabel === 'string' && /term/i.test(termNumberOrLabel)
      ? normalizeTermLabel(termNumberOrLabel.replace(/\s+\d{4}(\/\d{4})?$/, '').trim())
      : labelFromTermNumber(termNumberOrLabel);
  return formatAcademicSession({ termLabel: term, periodLabel: period });
}
