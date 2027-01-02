'use client';

import { useEffect, useState } from 'react';
import { parseJsonResponse } from '@/lib/async-timeout';
import { formatNaira } from '@/lib/summer-school/pricing';
import type { PrivateLessons } from '@/lib/special-programs/private-lessons';
import type { SmallGroup } from '@/lib/special-programs/small-group';

type ProgramBrief = {
    href?: string;
    button_label?: string;
    title?: string;
    banner?: string | null;
    slug?: string;
    online_fee?: number;
    onsite_fee?: number;
    deposit_percent?: number;
    registration_deadline?: string | null;
    season_badge?: string | null;
    starts_on?: string | null;
    ends_on?: string | null;
    duration_label?: string | null;
    age_min?: number;
    age_max?: number;
    group?: SmallGroup | null;
    private?: PrivateLessons | null;
    places_left?: number | null;
};
type FeaturedProgramPayload = { data?: ProgramBrief | null; others?: ProgramBrief[]; open?: boolean };

export type FeaturedSpecialCta = {
  href: string;
  /** Direct link to the registration form section */
  registerHref: string;
  button_label: string;
  title: string;
  banner: string | null;
  slug: string | null;
  onlineFeeLabel: string;
  onsiteFeeLabel: string;
  depositLabel: string;
  deadlineLabel: string | null;
  startsLabel: string | null;
  endsLabel: string | null;
  /** What this programme costs, so a form never falls back on last year's price. */
  fees: { online_fee: number; onsite_fee: number; deposit_percent: number; content: { group?: SmallGroup; private?: PrivateLessons } } | null;
  /** Null when the programme has no limit. */
  placesLeft: number | null;
  /**
   * The programme's own season badge and duration, or null.
   *
   * These used to be the summer school's constants, stamped onto whatever came
   * back from the server — so a spring cohort would have advertised "Batch B"
   * and summer's class days on the homepage. Null when the record does not say,
   * and a surface that prints them omits what is missing rather than inventing
   * it.
   */
  batchLabel: string | null;
  classDays: string | null;
  ageMin: number;
  ageMax: number;
};

/** This address always leads to the special programme that is open now. */
const FALLBACK_HREF = '/summer-school';

const FALLBACK: FeaturedSpecialCta = {
  href: FALLBACK_HREF,
  registerHref: `${FALLBACK_HREF}#register`,
  button_label: 'Special programme',
  title: 'Special programme',
  banner: null,
  slug: null,
  onlineFeeLabel: '',
  onsiteFeeLabel: '',
  depositLabel: '',
  deadlineLabel: null,
  startsLabel: null,
  endsLabel: null,
  fees: null,
  placesLeft: null,
  batchLabel: null,
  classDays: null,
  ageMin: 8,
  ageMax: 99,
};

/** "3 Aug – 4 Sep", when a programme has no badge of its own. */
function dateRange(from: string | null | undefined, to: string | null | undefined): string | null {
  const day = (iso: string | null | undefined) => {
    if (!iso) return null;
    const d = new Date(iso.includes('T') ? iso : `${iso}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? null
      : d.toLocaleDateString('en-GB', { month: 'short', day: 'numeric' });
  };
  const a = day(from);
  const b = day(to);
  if (!a && !b) return null;
  return a && b ? `${a} – ${b}` : (a ?? b);
}

function shortDeadline(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso.includes('T') ? iso : `${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function toCta(data: ProgramBrief): FeaturedSpecialCta {
  const href = data.href || FALLBACK.href;
  const onlineFee = Number(data.online_fee);
  const onsiteFee = Number(data.onsite_fee);
  const depositPct = Number(data.deposit_percent) || 50;
  // A fee that was not set stays empty; another programme's price is never shown in its place.
  const totalOnline = onlineFee > 0 ? onlineFee : 0;
  const group = data.group ?? undefined;
  const totalOnsite = onsiteFee > 0 && !group?.online_only ? onsiteFee : 0;
  const label = (n: number) => (n > 0 ? formatNaira(n) : '');
  const deposit = Math.round((totalOnline * depositPct) / 100);
  return {
    href,
    registerHref: `${href}#register`,
    button_label: data.button_label || FALLBACK.button_label,
    title: data.title || FALLBACK.title,
    banner: data.banner ?? null,
    slug: data.slug ?? FALLBACK.slug,
    onlineFeeLabel: label(totalOnline),
    onsiteFeeLabel: label(totalOnsite),
    depositLabel: label(deposit),
    deadlineLabel: shortDeadline(data.registration_deadline),
    startsLabel: shortDeadline(data.starts_on),
    endsLabel: shortDeadline(data.ends_on),
    fees: { online_fee: totalOnline, onsite_fee: totalOnsite, deposit_percent: depositPct, content: { group, private: data.private ?? undefined } },
    placesLeft: data.places_left ?? null,
    // From this programme's record, never from the summer constants.
    batchLabel: data.season_badge || dateRange(data.starts_on, data.ends_on),
    classDays: data.duration_label || null,
    ageMin: Number(data.age_min) || FALLBACK.ageMin,
    ageMax: Number(data.age_max) || FALLBACK.ageMax,
  };
}

/**
 * Loads the featured special programme for homepage / nav CTAs.
 *
 * `open` is the one to gate promotion on. It starts false and only becomes true
 * when the server says the programme is still running and still taking
 * registrations — so a finished intake, an unpublished page, or an endpoint that
 * cannot be reached all leave the site quiet rather than advertising something
 * that has closed. `cta` always holds usable values, so a surface that has
 * already decided to render one cannot crash on a missing field.
 */
export function useFeaturedSpecialProgram() {
  const [cta, setCta] = useState<FeaturedSpecialCta>(FALLBACK);
  /** Everything a family can join today, this one first. */
  const [all, setAll] = useState<FeaturedSpecialCta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/special-programs/featured', { cache: 'no-store' })
      .then(async (r) => parseJsonResponse<FeaturedProgramPayload>(r))
      .then((j) => {
        if (cancelled) return;
        // No featured programme at all: nothing to promote, keep the fallback
        // copy for any surface that still wants a link.
        if (!j?.data) return;
        setOpen(j.open === true);
        const featured = toCta(j.data);
        setCta(featured);
        setAll([...(j.open === true ? [featured] : []), ...(j.others ?? []).map(toCta)]);
      })
      .catch(() => { /* keep fallback, stay closed */ })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  return { cta, all, loaded, open };
}
