import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadRules } from '@/lib/config/platform-rules';
import { socialLinks } from '@/lib/social/links';

export const dynamic = 'force-dynamic';

/** GET /api/social-links — our social media pages, as the office wrote them in Settings, and whether there is an article to read. Open to everyone. */
export async function GET() {
  try {
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const [names, articles] = await Promise.all([loadRules(admin, 'lms.ops.social'), admin.from('newsletters').select('id').not('web_at', 'is', null).limit(1)]);
    if (articles.error) console.error('[social links] articles', articles.error);
    return NextResponse.json({ data: socialLinks(names), articles: !!articles.data?.length }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (error) {
    console.error('[social links]', error);
    return NextResponse.json({ error: 'The links could not be loaded.' }, { status: 500 });
  }
}
