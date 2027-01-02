import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import SpecialProgramLanding from '@/components/special-programs/SpecialProgramLanding';
import { getSpecialProgramBySlug, listOpenSpecialPrograms, specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { publicPage } from '@/lib/special-programs/private-lessons';
import { specialProgramPublicPath } from '@/lib/special-programs/types';
import { leftIn } from '@/lib/special-programs/places';
import { loadRules } from '@/lib/config/platform-rules';
import { shownReviews } from '@/lib/reviews/reviews';
import { checksForPage } from '@/lib/teachers/page-checks';

export type ProgrammeProps = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function programmeMetadata({ params }: ProgrammeProps): Promise<Metadata> {
  const { slug } = await params;
  const page = await getSpecialProgramBySlug(slug, { requirePublished: true });
  if (!page) return { title: 'Programme not found' };
  return {
    title: `${page.title} — Rillcod Technologies`,
    description: page.content.hero_blurb || `Register for ${page.title} at Rillcod Technologies.`,
  };
}

/** The public page of a programme. Each kind has one address; the other leads to it, with whatever the payment page sent along. */
export async function ProgrammePage({ params, searchParams, at }: ProgrammeProps & { at: '/special' | '/online' }) {
  const { slug } = await params;
  const page = await getSpecialProgramBySlug(slug, { requirePublished: true });
  if (!page) notFound();
  const home = specialProgramPublicPath(page);
  if (!home.startsWith(`${at}/`)) {
    const asked = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => [v ?? []].flat().map((x) => [k, x]))).toString();
    redirect(asked ? `${home}?${asked}` : home);
  }
  // The page still opens when the places cannot be counted; they are checked again before anybody pays.
  const left = await leftIn(specialProgramsAdminClient(), page).catch((error) => { console.error('[special page]', error); return null; });
  // Saturday group and private lessons lead to each other, so a family lands on the one that fits.
  const others = page.content.group?.online_only
    ? (await listOpenSpecialPrograms()).filter((p) => p.id !== page.id && p.content.group?.online_only)
      .map((p) => ({ title: p.title, href: specialProgramPublicPath(p), isPrivate: Boolean(p.content.private), ages: [p.content.age_min ?? 8, p.content.age_max ?? 99] as [number, number] }))
    : [];
  const sb = specialProgramsAdminClient() as any;
  // Only what is on record. When it cannot be read, the page says nothing about it.
  const [checks, reviews, recorded] = await Promise.all([
    checksForPage(sb, page).catch((error) => { console.error('[special page] checks', error); return []; }),
    shownReviews(),
    page.content.group?.online_only ? loadRules(sb, 'lms.ops.online').then((r) => (r.record_classes ? r.recording_keep_days : 0)).catch(() => 0) : 0,
  ]);
  return <SpecialProgramLanding page={publicPage(page)} placesLeft={left} other={others[0]} checks={checks} reviews={reviews} recordedDays={recorded} />;
}
