import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isTheirsToMark, loadMarker } from '@/lib/grading-waiting';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await createClient();
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const db: any = createAdminClient();
  const { data: profile, error: profileError } = await db.from('portal_users').select('id,role,school_id').eq('id', user.id).maybeSingle();
  if (profileError) return NextResponse.json({ error: profileError.message }, { status: 500 });
  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) {
    return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
  }
  const url = new URL(req.url);
  const termIdParam = url.searchParams.get('term_id');
  const classIdParam = url.searchParams.get('class_id');
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const limit = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '100', 10) || 100));
  const { resolveAssignmentTermId } = await import('@/lib/assignments/session');
  const termId = url.searchParams.get('all_sessions') === '1' ? null : termIdParam || await resolveAssignmentTermId(db, { classId: classIdParam });

  if (profile.role === 'school' && !profile.school_id) {
    return NextResponse.json({ data: [], scope: { term_id: termId, term_label: null, class_id: classIdParam, class_name: null } });
  }
  // The exam must match, so it is an inner join: a plain one kept the paper and only blanked its exam.
  let query = db.from('cbt_sessions').select(`
    id,exam_id,user_id,status,score,needs_grading,end_time,
    portal_users!cbt_sessions_user_id_fkey(id,full_name,email,school_id,school_name),
    cbt_exams!inner(id,title,class_id,school_id,created_by,course_id,term_id,metadata,
      classes!cbt_exams_class_id_fkey(id, name))
  `).eq('needs_grading', true).order('end_time', { ascending: true });
  if (termId) query = query.eq('cbt_exams.term_id', termId);
  if (classIdParam) query = query.eq('cbt_exams.class_id', classIdParam);
  if (profile.role === 'school') query = query.eq('cbt_exams.school_id', profile.school_id);

  const { data, error } = await allRows<any>(query);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  let waiting: any[] = data ?? [];
  if (profile.role === 'teacher') {
    try {
      const marker = await loadMarker(db, profile);
      waiting = waiting.filter((row) => isTheirsToMark(row.cbt_exams, marker));
    } catch (cause) {
      return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Your classes could not be loaded.' }, { status: 500 });
    }
  }
  let rows = waiting.slice(offset, offset + limit);

  let scopeLabel: string | null = null;
  if (termId) {
    const { data: termRow } = await db.from('academic_terms').select('academic_year, term_label').eq('id', termId).maybeSingle();
    if (termRow) scopeLabel = `${termRow.term_label} ${termRow.academic_year}`.trim();
  }
  let classLabel: string | null = null;
  if (classIdParam) {
    const { data: classRow } = await db.from('classes').select('name').eq('id', classIdParam).maybeSingle();
    classLabel = classRow?.name ?? null;
  }

  const cbtSchoolIds = [...new Set(rows.map((r: any) => {
    const exam = Array.isArray(r.cbt_exams) ? r.cbt_exams[0] : r.cbt_exams;
    return r.portal_users?.school_id || exam?.school_id;
  }).filter(Boolean))];

  const cbtSchoolMap = new Map<string, string>();
  if (cbtSchoolIds.length > 0) {
    const { data: schoolRows, error: schoolRowsError } = await db.from('schools').select('id, name').in('id', cbtSchoolIds);
    if (schoolRowsError) return NextResponse.json({ error: schoolRowsError.message }, { status: 500 });
    (schoolRows ?? []).forEach((s: any) => { if (s.id && s.name) cbtSchoolMap.set(s.id, s.name); });
  }
  rows = rows.map((r: any) => {
    const exam = Array.isArray(r.cbt_exams) ? r.cbt_exams[0] : r.cbt_exams;
    const sid = r.portal_users?.school_id || exam?.school_id;
    const dbSchoolName = sid ? cbtSchoolMap.get(sid) : null;
    const userSchoolName = r.portal_users?.school_name;
    const resolvedName = dbSchoolName || (userSchoolName && userSchoolName !== 'Rillcod Online School (Unassigned)' ? userSchoolName : 'Rillcod Online School');
    return {
      ...r,
      cbt_exams: exam ? {
        ...exam,
        school_name: resolvedName,
      } : null,
    };
  });

  return NextResponse.json({
    data: rows,
    pagination: {
      offset,
      limit,
      returned: rows.length,
      has_more: offset + limit < waiting.length,
    },
    scope: {
      term_id: termId,
      term_label: scopeLabel,
      class_id: classIdParam,
      class_name: classLabel,
    },
  });
}
