import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { teacherCanManageProject } from '@/lib/lab/manage';
import { SITE_LIMIT, siteKey, sitePath, titleIn } from '@/lib/lab/site';
import { r2Upload } from '@/lib/r2/client';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** POST { online, agreed } — put a learner's web page online as it is now, or take it down. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { online, agreed } = await req.json().catch(() => ({}));
    if (!isId(id)) return reply({ error: 'Choose a project first.' }, 400);
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    const { data: me } = await db.from('portal_users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle();
    const allowed = me?.is_active && !me.is_deleted && (me.role === 'admin' || (me.role === 'teacher' && await teacherCanManageProject(me.id, id)));
    if (!allowed) return reply({ error: 'Only the class teacher or an administrator can do this.' }, 403);

    const key = siteKey(id);
    const { data: old, error: findError } = await db.from('showcase_items').select('id').eq('file_url', key).order('created_at').limit(1).maybeSingle();
    if (findError) throw findError;
    if (!online) {
      const { error } = await db.from('showcase_items').update({ is_published: false, updated_at: new Date().toISOString() }).eq('file_url', key);
      if (error) throw error;
      return reply({ data: { path: null } });
    }

    if (agreed !== true) return reply({ error: 'Please confirm that you checked the page and the parents agreed.' }, 400);
    const { data: work, error: workError } = await db.from('lab_projects').select('user_id, title, language, code, portal_users!lab_projects_user_id_fkey(school_id)').eq('id', id).maybeSingle();
    if (workError) throw workError;
    if (!work?.user_id || work.language !== 'html' || !work.code?.trim()) return reply({ error: 'Only a saved web page can go online.' }, 400);
    if (work.code.length > SITE_LIMIT) return reply({ error: 'This page is too big. Add pictures with the Picture button instead of pasting them.' }, 400);
    await r2Upload(key, Buffer.from(work.code, 'utf8'), 'text/plain; charset=utf-8', 'no-store');
    const row = { title: titleIn(work.code) || work.title, is_published: true, updated_at: new Date().toISOString() };
    const { data: item, error } = old
      ? await db.from('showcase_items').update(row).eq('id', old.id).select('id').single()
      : await db.from('showcase_items').insert({ ...row, student_id: work.user_id, school_id: work.portal_users?.school_id ?? null, item_type: 'project', file_url: key }).select('id').single();
    if (error) throw error;
    return reply({ data: { path: sitePath(item.id) } });
  } catch (error) {
    console.error('[learner site]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}
