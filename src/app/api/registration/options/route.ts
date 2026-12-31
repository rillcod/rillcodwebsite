import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadRules } from '@/lib/config/platform-rules';
import { termOffers } from '@/lib/registration/schedules';

/** GET /api/registration/options — what a family can join now and what it costs. Open to everyone; nothing private is in it. */
export async function GET() {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  try {
    const [rules, programmes, special] = await Promise.all([
      loadRules(admin, 'lms.ops.registration'),
      admin.from('programs').select('id, name, price, instalments_enabled').eq('is_active', true).order('name'),
      admin.from('special_program_pages').select('program_id').not('program_id', 'is', null),
    ]);
    if (programmes.error || special.error) throw new Error((programmes.error ?? special.error)!.message);
    // A special programme has its own page and its own form.
    const own = new Set((special.data ?? []).map((s) => s.program_id));
    return NextResponse.json({
      ...termOffers(rules),
      programmes: (programmes.data ?? []).filter((p) => !own.has(p.id)).map((p) => ({ id: p.id, name: p.name, price: Number(p.price) || 0, parts: p.instalments_enabled === true })),
    });
  } catch (error) {
    console.error('[registration options]', error);
    return NextResponse.json({ error: 'The classes and fees could not be loaded.' }, { status: 500 });
  }
}
