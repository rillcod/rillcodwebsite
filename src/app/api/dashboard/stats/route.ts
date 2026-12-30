import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { headcount, loadStandings } from '@/lib/academic/standing';
import { allRows } from '@/lib/supabase/fetch-all-rows';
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
        studentRegistrations,
        gradedCounts,
        paymentsRes,
        schoolsListRes,
        pendingPaymentsRes,
        pendingStudentsRes,
        pendingSchoolsRes,
        pendingTeachersRes,
        openCasesRes,
        newFeedbackRes,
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
        supabase
          .from('students')
          .select('id', { count: 'exact', head: true })
          .or('status.is.null,status.neq.rejected'),
        supabase.rpc('get_admin_session_graded_counts'),
        supabase
          .from('invoices')
          .select('id, invoice_number, amount, currency, status, due_date, created_at, schools(name)')
          .not('school_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(10),
        supabase
          .from('schools')
          .select('id, name, commission_rate')
          .eq('status', 'approved')
          .neq('is_deleted', true)
          .order('name'),
        adminDb
          .from('payment_transactions')
          .select('id', { count: 'exact', head: true })
          .in('payment_status', ['pending', 'processing', 'submitted']),
        adminDb
          .from('students')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending')
          .neq('is_deleted', true),
        adminDb
          .from('schools')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending')
          .neq('is_deleted', true),
        adminDb
          .from('portal_users')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'teacher')
          .eq('is_active', false)
          .neq('is_deleted', true),
        adminDb
          .from('communication_cases')
          .select('id', { count: 'exact', head: true })
          .not('status', 'in', '(resolved,closed)'),
        adminDb
          .from('feedback')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'new'),
      ]);

      const schoolsList = schoolsListRes.data || [];
      const approvedSchoolIds = schoolsList.map((s: any) => s.id);

      const [studentsRes, transactionsRes] = approvedSchoolIds.length > 0
        ? await Promise.all([
            allRows(supabase
              .from('students')
              .select('id, user_id, school_id, enrollment_type, partner_program_track, status')
              .in('school_id', approvedSchoolIds)),
            supabase
              .from('payment_transactions')
              .select('id, school_id, amount, payment_gateway_response, portal_user_id')
              .eq('payment_status', 'completed')
              .in('school_id', approvedSchoolIds),
          ])
        : [{ data: [] }, { data: [] }];

      const studentTrackMap = new Map();
      const userTrackMap = new Map();
      const allSchoolStudents = studentsRes.data || [];
      allSchoolStudents.forEach((s: any) => {
        studentTrackMap.set(s.id, s.partner_program_track);
        if (s.user_id) userTrackMap.set(s.user_id, s.partner_program_track);
      });

      const activeEnrolledSchoolStudents = allSchoolStudents.filter(
        (s: any) =>
          s.enrollment_type === 'school' &&
          (s.status === 'active' || s.status === 'approved'),
      );

      const partnerSchoolStats = schoolsList.map((school: any) => {
        const commissionRate = school.commission_rate ?? 15;
        const schoolStudents = activeEnrolledSchoolStudents.filter((s: any) => s.school_id === school.id);
        const termEnrolments = schoolStudents.filter((s: any) => s.partner_program_track !== 'holiday').length;
        const holidayEnrolments = schoolStudents.filter((s: any) => s.partner_program_track === 'holiday').length;

        const schoolTxs = (transactionsRes.data || []).filter((t: any) => t.school_id === school.id);
        let termRevenue = 0;
        let holidayRevenue = 0;
        let schoolSettlement = 0;
        let platformRevenue = 0;

        schoolTxs.forEach((tx: any) => {
          const amount = Number(tx.amount || 0);
          let track = tx.payment_gateway_response?.partner_program_track;
          if (!track && tx.payment_gateway_response?.student_id) {
            track = studentTrackMap.get(tx.payment_gateway_response.student_id);
          }
          if (!track && tx.portal_user_id) {
            track = userTrackMap.get(tx.portal_user_id);
          }
          if (!track) {
            track = 'term';
          }

          if (track === 'holiday') {
            holidayRevenue += amount;
          } else {
            termRevenue += amount;
            schoolSettlement += amount * (1 - commissionRate / 100);
            platformRevenue += amount * (commissionRate / 100);
          }
        });

        return {
          schoolId: school.id,
          schoolName: school.name,
          commissionRate,
          termEnrolments,
          holidayEnrolments,
          termRevenue,
          holidayRevenue,
          schoolSettlement,
          platformRevenue,
        };
      });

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
        studentRegistrations: studentRegistrations.count || 0,
        totalPartners: schoolAccounts.count || 0,
        totalGraded: graded.total_graded || 0,
        gradedAssignments: graded.graded_assignments || 0,
        gradedCbt: graded.graded_cbt || 0,
        schoolPayments: paymentsRes.data || [],
        partnerSchoolStats,
        attention: {
          pendingPayments: pendingPaymentsRes.count || 0,
          pendingStudents: pendingStudentsRes.count || 0,
          pendingSchools: pendingSchoolsRes.count || 0,
          pendingTeachers: pendingTeachersRes.count || 0,
          openHelpCases: openCasesRes.count || 0,
          newFeedback: newFeedbackRes.count || 0,
        },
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
