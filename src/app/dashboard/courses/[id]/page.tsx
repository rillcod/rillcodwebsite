// @refresh reset
'use client';

import { allRows } from '@/lib/supabase/fetch-all-rows';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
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
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionSaving, setSessionSaving] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    title: '',
    description: '',
    scheduledStart: '',
    scheduledEnd: '',
    provider: 'zoom',
    recordingEnabled: false,
    allowBreakoutRooms: false,
    allowScreenSharing: true,
    allowPolls: false,
  });
  const [managedSessionId, setManagedSessionId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<any[]>([]);
  const [polls, setPolls] = useState<any[]>([]);
  const [managementLoading, setManagementLoading] = useState(false);
  const [roomForm, setRoomForm] = useState({ name: '', maxParticipants: '' });
  const [pollForm, setPollForm] = useState({
    question: '',
    pollType: 'poll',
    allowMultiple: false,
    options: ['', ''],
  });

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
            const { data: clsData } = await supabase
              .from('classes')
              .select('current_course_id')
              .eq('id', profile.class_id)
              .maybeSingle();
            if (clsData?.current_course_id && clsData.current_course_id !== id) {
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

  const handleJoinSession = async (sessionId: string) => {
    setSessionError(null);
    try {
      const res = await fetch(`/api/live-sessions/${sessionId}/join`, { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? 'Failed to join session');
      const url = payload?.data?.meetingUrl;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      setSessionError(e.message ?? 'Failed to join session');
    }
  };

  const handleScheduleSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setSessionSaving(true);
    setSessionError(null);
    try {
      const payload = {
        courseId: id,
        title: sessionForm.title.trim(),
        description: sessionForm.description.trim() || undefined,
        scheduledStart: sessionForm.scheduledStart ? new Date(sessionForm.scheduledStart).toISOString() : '',
        scheduledEnd: sessionForm.scheduledEnd ? new Date(sessionForm.scheduledEnd).toISOString() : '',
        provider: sessionForm.provider,
        recordingEnabled: sessionForm.recordingEnabled,
        allowBreakoutRooms: sessionForm.allowBreakoutRooms,
        allowScreenSharing: sessionForm.allowScreenSharing,
        allowPolls: sessionForm.allowPolls,
      };

      const res = await fetch('/api/live-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? 'Failed to schedule session');

      setSessions((prev) => [...prev, data.data].sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()));
      setSessionForm({
        title: '',
        description: '',
        scheduledStart: '',
        scheduledEnd: '',
        provider: 'zoom',
        recordingEnabled: false,
        allowBreakoutRooms: false,
        allowScreenSharing: true,
        allowPolls: false,
      });
    } catch (e: any) {
      setSessionError(e.message ?? 'Failed to schedule session');
    } finally {
      setSessionSaving(false);
    }
  };

  const loadSessionManagement = async (sessionId: string) => {
    setManagementLoading(true);
    setSessionError(null);
    try {
      const [roomsRes, pollsRes] = await Promise.all([
        fetch(`/api/live-sessions/${sessionId}/breakout-rooms`),
        fetch(`/api/live-sessions/${sessionId}/polls`)
      ]);
      const roomsPayload = await roomsRes.json();
      const pollsPayload = await pollsRes.json();

      if (!roomsRes.ok) throw new Error(roomsPayload?.error ?? 'Failed to load rooms');
      if (!pollsRes.ok) throw new Error(pollsPayload?.error ?? 'Failed to load polls');

      setRooms(roomsPayload.data ?? []);
      setPolls(pollsPayload.data ?? []);
      setManagedSessionId(sessionId);
    } catch (e: any) {
      setSessionError(e.message ?? 'Failed to load session tools');
    } finally {
      setManagementLoading(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managedSessionId) return;
    setSessionError(null);
    try {
      const payload = {
        name: roomForm.name.trim(),
        maxParticipants: roomForm.maxParticipants ? parseInt(roomForm.maxParticipants, 10) : undefined,
      };
      const res = await fetch(`/api/live-sessions/${managedSessionId}/breakout-rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? 'Failed to create room');
      setRooms((prev) => [...prev, data.data]);
      setRoomForm({ name: '', maxParticipants: '' });
    } catch (e: any) {
      setSessionError(e.message ?? 'Failed to create room');
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managedSessionId) return;
    setSessionError(null);
    try {
      const options = pollForm.options.map((text) => text.trim()).filter(Boolean).map((text) => ({ text }));
      const payload = {
        question: pollForm.question.trim(),
        pollType: pollForm.pollType,
        allowMultiple: pollForm.allowMultiple,
        options,
      };
      const res = await fetch(`/api/live-sessions/${managedSessionId}/polls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? 'Failed to create poll');
      setPolls((prev) => [...prev, { ...data.data, live_session_poll_options: options }]);
      setPollForm({ question: '', pollType: 'poll', allowMultiple: false, options: ['', ''] });
    } catch (e: any) {
      setSessionError(e.message ?? 'Failed to create poll');
    }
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
              {sessionError && (
                <div className="px-5 py-3 text-sm text-rose-600 dark:text-rose-400 border-b border-border">{sessionError}</div>
              )}
              {sessions.length === 0 ? (
                <div className="py-12 text-center">
                  <CalendarIcon className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
                  <p className="text-muted-foreground text-sm">No live sessions scheduled</p>
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {sessions.map((session) => {
                    const isJoinable = session.status === 'live' || session.status === 'scheduled';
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
                        <button
                          onClick={() => handleJoinSession(session.id)}
                          disabled={!isJoinable}
                          className={`flex-shrink-0 flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${isJoinable ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20' : 'text-muted-foreground bg-card shadow-sm cursor-not-allowed'}`}
                        >
                          <PlayIcon className="w-3 h-3" /> Join
                        </button>
                        {canEdit && (
                          <button
                            onClick={() => loadSessionManagement(session.id)}
                            className={`flex-shrink-0 flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${managedSessionId === session.id ? 'text-primary bg-primary/20' : 'text-primary bg-primary/10 hover:bg-primary/20'}`}
                          >
                            Manage
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {canEdit && managedSessionId && (
                <div className="border-t border-border p-5 space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-foreground">Session Tools</p>
                      <p className="text-xs text-muted-foreground">Breakout rooms and live polls</p>
                    </div>
                    <button
                      onClick={() => setManagedSessionId(null)}
                      className="text-xs text-muted-foreground hover:text-muted-foreground"
                    >
                      Close
                    </button>
                  </div>

                  {managementLoading ? (
                    <div className="text-xs text-muted-foreground">Loading session tools...</div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="bg-card shadow-sm border border-border rounded-xl p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-semibold text-foreground">Breakout Rooms</p>
                          <span className="text-xs text-muted-foreground">{rooms.length}</span>
                        </div>
                        {rooms.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No rooms created.</p>
                        ) : (
                          <div className="space-y-2">
                            {rooms.map((room) => (
                              <div key={room.id} className="flex items-center justify-between text-xs text-muted-foreground bg-card shadow-sm rounded-xl px-3 py-2">
                                <span>{room.name}</span>
                                <span className="text-muted-foreground">{room.status}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <form onSubmit={handleCreateRoom} className="space-y-2">
                          <input
                            value={roomForm.name}
                            onChange={(e) => setRoomForm((s) => ({ ...s, name: e.target.value }))}
                            placeholder="Room name"
                            className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                            required
                          />
                          <input
                            value={roomForm.maxParticipants}
                            onChange={(e) => setRoomForm((s) => ({ ...s, maxParticipants: e.target.value }))}
                            placeholder="Max participants (optional)"
                            className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                          />
                          <button
                            type="submit"
                            className="w-full text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30"
                          >
                            Create Room
                          </button>
                        </form>
                      </div>

                      <div className="bg-card shadow-sm border border-border rounded-xl p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-semibold text-foreground">Live Polls</p>
                          <span className="text-xs text-muted-foreground">{polls.length}</span>
                        </div>
                        {polls.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No polls created.</p>
                        ) : (
                          <div className="space-y-2">
                            {polls.map((poll) => (
                              <div key={poll.id} className="text-xs text-muted-foreground bg-card shadow-sm rounded-xl px-3 py-2">
                                <p className="font-semibold">{poll.question}</p>
                                <p className="text-muted-foreground">{poll.poll_type} · {poll.status}</p>
                              </div>
                            ))}
                          </div>
                        )}
                        <form onSubmit={handleCreatePoll} className="space-y-2">
                          <input
                            value={pollForm.question}
                            onChange={(e) => setPollForm((s) => ({ ...s, question: e.target.value }))}
                            placeholder="Poll question"
                            className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                            required
                          />
                          <div className="flex items-center gap-2">
                            <select
                              value={pollForm.pollType}
                              onChange={(e) => setPollForm((s) => ({ ...s, pollType: e.target.value }))}
                              className="flex-1 bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-xs text-foreground"
                            >
                              <option value="poll">Poll</option>
                              <option value="quiz">Quiz</option>
                            </select>
                            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <input
                                type="checkbox"
                                checked={pollForm.allowMultiple}
                                onChange={(e) => setPollForm((s) => ({ ...s, allowMultiple: e.target.checked }))}
                                className="h-4 w-4 rounded border-border bg-muted"
                              />
                              Multi-select
                            </label>
                          </div>
                          <div className="space-y-2">
                            {pollForm.options.map((option, index) => (
                              <input
                                key={`poll-option-${index}`}
                                value={option}
                                onChange={(e) => {
                                  const next = [...pollForm.options];
                                  next[index] = e.target.value;
                                  setPollForm((s) => ({ ...s, options: next }));
                                }}
                                placeholder={`Option ${index + 1}`}
                                className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                                required={index < 2}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPollForm((s) => ({ ...s, options: [...s.options, ''] }))}
                              className="flex-1 text-xs font-semibold px-3 py-2 rounded-xl bg-card shadow-sm text-muted-foreground border border-border hover:bg-muted"
                            >
                              Add option
                            </button>
                            {pollForm.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() => setPollForm((s) => ({ ...s, options: s.options.slice(0, -1) }))}
                                className="flex-1 text-xs font-semibold px-3 py-2 rounded-xl bg-card shadow-sm text-muted-foreground border border-border hover:bg-muted"
                              >
                                Remove option
                              </button>
                            )}
                          </div>
                          <button
                            type="submit"
                            className="w-full text-xs font-semibold px-3 py-2 rounded-xl bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30"
                          >
                            Create Poll
                          </button>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {canEdit && (
                <form onSubmit={handleScheduleSession} className="p-5 border-t border-border space-y-4">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-primary" />
                    <p className="text-sm font-bold text-foreground">Schedule a session</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      value={sessionForm.title}
                      onChange={(e) => setSessionForm((s) => ({ ...s, title: e.target.value }))}
                      placeholder="Session title"
                      className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
                      required
                    />
                    <select
                      value={sessionForm.provider}
                      onChange={(e) => setSessionForm((s) => ({ ...s, provider: e.target.value }))}
                      className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-sm text-foreground"
                    >
                      <option value="zoom">Zoom</option>
                      <option value="google_meet">Google Meet</option>
                      <option value="microsoft_teams">Microsoft Teams</option>
                    </select>
                    <input
                      type="datetime-local"
                      value={sessionForm.scheduledStart}
                      onChange={(e) => setSessionForm((s) => ({ ...s, scheduledStart: e.target.value }))}
                      className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-sm text-foreground"
                      required
                    />
                    <input
                      type="datetime-local"
                      value={sessionForm.scheduledEnd}
                      onChange={(e) => setSessionForm((s) => ({ ...s, scheduledEnd: e.target.value }))}
                      className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-sm text-foreground"
                      required
                    />
                  </div>
                  <textarea
                    value={sessionForm.description}
                    onChange={(e) => setSessionForm((s) => ({ ...s, description: e.target.value }))}
                    placeholder="Description (optional)"
                    className="w-full bg-card shadow-sm border border-border rounded-xl px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
                    rows={2}
                  />
                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sessionForm.recordingEnabled}
                        onChange={(e) => setSessionForm((s) => ({ ...s, recordingEnabled: e.target.checked }))}
                        className="h-4 w-4 rounded border-border bg-muted"
                      />
                      Recording
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sessionForm.allowBreakoutRooms}
                        onChange={(e) => setSessionForm((s) => ({ ...s, allowBreakoutRooms: e.target.checked }))}
                        className="h-4 w-4 rounded border-border bg-muted"
                      />
                      Breakout rooms
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sessionForm.allowScreenSharing}
                        onChange={(e) => setSessionForm((s) => ({ ...s, allowScreenSharing: e.target.checked }))}
                        className="h-4 w-4 rounded border-border bg-muted"
                      />
                      Screen sharing
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sessionForm.allowPolls}
                        onChange={(e) => setSessionForm((s) => ({ ...s, allowPolls: e.target.checked }))}
                        className="h-4 w-4 rounded border-border bg-muted"
                      />
                      Polls & quizzes
                    </label>
                  </div>
                  <div>
                    <button
                      type="submit"
                      disabled={sessionSaving}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30 disabled:opacity-50"
                    >
                      {sessionSaving ? 'Scheduling...' : 'Schedule Session'}
                    </button>
                  </div>
                </form>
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
