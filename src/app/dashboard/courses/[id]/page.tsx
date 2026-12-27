// @refresh reset
'use client';

import { allRows } from '@/lib/supabase/fetch-all-rows';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { learnerClassIds } from '@/lib/programmes/places';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import {
  ArrowLeftIcon, BookOpenIcon, UserGroupIcon, ClockIcon,
  AcademicCapIcon, PencilIcon, CheckCircleIcon, PlayIcon,
  DocumentTextIcon, CalendarIcon,
} from '@/lib/icons';

export default function CourseDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [course, setCourse] = useState<any>(null);
  const [lessons, setLessons] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const role = profile?.role ?? '';
  const isStaff = role === 'admin' || role === 'teacher' || role === 'school';
  const canEdit = role === 'admin' || role === 'teacher';

  useEffect(() => {
    if (authLoading || !profile || !id) return;
    let cancelled = false;
    const supabase = createClient();

    async function load() {
      setLoading(true);
      setError(null);
      try {
        // Load course + lessons in parallel first (need course.program_id for sessions/enrollments)
        const [courseRes, lessonsRes] = await Promise.allSettled([
          supabase.from('courses')
            .select('*, programs(name, difficulty_level, description, duration_weeks), portal_users!courses_teacher_id_fkey(full_name)')
            .eq('id', id)
            .maybeSingle(),
          supabase.from('lessons')
            .select('id, title, lesson_type, status, order_index, duration_minutes')
            .eq('course_id', id)
            .order('order_index', { ascending: true }),
        ]);

        // live_sessions links via program_id, fetch after we have the course
        const programId = courseRes.status === 'fulfilled' ? courseRes.value.data?.program_id : null;
        const sessionsRes = await (programId
          ? supabase.from('live_sessions').select('*').eq('program_id', programId).order('scheduled_at', { ascending: true })
          : Promise.resolve({ data: [] }));

        if (!cancelled) {
          if (courseRes.status === 'fulfilled' && courseRes.value.data) {
            setCourse(courseRes.value.data);
          } else {
            throw new Error('Course not found');
          }

          // If the user is a student, check if their class has a course lock focus active
          if (!isStaff && profile && profile.class_id) {
            const { data: rooms } = await supabase
              .from('classes')
              .select('current_course_id')
              .in('id', await learnerClassIds(supabase, profile as any));
            if (rooms?.length && rooms.every((room) => room.current_course_id && room.current_course_id !== id)) {
              throw new Error('This course is not active for your class yet.');
            }
          }

          if (lessonsRes.status === 'fulfilled') setLessons(lessonsRes.value.data ?? []);
          setSessions((sessionsRes as any).data ?? []);
        }

        // Enrollments are program-level (not course-level) — use program_id from course (already fetched above)
        if (programId && !cancelled) {
          let enrollRes;
          if (isStaff) {
            let q = supabase.from('enrollments')
              .select('id, status, enrollment_date, portal_users!enrollments_user_id_fkey(full_name, email, school_id)')
              .eq('program_id', programId)
              .order('enrollment_date', { ascending: false });

            if (role === 'school' && profile?.school_id) {
              q = q.eq('portal_users.school_id', profile.school_id);
            }
            enrollRes = await allRows(q);
          } else {
            enrollRes = await supabase.from('enrollments')
              .select('id, status, enrollment_date')
              .eq('program_id', programId)
              .eq('user_id', profile!.id)
              .maybeSingle();
          }

          if (!cancelled) {
            const val = enrollRes?.data;
            setEnrollments(isStaff ? (Array.isArray(val) ? val : []) : val ? [val] : []);
          }
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? 'Failed to load course');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [profile?.id, id, authLoading]); // eslint-disable-line

  const LEVEL_COLOR: Record<string, string> = {
    beginner: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    intermediate: 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30',
    advanced: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30',
  };

  const TYPE_ICON: Record<string, any> = {
    video: PlayIcon, text: DocumentTextIcon, quiz: AcademicCapIcon,
  };

  const formatDateTime = (value?: string) => {
    if (!value) return '—';
    const date = new Date(value);
    return date.toLocaleString();
  };

  if (authLoading || loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (error || !course) return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 mobile-page-root">
      <p className="text-rose-600 dark:text-rose-400 font-semibold">{error ?? 'Course not found'}</p>
      <Link href="/dashboard/courses" className="text-sm text-primary hover:underline">← Back to Courses</Link>
    </div>
  );

  const prog = course.programs;
  const myEnrollment = !isStaff ? enrollments[0] : null;

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* Back + Header */}
        {/* Header */}
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="absolute top-0 right-0 w-48 h-48 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex items-center gap-3.5">
            <button onClick={() => router.back()}
              className="p-3 rounded-2xl bg-card border border-border/80 hover:bg-muted text-muted-foreground transition-all active:scale-95 flex-shrink-0">
              <ArrowLeftIcon className="w-5 h-5" />
            </button>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary to-indigo-600 text-white border border-primary/30 flex items-center justify-center shadow-xl shadow-primary/30 flex-shrink-0">
              <BookOpenIcon className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="inline-block px-3 py-1 bg-brand-red-accent text-white text-[9px] font-black uppercase tracking-widest rounded-full shadow-sm mb-1">
                Course Detail
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-foreground uppercase tracking-tight">{course.title}</h1>
            </div>
          </div>
          {canEdit && (
            <div className="relative z-10">
              <Link href={`/dashboard/courses/${id}/edit`}
                className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-primary/25 active:scale-[0.98]">
                <PencilIcon className="w-4 h-4" /> Edit Course
              </Link>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left: details */}
          <div className="lg:col-span-2 space-y-6">

            {/* Course overview */}
            <div className="bg-card shadow-sm border border-border rounded-xl p-6 space-y-4">
              <h2 className="font-bold text-foreground">About This Course</h2>
              {course.description && (
                <p className="text-sm text-muted-foreground leading-relaxed">{course.description}</p>
              )}
              {course.content && (
                <div className="border-t border-border pt-4">
                  <p className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2">Course Content</p>
                  <div className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{course.content}</div>
                </div>
              )}
              <div className="flex items-center gap-4 pt-2 border-t border-border text-xs text-muted-foreground flex-wrap">
                {course.duration_hours && (
                  <span className="flex items-center gap-1"><ClockIcon className="w-3.5 h-3.5" />{course.duration_hours}h total</span>
                )}
                {prog?.duration_weeks && (
                  <span className="flex items-center gap-1"><CalendarIcon className="w-3.5 h-3.5" />{prog.duration_weeks} weeks</span>
                )}
              </div>
            </div>

            {/* Programme */}
            {prog && (
              <div className="bg-card shadow-sm border border-border rounded-xl p-6">
                <h2 className="font-bold text-foreground mb-3">Programme</h2>
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center flex-shrink-0">
                    <AcademicCapIcon className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <p className="font-bold text-foreground">{prog.name}</p>
                      {prog.difficulty_level && (
                        <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${LEVEL_COLOR[prog.difficulty_level] ?? 'bg-muted text-muted-foreground border-border'}`}>
                          {prog.difficulty_level}
                        </span>
                      )}
                    </div>
                    {prog.description && <p className="text-sm text-muted-foreground">{prog.description}</p>}
                  </div>
                </div>
              </div>
            )}

            {/* Lessons */}
            <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
              <div className="p-5 border-b border-border flex items-center justify-between">
                <h2 className="font-bold text-foreground">Lessons</h2>
                <span className="text-xs text-muted-foreground">{lessons.length} lesson{lessons.length !== 1 ? 's' : ''}</span>
              </div>
              {lessons.length === 0 ? (
                <div className="py-12 text-center">
                  <DocumentTextIcon className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
                  <p className="text-muted-foreground text-sm">No lessons added yet</p>
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {lessons.map((lesson, i) => {
                    const Icon = TYPE_ICON[lesson.lesson_type] ?? DocumentTextIcon;
                    return (
                      <div key={lesson.id} className="flex items-center gap-4 px-5 py-4 hover:bg-card shadow-sm transition-colors">
                        <span className="w-6 h-6 rounded-full bg-muted text-muted-foreground text-xs font-bold flex items-center justify-center flex-shrink-0">
                          {i + 1}
                        </span>
                        <div className="w-8 h-8 rounded-xl bg-cyan-500/10 flex items-center justify-center flex-shrink-0">
                          <Icon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">{lesson.title}</p>
                          <p className="text-xs text-muted-foreground capitalize">{lesson.lesson_type}{lesson.duration_minutes ? ` · ${lesson.duration_minutes}m` : ''}</p>
                        </div>
                        {lesson.status === 'published' && (
                          <CheckCircleIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        )}
                        <Link href={`/dashboard/lessons/${lesson.id}`}
                          className="flex-shrink-0 flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-colors">
                          <PlayIcon className="w-3 h-3" /> Open
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Live sessions */}
            <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
              <div className="p-5 border-b border-border flex items-center justify-between">
                <h2 className="font-bold text-foreground">Live Sessions</h2>
                <span className="text-xs text-muted-foreground">{sessions.length} session{sessions.length !== 1 ? 's' : ''}</span>
              </div>
              {sessions.length === 0 ? (
                <div className="py-12 text-center">
                  <CalendarIcon className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
                  <p className="text-muted-foreground text-sm">No live sessions scheduled</p>
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {sessions.map((session) => {
                    return (
                      <div key={session.id} className="flex items-center gap-4 px-5 py-4 hover:bg-card shadow-sm transition-colors">
                        <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <CalendarIcon className="w-4 h-4 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">{session.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(session.scheduled_at)} · {session.status}
                          </p>
                        </div>
                        {(session.status === 'live' || session.status === 'scheduled') && (
                          <Link href="/dashboard/live-sessions" className="inline-flex min-h-11 flex-shrink-0 items-center rounded-xl bg-primary/10 px-3 text-xs font-semibold text-primary">Open</Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {canEdit && (
                <div className="border-t border-border p-4">
                  <Link href={`/dashboard/live-sessions?create=1&title=${encodeURIComponent(course.title ?? '')}&program_id=${course.program_id ?? ''}`} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Plan a live class</Link>
                </div>
              )}
            </div>
          </div>

          {/* Right: sidebar */}
          <div className="space-y-5">

            {/* Status + instructor */}
            <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Status</p>
                <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold border ${course.is_active ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' : 'bg-muted text-muted-foreground border-border'}`}>
                  {course.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>
              {course.portal_users?.full_name && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Instructor</p>
                  <p className="text-sm font-semibold text-foreground">{course.portal_users.full_name}</p>
                </div>
              )}
              {myEnrollment && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Your Status</p>
                  <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold border capitalize ${myEnrollment.status === 'completed' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' : 'bg-primary/20 text-primary border-primary/30'}`}>
                    {myEnrollment.status}
                  </span>
                </div>
              )}
            </div>

            {/* Enrolment stats (staff) */}
            {isStaff && (
              <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h3 className="text-sm font-bold text-foreground">Enrolled Students</h3>
                  <span className="text-xs text-muted-foreground">{enrollments.length}</span>
                </div>
                {enrollments.length === 0 ? (
                  <div className="p-6 text-center">
                    <UserGroupIcon className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                    <p className="text-xs text-muted-foreground">No enrolments yet</p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/5 max-h-64 overflow-y-auto">
                    {enrollments.map((enr: any) => (
                      <div key={enr.id} className="flex items-center gap-3 px-4 py-3">
                        <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                          {(enr.portal_users?.full_name ?? '?')[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">{enr.portal_users?.full_name}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {enr.enrollment_date ? new Date(enr.enrollment_date).toLocaleDateString() : '—'}
                          </p>
                        </div>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border capitalize ${enr.status === 'completed' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' : 'bg-primary/20 text-primary border-primary/30'}`}>
                          {enr.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <Link href="/dashboard/courses"
              className="flex items-center gap-2 w-full py-3 px-4 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-sm font-bold text-muted-foreground transition-colors">
              <ArrowLeftIcon className="w-4 h-4" /> All Courses
            </Link>
          </div>

        </div>
      </div>
    </div>
  );
}
