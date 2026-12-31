import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { articleProblem, articleSlug } from '@/lib/newsletters/article';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

/**
 * PATCH { action }
 *   viewed     → the reader opened it (records the real time, once)
 *   unschedule → takes a waiting newsletter back to a draft
 *   copy       → starts a new draft from this one
 *   website    → the public can read it at /articles/<web_slug> (office only)
 *   offline    → takes it off the website; its address is kept for next time (office only)
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = adminClient();
    const { id } = await context.params;
    const { action } = await req.json().catch(() => ({ action: '' }));

    if (action === 'viewed') {
      const { data: seen, error } = await admin.from('newsletter_delivery')
        .update({ is_viewed: true, status: 'read', viewed_at: new Date().toISOString() })
        .eq('newsletter_id', id).eq('user_id', user.id).or('is_viewed.is.null,is_viewed.eq.false').select('campaign_id');
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      const events = (seen ?? []).filter((row: any) => row.campaign_id).map((row: any) => ({
        campaign_id: row.campaign_id, portal_user_id: user.id, event_type: 'viewed', channel: 'in_app', source_id: id,
      }));
      if (events.length) await admin.from('marketing_events').insert(events);
      return NextResponse.json({ success: true });
    }

    const { data: caller } = await admin.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).single();
    if (!caller?.is_active || caller.is_deleted || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    const { data: nl } = await admin.from('newsletters').select('title, content, purpose, author_id, web_slug').eq('id', id).maybeSingle();
    if (!nl) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (caller.role !== 'admin' && nl.author_id !== caller.id) {
      return NextResponse.json({ error: 'You can only change your own newsletters' }, { status: 403 });
    }

    if (action === 'unschedule') {
      const { data, error } = await admin.from('newsletters').update({ status: 'draft', scheduled_for: null })
        .eq('id', id).eq('status', 'scheduled').select().maybeSingle();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (!data) return NextResponse.json({ error: 'It has already been sent.' }, { status: 409 });
      return NextResponse.json({ data });
    }
    if (action === 'copy') {
      const { data, error } = await admin.from('newsletters').insert({
        title: `${nl.title} (copy)`, content: nl.content, purpose: nl.purpose, author_id: caller.id, school_id: caller.role === 'admin' ? null : caller.school_id ?? null, status: 'draft',
      }).select().single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ data }, { status: 201 });
    }
    if (action === 'website' || action === 'offline') {
      if (caller.role !== 'admin') return NextResponse.json({ error: 'Only the office can change the public website.' }, { status: 403 });
      if (action === 'offline') {
        const { data, error } = await admin.from('newsletters').update({ web_at: null }).eq('id', id).select().single();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ data });
      }
      const wrong = articleProblem(nl.title, nl.content);
      if (wrong) return NextResponse.json({ error: wrong }, { status: 400 });
      // The address is made once and never changes, so a link already shared keeps working.
      const slug = nl.web_slug ?? articleSlug(nl.title);
      for (let turn = 1; turn <= 20; turn += 1) {
        const { data, error } = await admin.from('newsletters').update({ web_slug: turn === 1 ? slug : `${slug}-${turn}`, web_at: new Date().toISOString() }).eq('id', id).select().single();
        if (!error) return NextResponse.json({ data });
        if (error.code !== '23505') return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ error: 'Another article has this title. Please change the title a little.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// DELETE /api/newsletters/[id] — managers only; must own unless admin. Cascades deliveries.
export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = adminClient();
    const { data: caller } = await admin.from('portal_users').select('id, role,is_active,is_deleted').eq('id', user.id).single();
    if (!caller?.is_active || caller.is_deleted || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    const { id } = await context.params;
    const { data: nl } = await admin.from('newsletters').select('author_id').eq('id', id).maybeSingle();
    if (!nl) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (caller.role !== 'admin' && (nl as any).author_id !== caller.id) {
      return NextResponse.json({ error: 'You can only delete your own newsletters' }, { status: 403 });
    }
    await admin.from('newsletter_delivery').delete().eq('newsletter_id', id);
    const { error } = await admin.from('newsletters').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
