import { NextResponse } from 'next/server';
import { extraPlaces } from '@/lib/programmes/places';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** The classes a learner may switch between on their own pages. */
export async function GET() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const db = createAdminClient();
  const { data: learner } = await db.from('portal_users').select('id, class_id, section_class').eq('id', user.id).eq('role', 'student').maybeSingle();
  if (!learner) return NextResponse.json({ places: [] });
  try {
    const extra = await extraPlaces(db, learner.id, learner.class_id);
    if (!extra.length || !learner.class_id) return NextResponse.json({ places: [] });
    return NextResponse.json({ places: [{ class_id: learner.class_id, class_name: learner.section_class || 'My class', home: true }, ...extra.map(({ class_id, class_name }) => ({ class_id, class_name, home: false }))] });
  } catch (cause) {
    console.error('[learning/places]', cause);
    return NextResponse.json({ error: 'Your classes could not be loaded.' }, { status: 500 });
  }
}
