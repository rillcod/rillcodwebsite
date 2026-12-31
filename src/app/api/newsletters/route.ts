import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { articleProblem } from '@/lib/newsletters/article';
import { authorSchoolScope } from '@/lib/newsletters/push';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

async function getCaller() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = adminClient();
  const { data } = await admin.from('portal_users').select('id, role, school_id,is_active,is_deleted').eq('id', user.id).single();
  return data?.is_active && !data.is_deleted ? { ...data, admin } : null;
}

const isManager = (role: string) => ['admin', 'teacher', 'school'].includes(role);

type Delivery = { newsletter_id: string | null; is_viewed: boolean | null };

/** Newsletters this person has received, newest first, with whether they have opened each. */
async function receivedBy(admin: ReturnType<typeof adminClient>, userId: string) {
  const { data: deliveries, error } = await allRows(admin.from('newsletter_delivery').select('newsletter_id, is_viewed').eq('user_id', userId));
  if (error) throw error;
  const viewed = new Map(((deliveries ?? []) as Delivery[]).filter((d) => d.newsletter_id).map((d) => [d.newsletter_id!, d.is_viewed === true]));
  if (!viewed.size) return [];
  const { data, error: readError } = await fetchRowsByIds<any>([...viewed.keys()], (ids) => admin.from('newsletters')
    .select('id, title, content, status, purpose, created_at, published_at').in('id', ids).eq('status', 'published'));
  if (readError) throw readError;
  return data.map((n) => ({ ...n, _unread: viewed.get(n.id) !== true, _can_edit: false }));
}

// GET /api/newsletters — role-scoped list (server-side, no client RLS dependency).
//   admin          → every newsletter.
//   teacher/school → what they wrote, what their school(s) sent, and what they received.
//   student/parent → what they received. Opening one (PATCH viewed) is what marks it read.
export async function GET() {
  try {
    const caller = await getCaller();
    if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = caller.admin;
    const byDate = (a: any, b: any) => String(b.published_at ?? b.created_at ?? '').localeCompare(String(a.published_at ?? a.created_at ?? ''));

    if (!isManager(caller.role)) {
      return NextResponse.json({ data: (await receivedBy(admin, caller.id)).sort(byDate), role: caller.role });
    }

    let q = admin.from('newsletters').select('*');
    if (caller.role !== 'admin') {
      const ids = (await authorSchoolScope(admin, caller)) ?? [];
      const parts = [`author_id.eq.${caller.id}`];
      // A colleague's unfinished draft stays with them.
      if (ids.length) parts.push(`and(school_id.in.(${ids.join(',')}),status.eq.published)`);
      q = q.or(parts.join(',')) as any;
    }
    const { data: rows, error } = await allRows(q);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const list = (rows ?? []) as any[];

    const { data: sent, error: sentError } = await fetchRowsByIds<Delivery>(list.map((n) => n.id), (ids) =>
      allRows(admin.from('newsletter_delivery').select('newsletter_id, is_viewed').in('newsletter_id', ids)));
    const total = new Map<string, number>();
    const seen = new Map<string, number>();
    for (const d of sent) {
      total.set(d.newsletter_id!, (total.get(d.newsletter_id!) ?? 0) + 1);
      if (d.is_viewed) seen.set(d.newsletter_id!, (seen.get(d.newsletter_id!) ?? 0) + 1);
    }
    const own = list.map((n) => ({
      ...n,
      _can_edit: caller.role === 'admin' || n.author_id === caller.id,
      // Left out rather than shown as nought when the figures could not be read.
      ...(sentError ? {} : { _total: total.get(n.id) ?? 0, _viewed: seen.get(n.id) ?? 0 }),
    }));
    const have = new Set(own.map((n) => n.id));
    const received = caller.role === 'admin' ? [] : (await receivedBy(admin, caller.id)).filter((n) => !have.has(n.id));
    return NextResponse.json({ data: [...own, ...received].sort(byDate), role: caller.role });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// POST /api/newsletters — create/update a draft (managers only; must own unless admin).
export async function POST(request: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isManager(caller.role)) return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    const admin = caller.admin;

    const body = await request.json();
    const title = String(body.title ?? '').trim();
    const content = String(body.content ?? '');
    if (!title) return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    const purpose = ['service', 'retention', 'marketing'].includes(String(body.purpose)) ? String(body.purpose) : 'service';
    if (purpose === 'marketing' && caller.role !== 'admin') return NextResponse.json({ error: 'Only an administrator can create marketing campaigns.' }, { status: 403 });

    if (body.id) {
      const { data: existing } = await admin.from('newsletters').select('author_id, web_at').eq('id', body.id).maybeSingle();
      if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      if (caller.role !== 'admin' && (existing as any).author_id !== caller.id) {
        return NextResponse.json({ error: 'You can only edit your own newsletters' }, { status: 403 });
      }
      const wrong = (existing as any).web_at ? articleProblem(title, content) : null;
      if (wrong) return NextResponse.json({ error: `${wrong} This one is on the public website.` }, { status: 400 });
      const { data, error } = await admin.from('newsletters')
        .update({ title, content, purpose }).eq('id', body.id).select().single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ data });
    }

    const { data, error } = await admin.from('newsletters')
      .insert({ title, content, purpose, author_id: caller.id, school_id: caller.role === 'admin' ? null : caller.school_id ?? null, status: 'draft' })
      .select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ data }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
