import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { canRecordAttendanceForStudent } from '@/lib/attendance/eligibility';
import { logAudit } from '@/lib/audit/log';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// POST /api/attendance/upsert
// Body: { records: { session_id, user_id, status, notes? }[] }
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = adminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('role, id, school_id')
      .eq('id', user.id)
      .single();

    if (!caller || !['admin', 'teacher'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const { records } = await request.json() as {
      records: { session_id: string; user_id: string; status: string; notes?: string | null; needs_help?: boolean }[];
    };

    if (!Array.isArray(records) || records.length === 0) {
      return NextResponse.json({ error: 'records array required' }, { status: 400 });
    }

    const validStatuses = new Set(['present', 'absent', 'late', 'excused']);
    const invalidRecord = records.find(record => !record.session_id || !record.user_id || !validStatuses.has(record.status)
      || (record.needs_help !== undefined && typeof record.needs_help !== 'boolean'));
    if (invalidRecord) {
      return NextResponse.json({ error: 'Each record needs a session, student, and valid status' }, { status: 400 });
    }

    const uniqueSessionIds = [...new Set(records.map(r => r.session_id).filter(Boolean))];
    const { data: sessionRows } = await admin
      .from('class_sessions')
      .select('id, class_id, term_id, classes!class_sessions_class_id_fkey(school_id,teacher_id)')
      .in('id', uniqueSessionIds);
    const sessionsById = new Map((sessionRows ?? []).map((session: any) => [session.id, session]));

    if (sessionsById.size !== uniqueSessionIds.length) {
      return NextResponse.json({ error: 'One or more sessions were not found' }, { status: 404 });
    }

    const studentIds = [...new Set(records.map((record) => record.user_id))];
    const { data: studentRows, error: studentsError } = await admin
      .from('portal_users')
      .select('id,role,class_id,is_active,is_deleted')
      .in('id', studentIds);
    if (studentsError) return NextResponse.json({ error: studentsError.message }, { status: 500 });
    const studentsById = new Map((studentRows ?? []).map((student: any) => [student.id, student]));
    if (studentsById.size !== studentIds.length || (studentRows ?? []).some((student: any) =>
      student.role !== 'student' || student.is_deleted || student.is_active === false)) {
      return NextResponse.json({ error: 'Attendance can only be recorded for active student accounts.' }, { status: 400 });
    }

    // Teacher: verify all session_ids belong to classes at their assigned schools
    if (caller.role === 'teacher') {
      const { data: tsRows } = await admin.from('teacher_schools').select('school_id').eq('teacher_id', caller.id);
      const schoolIds = new Set<string>();
      if (caller.school_id) schoolIds.add(caller.school_id);
      for (const r of tsRows ?? []) { if ((r as any).school_id) schoolIds.add((r as any).school_id); }

      const invalidSession = (sessionRows ?? []).find((s: any) => {
        const sSchool = s.classes?.school_id;
        const owner = s.classes?.teacher_id;
        return (sSchool && !schoolIds.has(sSchool)) || owner !== caller.id;
      });
      if (invalidSession) {
        return NextResponse.json({ error: 'Only the primary class teacher can record this attendance. An administrator can assist with cover sessions.' }, { status: 403 });
      }
    }

    const rosterLookups = records.map(async (record) => {
      const session = sessionsById.get(record.session_id) as any;
      if (!session?.class_id || !record.user_id) return {
        ...record,
        term_id: session?.term_id ?? null,
        class_term_roster_id: null,
        recorded_by: caller.id,
        eligible: false,
      };
      let rosterQuery = admin
        .from('class_term_rosters')
        .select('id,status')
        .eq('class_id', session.class_id)
        .eq('student_id', record.user_id)
        .order('reinstated_at', { ascending: false, nullsFirst: false })
        .order('started_at', { ascending: false })
        .limit(1);
      rosterQuery = session.term_id ? rosterQuery.eq('term_id', session.term_id) : rosterQuery.is('term_id', null);
      const { data: roster, error: rosterError } = await rosterQuery.maybeSingle();
      if (rosterError) throw new Error(rosterError.message);
      const student = studentsById.get(record.user_id) as any;
      const eligible = canRecordAttendanceForStudent({
        sessionClassId: session.class_id,
        studentClassId: student?.class_id ?? null,
        hasRosterRecord: Boolean(roster),
        rosterStatus: roster?.status ?? null,
      });
      return {
        ...record,
        term_id: session.term_id ?? null,
        class_term_roster_id: roster?.id ?? null,
        recorded_by: caller.id,
        eligible,
      };
    });

    const checkedRecords = await Promise.all(rosterLookups);
    const ineligible = checkedRecords.find((record) => !record.eligible);
    if (ineligible) {
      return NextResponse.json({
        error: 'A selected student is not active in the class for this session. Refresh the roster before saving attendance.',
        user_id: ineligible.user_id,
        session_id: ineligible.session_id,
      }, { status: 409 });
    }
    const scopedRecords = checkedRecords.map(({ eligible: _eligible, ...record }) => record);

    const { error } = await admin
      .from('attendance')
      .upsert(scopedRecords, { onConflict: 'session_id,user_id' });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logAudit(admin as any, {
      action: 'record_class_attendance', actorId: caller.id,
      resourceType: 'attendance_batch',
      resourceId: uniqueSessionIds.length === 1 ? uniqueSessionIds[0] : null,
      newValue: `Recorded ${scopedRecords.length} attendance entries across ${uniqueSessionIds.length} session(s)`,
      newValues: {
        count: scopedRecords.length,
        session_ids: uniqueSessionIds,
        status_counts: scopedRecords.reduce<Record<string, number>>((counts, record) => {
          counts[record.status] = (counts[record.status] || 0) + 1;
          return counts;
        }, {}),
      },
    });
    return NextResponse.json({ saved: scopedRecords.length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
