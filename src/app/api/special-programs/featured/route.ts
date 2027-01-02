import { NextResponse } from 'next/server';
import { getFeaturedSpecialProgram, listOpenSpecialPrograms, specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { leftIn } from '@/lib/special-programs/places';
import { publicPage } from '@/lib/special-programs/private-lessons';
import { isPromotable, specialProgramPublicPath, type SpecialProgramPage } from '@/lib/special-programs/types';

/** What the rest of the site may say about one programme. */
async function brief(full: SpecialProgramPage) {
  const page = publicPage(full);
  const { starts_on: start, ends_on: end } = page;
  let banner: string | null = page.content.season_badge || null;
  if (!banner && start && end) {
    const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    banner = `${page.title} is Active (${fmt(start)} to ${fmt(end)})`;
  }
  return {
    id: page.id,
    slug: page.slug,
    href: specialProgramPublicPath(page.slug),
    button_label: page.button_label,
    title: page.title,
    banner,
    starts_on: start,
    ends_on: end,
    registration_deadline: page.registration_deadline,
    online_fee: page.online_fee,
    onsite_fee: page.onsite_fee,
    deposit_percent: page.deposit_percent,
    age_min: page.content.age_min ?? 8,
    age_max: page.content.age_max ?? 99,
    group: page.content.group ?? null,
    private: page.content.private ?? null,
    places_left: isPromotable(page) ? await leftIn(specialProgramsAdminClient(), page) : null,
    // The programme's own badge and duration. These come from the record or they do not print.
    season_badge: page.content.season_badge ?? null,
    duration_label: page.content.duration_label ?? null,
  };
}

/**
 * Lightweight public endpoint for homepage CTAs.
 *
 * Returns `open` alongside the data: whether this programme should still be
 * promoted across the site. It used to hand back a hardcoded AI Summer School
 * whenever nothing was featured, so the site advertised an intake that might not
 * exist and could not be switched off except in code. Now an absent or finished
 * programme says so, and the surfaces that promote it stand down.
 */
export async function GET() {
  try {
    const page = await getFeaturedSpecialProgram();
    // Nothing published: the site has no special programme to sell right now,
    // and saying so is better than inventing one.
    if (!page) return NextResponse.json({ data: null, open: false });

    const others = (await listOpenSpecialPrograms()).filter((p) => p.id !== page.id);
    return NextResponse.json({
      // The page still exists and stays reachable at its own URL; `open` only
      // governs whether the rest of the site advertises it.
      open: isPromotable(page),
      data: await brief(page),
      others: await Promise.all(others.map(brief)),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 });
  }
}
