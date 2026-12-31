import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// GET /api/schools/public
// Returns id + name for all approved schools — no auth required.
// Used by the signup page so students can select their school.
export async function GET() {
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  const { data, error } = await admin
    .from('schools')
    .select('id, name')
    .eq('status', 'approved')
    .not('is_deleted', 'is', true)
    .order('name');

  if (error) {
    console.error('Public school list query failed', error);
    return NextResponse.json({ error: 'The school list is temporarily unavailable.' }, { status: 500 });
  }
  // Our own online school is not a partner school: a family joins it by choosing "Online".
  return NextResponse.json({ schools: (data ?? []).filter((s) => !/^(rillcod )?online school$/i.test(s.name.trim())) });
}
