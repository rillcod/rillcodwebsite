import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { headcount, loadStandings } from '@/lib/academic/standing';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { loadAttention } from '@/lib/dashboard/attention';
import { sumInvoices } from '@/lib/dashboard/school-invoices';
import { countWaiting } from '@/lib/grading-waiting';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface TeacherStats {
  classes: number;
  portal_students: number;
  registry_students: number;
  pending_assignments: number;
  pending_exams: number;
  avg_grade: number;
}

interface StudentStats {
  enrolled_courses: number;
  lessons_completed: number;
  avg_score: number;
  pending_assignments: number;
  xp_points: number;
  current_streak: number;
  achievement_level: string;
  badges_count: number;
  leaderboard_rank: number | null;
}

interface SchoolStats {
  total_students: number;
  portal_students: number;
  assigned_teachers: number;
  total_classes: number;
  avg_performance: number;
  submissions_count: number;
}

/** Learners here this school year, and those nobody has checked yet. Finished holiday programmes and leavers are in neither. */
async function learnersNow(schoolIds: string[] | null) {
  if (schoolIds && !schoolIds.length) return { here: 0, check: 0, left: 0 };
  const db = createAdminClient() as any;
  let query = db.from('portal_users').select('id, class_id, is_active, created_at, enrollment_type, metadata').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);
  if (schoolIds) query = query.in('school_id', schoolIds);
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(error.message);
  return headcount((await loadStandings(db, data ?? [])).values());
}

export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient();
    
    // Get authenticated user
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get user profile
    const { data: profile, error: profileError } = await supabase
      .from('portal_users')
      .select('id, role, school_id, school_name')
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    const role = profile.role;
    let stats: any = {};

    if (role === 'admin') {
      const adminDb = createAdminClient() as any;
      const [
        approvedSchools,
        schoolAccounts,
        activeTeachers,
        learners,
        gradedCounts,
        invoices,
        attention,
      ] = await Promise.all([
        supabase
          .from('schools')
          .select('id', { count: 'exact', head: true })
          .in('status', ['approved', 'active'])
          .neq('is_deleted', true),
        supabase
          .from('portal_users')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'school')
          .eq('is_active', true)
          .neq('is_deleted', true),
        supabase
          .from('portal_users')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'teacher')
          .eq('is_active', true)
          .neq('is_deleted', true),
        learnersNow(null),
        supabase.rpc('get_admin_session_graded_counts'),
        allRows<any>(adminDb.from('invoices').select('id, amount, status, due_date').not('school_id', 'is', null).order('id')),
        loadAttention(adminDb).catch((cause) => { console.error('[dashboard] attention', cause); return { waiting: [], unread: ['the waiting list'] }; }),
      ]);

      const graded = (gradedCounts.data ?? {}) as {
        total_graded?: number;
        graded_assignments?: number;
        graded_cbt?: number;
      };

      stats = {
        totalSchools: approvedSchools.count || 0,
        activeSchools: approvedSchools.count || 0,
        totalTeachers: activeTeachers.count || 0,
        totalStudents: learners.here,
        studentsToCheck: learners.check,
        totalPartners: schoolAccounts.count || 0,
        totalGraded: graded.total_graded || 0,
        gradedAssignments: graded.graded_assignments || 0,
        gradedCbt: graded.graded_cbt || 0,
        schoolInvoices: invoices.error ? null : sumInvoices(invoices.data ?? []),
        attention,
      };
    } else if (role === 'teacher') {
      const [{ data, error }, waiting, learners] = await Promise.all([

        supabase.rpc('get_teacher_dashboard_stats', { teacher_uuid: profile.id }),
        countWaiting(createAdminClient(), profile),
        getTeacherSchoolIds(profile.id, profile.school_id).then(learnersNow),
      ]);

      if (!error && data) {
        const d = data as unknown as TeacherStats;
        stats = {
          classes: d.classes || 0,
          totalStudents: learners.here,
          studentsToCheck: learners.check,
          pendingGrading: waiting.assignments + waiting.exams,
          avgPerformance: d.avg_grade || 0,
          ungradedAssignments: waiting.assignments,
          ungradedExams: waiting.exams,
        };
      }
    } else if (role === 'student') {
      const { data, error } = await supabase.rpc('get_student_dashboard_stats', {
        student_uuid: profile.id,
      });

      // Fetch from new engagement tables
      const [xpRes, streakRes, badgeRes] = await Promise.all([
        supabase.from('student_xp_summary').select('*').eq('student_id', profile.id).maybeSingle(),
        supabase.from('student_streaks').select('*').eq('student_id', profile.id).maybeSingle(),
        supabase.from('student_badges').select('*', { count: 'exact', head: true }).eq('student_id', profile.id)
      ]);

      if (!error && data) {
        const d = data as unknown as StudentStats;
        stats = {
          enrolledCourses: d.enrolled_courses || 0,
          xp: (xpRes.data?.total_xp ?? d.xp_points) || 0,
          streak: (streakRes.data?.current_streak ?? d.current_streak) || 0,
          level: xpRes.data?.level ? `Level ${xpRes.data.level}` : (d.achievement_level || 'Bronze'),
          lessonsDone: d.lessons_completed || 0,
          avgScore: d.avg_score || 0,
          pendingAssignments: d.pending_assignments || 0,
          badgesCount: (badgeRes.count ?? d.badges_count) || 0,
          leaderboardRank: d.leaderboard_rank || null,
        };
      }
    } else if (role === 'school') {
      const [{ data, error }, learners] = await Promise.all([
        supabase.rpc('get_school_dashboard_stats', { school_uuid: profile.school_id || '', school_name_param: profile.school_name ?? undefined }),
        learnersNow(profile.school_id ? [profile.school_id] : []),
      ]);

      if (!error && data) {
        const d = data as unknown as SchoolStats;
        stats = {
          totalStudents: learners.here,
          portalStudents: learners.here,
          studentsToCheck: learners.check,
          assignedTeachers: d.assigned_teachers || 0,
          totalClasses: d.total_classes || 0,
          avgPerformance: d.avg_performance || 0,
          submissionsCount: d.submissions_count || 0,
        };
      }
    }

    // Get activity feed
    const { data: activities } = await supabase.rpc('get_dashboard_activity', {
      user_role: role,
      user_uuid: user.id,
      activity_limit: 6
    });

    // Fetch global LMS settings
    const { data: rawSettings } = await supabase
      .from('app_settings')
      .select('key, value');
    
    const lmsSettings: Record<string, string> = {};
    (rawSettings ?? []).forEach(s => {
      lmsSettings[s.key] = s.value;
    });

    return NextResponse.json({
      stats,
      role,
      activities: activities || [],
      lmsSettings
    });
  } catch (error: any) {
    console.error('Dashboard stats error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to fetch dashboard stats' },
      { status: 500 }
    );
  }
}
