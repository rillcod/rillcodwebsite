import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadRules } from '@/lib/config/platform-rules';
import { socialLinks } from '@/lib/social/links';

export const dynamic = 'force-dynamic';

/** GET /api/social-links — our social media pages, as the office wrote them in Settings. Open to everyone. */
export async function GET() {
  try {
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    return NextResponse.json({ data: socialLinks(await loadRules(admin, 'lms.ops.social')) }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (error) {
    console.error('[social links]', error);
    return NextResponse.json({ error: 'The links could not be loaded.' }, { status: 500 });
  }
}
