import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { cardStatusNow } from '@/lib/cards/status';
import { createClient } from '@/lib/supabase/server';

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const admin = createAdminClient();
  const { data, error } = await (admin as any)
    .from('identity_cards')
    .select('*')
    .eq('holder_id', user.id)
    .order('created_at', { ascending: false })
    .limit(5);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: (data ?? []).map((card: any) => ({ ...card, status: cardStatusNow(card) })) });
}
