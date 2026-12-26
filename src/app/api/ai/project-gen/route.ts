import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isPlatformStaffRole } from '@/lib/dashboard/route-access';
import { generateAIContent } from '@/lib/ai/generate-core';

/** A project from a short description. It uses the same writer and the same rules as every other project. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { data: profile } = await supabase.from('portal_users').select('role').eq('id', user.id).single();
  if (!isPlatformStaffRole(profile?.role)) return NextResponse.json({ error: 'Only teachers and admins can write projects.' }, { status: 403 });

  const { prompt } = await req.json().catch(() => ({}));
  if (!prompt?.trim()) return NextResponse.json({ error: 'Say what the project is about.' }, { status: 400 });
  try {
    const { data, model } = await generateAIContent({ type: 'project', topic: String(prompt).trim().slice(0, 1000) });
    return NextResponse.json({ data, model });
  } catch {
    return NextResponse.json({ error: 'The project could not be written just now. Please try again.' }, { status: 502 });
  }
}
