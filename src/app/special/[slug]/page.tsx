import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import SpecialProgramLanding from '@/components/special-programs/SpecialProgramLanding';
import { getSpecialProgramBySlug, listOpenSpecialPrograms, specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { publicPage } from '@/lib/special-programs/private-lessons';
import { specialProgramPublicPath } from '@/lib/special-programs/types';
import { leftIn } from '@/lib/special-programs/places';

// Places left change with every registration, so this page is made fresh each time.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await getSpecialProgramBySlug(slug, { requirePublished: true });
  if (!page) return { title: 'Programme not found' };
  return {
    title: `${page.title} — Rillcod Technologies`,
    description: page.content.hero_blurb || `Register for ${page.title} at Rillcod Technologies.`,
  };
}

export default async function SpecialProgramPageRoute({ params }: Props) {
  const { slug } = await params;
  const page = await getSpecialProgramBySlug(slug, { requirePublished: true });
  if (!page) notFound();
  // The page still opens when the places cannot be counted; they are checked again before anybody pays.
  const left = await leftIn(specialProgramsAdminClient(), page).catch((error) => { console.error('[special page]', error); return null; });
  // Saturday group and private lessons lead to each other, so a family lands on the one that fits.
  const others = page.content.group?.online_only
    ? (await listOpenSpecialPrograms()).filter((p) => p.id !== page.id && p.content.group?.online_only)
      .map((p) => ({ title: p.title, href: specialProgramPublicPath(p.slug), isPrivate: Boolean(p.content.private), ages: [p.content.age_min ?? 8, p.content.age_max ?? 99] as [number, number] }))
    : [];
  return <SpecialProgramLanding page={publicPage(page)} placesLeft={left} other={others[0]} />;
}
