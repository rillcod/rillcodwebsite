import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppError } from '@/lib/errors';
import { resolveSessionStudents } from '@/lib/live-sessions/notify';
import { closeForgotten, tellWhoMissed } from '@/lib/live-sessions/recording-store';
import { closeLeftOverRooms, closeLiveRoom } from '@/lib/live-sessions/close-rooms';
import { remindHelpHours } from '@/lib/special-programs/help-hour-server';
import { recordCompletedLiveTeaching } from '@/lib/live-sessions/teaching-delivery';
import { notificationsService } from './notifications.service';
import { sendPushNotification, buildNotificationUrl } from '@/lib/push';
import type { Database } from '@/types/supabase';

export interface ScheduleSessionParams {
    hostId: string;
    title: string;
    description?: string;
    scheduledAt: string; // ISO string
    durationMinutes?: number;
    platform?: 'zoom' | 'google_meet' | 'teams' | 'discord' | 'other';
    sessionUrl?: string;
    programId?: string;
    schoolId?: string;
    notes?: string;
}

type LiveSessionUpdate = Database['public']['Tables']['live_sessions']['Update'];
type LiveSessionPollOptionInsert = Database['public']['Tables']['live_session_poll_options']['Insert'];
type LiveSessionPollResponseInsert = Database['public']['Tables']['live_session_poll_responses']['Insert'];

export class LiveSessionService {
    async scheduleLiveSession(params: ScheduleSessionParams) {
        const supabase = await createClient();

        const { data: session, error: dbErr } = await supabase
            .from('live_sessions')
            .insert([{
                host_id: params.hostId,
                title: params.title,
                description: params.description ?? null,
                scheduled_at: params.scheduledAt,
                duration_minutes: params.durationMinutes ?? 60,
                platform: params.platform ?? 'zoom',
                session_url: params.sessionUrl ?? null,
                program_id: params.programId ?? null,
                school_id: params.schoolId ?? null,
                notes: params.notes ?? null,
                status: 'scheduled',
            }])
            .select()
            .single();

        if (dbErr) throw new AppError(dbErr.message, 500);

        // Send notifications to enrolled students if program_id provided
        if (params.programId) {
            const { data: enrollments } = await allRows(supabase
                .from('enrollments')
                .select('user_id')
                .eq('program_id', params.programId)
                .eq('status', 'active'));

            for (const { user_id } of enrollments ?? []) {
                if (!user_id) continue;
                await notificationsService.logNotification(
                    user_id,
                    'New Live Session Scheduled',
                    `A new live session "${params.title}" has been scheduled.`,
                    'info'
                );
            }
        }

        return session;
    }

    async updateSessionStatus(sessionId: string, status: 'scheduled' | 'live' | 'completed' | 'cancelled') {
        const supabase = await createClient();

        const { data, error } = await supabase
            .from('live_sessions')
            .update({ status })
            .eq('id', sessionId)
            .select()
            .single();

        if (error) throw new AppError(error.message, 500);

        if (status === 'completed' || status === 'cancelled') await closeLiveRoom(sessionId);
        if (status === 'completed' && data) {
            await this.logCompletionInteractions(data);
        }

        return data;
    }

    async updateSessionDetails(sessionId: string, updates: Partial<{
        title: string;
        description: string;
        scheduledAt: string;
        durationMinutes: number;
        platform: 'zoom' | 'google_meet' | 'teams' | 'discord' | 'other';
        sessionUrl: string;
        programId: string;
        schoolId: string;
        recordingUrl: string;
        notes: string;
        status: 'scheduled' | 'live' | 'completed' | 'cancelled';
    }>) {
        const supabase = await createClient();
        const payload: LiveSessionUpdate = {};
        if (updates.title !== undefined) payload.title = updates.title;
        if (updates.description !== undefined) payload.description = updates.description;
        if (updates.scheduledAt !== undefined) payload.scheduled_at = updates.scheduledAt;
        if (updates.durationMinutes !== undefined) payload.duration_minutes = updates.durationMinutes;
        if (updates.platform !== undefined) payload.platform = updates.platform;
        if (updates.sessionUrl !== undefined) payload.session_url = updates.sessionUrl;
        if (updates.programId !== undefined) payload.program_id = updates.programId;
        if (updates.schoolId !== undefined) payload.school_id = updates.schoolId;
        if (updates.recordingUrl !== undefined) payload.recording_url = updates.recordingUrl;
        if (updates.notes !== undefined) payload.notes = updates.notes;
        if (updates.status !== undefined) payload.status = updates.status;

        const { data, error } = await supabase
            .from('live_sessions')
            .update(payload)
            .eq('id', sessionId)
            .select()
            .single();

        if (error) throw new AppError(error.message, 500);

        if (updates.status === 'completed' || updates.status === 'cancelled') await closeLiveRoom(sessionId);
        if (updates.status === 'completed' && data) {
            await this.logCompletionInteractions(data);
        }

        return data;
    }

    async joinSession(sessionId: string, userId: string): Promise<string> {
        const supabase = await createClient();

        // Record attendance (upsert-style)
        const { data: existing } = await supabase
            .from('live_session_attendance')
            .select('id')
            .eq('session_id', sessionId)
            .eq('portal_user_id', userId)
            .single();

        if (!existing) {
            await supabase.from('live_session_attendance').insert([{
                session_id: sessionId,
                portal_user_id: userId,
                joined_at: new Date().toISOString(),
            }]);
        }

        // Return the session URL
        const { data: session, error } = await supabase
            .from('live_sessions')
            .select('session_url, status')
            .eq('id', sessionId)
            .single();

        if (error || !session) throw new AppError('Session not found', 404);

        if (session.status !== 'live' && session.status !== 'scheduled') {
            throw new AppError('This session is no longer active', 400);
        }

        return session.session_url ?? '';
    }

    async leaveSession(sessionId: string, userId: string) {
        const supabase = await createClient();

        const { data: attendance } = await supabase
            .from('live_session_attendance')
            .select('id, joined_at')
            .eq('session_id', sessionId)
            .eq('portal_user_id', userId)
            .single();

        if (attendance && attendance.joined_at) {
            const leftAt = new Date();
            const joinedAt = new Date(attendance.joined_at);
            const durationMinutes = Math.floor((leftAt.getTime() - joinedAt.getTime()) / 60000);

            await supabase
                .from('live_session_attendance')
                .update({ left_at: leftAt.toISOString(), duration_minutes: durationMinutes })
                .eq('id', attendance.id);
        }

        return true;
    }

    async listSessions(filters?: { programId?: string; hostId?: string; schoolId?: string }) {
        const supabase = await createClient();
        let query = supabase
            .from('live_sessions')
            .select('*')
            .order('scheduled_at', { ascending: true });

        if (filters?.programId) query = query.eq('program_id', filters.programId);
        if (filters?.hostId) query = query.eq('host_id', filters.hostId);
        if (filters?.schoolId) query = query.eq('school_id', filters.schoolId);

        const { data, error } = await query;
        if (error) throw new AppError(error.message, 500);
        return data ?? [];
    }

    async getSession(sessionId: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_sessions')
            .select('*')
            .eq('id', sessionId)
            .single();
        if (error) throw new AppError(error.message, 500);
        return data;
    }

    /**
     * Parents to notify about a session, given the students in scope.
     *
     * The hop matters: `parent_student_links.student_id` references `students.id`, NOT
     * `portal_users.id`. Joining a portal user id straight onto it matches nothing and the
     * feature silently notifies no one — the failure mode is total silence, not an error.
     *
     * Staff switch parent alerts on per series; a parent can still mute them for themselves
     * via notification_preferences.live_session_reminders.
     */
    private async parentsForStudents(studentUserIds: string[]): Promise<string[]> {
        if (studentUserIds.length === 0) return [];
        const supabase = createAdminClient();

        // portal_users.id → students.id
        const { data: students } = await supabase
            .from('students')
            .select('id')
            .in('user_id', studentUserIds);
        const studentIds = (students ?? []).map((s: any) => s.id).filter(Boolean);
        if (studentIds.length === 0) return [];

        const { data: links } = await supabase
            .from('parent_student_links')
            .select('parent_id')
            .in('student_id', studentIds);
        const parentIds = [...new Set((links ?? []).map((l: any) => l.parent_id).filter(Boolean))];
        if (parentIds.length === 0) return [];

        // Respect an individual parent's opt-out. Missing row = default on.
        // Cast: live_session_reminders arrives with migration 20260929000023 and is not in
        // the generated Database type until `db:types:linked` is re-run.
        const { data: muted } = await (supabase as any)
            .from('notification_preferences')
            .select('portal_user_id')
            .in('portal_user_id', parentIds)
            .eq('live_session_reminders', false);
        const mutedIds = new Set((muted ?? []).map((p: any) => p.portal_user_id));

        return parentIds.filter((id) => !mutedIds.has(id));
    }

    async sendSessionReminders() {
        const supabase = createAdminClient();
        const now = new Date();
        const inFifteen = new Date(now.getTime() + 15 * 60 * 1000);

        // Keep the calendar populated before looking for what to remind about, so a series
        // created minutes ago still fires its first reminder on time.
        let materialised = { created: 0, errors: [] as string[] };
        try {
            const { materialiseSeries } = await import('@/lib/live-sessions/series');
            const r = await materialiseSeries(supabase as any, { now });
            materialised = { created: r.created, errors: r.errors };
            if (r.errors.length) console.error('[live-sessions] materialise errors', r.errors);
        } catch (e) {
            console.error('[live-sessions] materialiseSeries failed', e);
        }

        // Cast: live_sessions.series_id arrives with migration 20260929000023 and is not in
        // the generated Database type until `db:types:linked` is re-run.
        const { data: sessions, error } = await (supabase as any)
            .from('live_sessions')
            .select('id, title, scheduled_at, program_id, school_id, series_id, notes')
            .gte('scheduled_at', now.toISOString())
            .lte('scheduled_at', inFifteen.toISOString())
            // The teacher tells one class about a team talk. It is not for the whole school.
            .neq('platform', 'team_talk')
            .eq('status', 'scheduled') as {
                data: Array<{ id: string; title: string; scheduled_at: string; program_id: string | null; school_id: string | null; series_id: string | null; notes: string | null }> | null;
                error: { message: string } | null;
            };

        if (error) throw new AppError(error.message, 500);

        let parentsNotified = 0;

        for (const session of sessions ?? []) {
            const recipientIds = (await resolveSessionStudents(session)).map((student) => student.id);

            if (recipientIds.length === 0) continue;

            for (const userId of recipientIds) {
                // 1. In-app notification
                await notificationsService.logNotification(
                    userId,
                    'Live Session Reminder',
                    `Your live session "${session.title}" starts in 15 minutes.`,
                    'info'
                );

                // 2. Push Notification
                await sendPushNotification(
                    userId,
                    {
                        title: 'Live Session Reminder',
                        body: `Your live session "${session.title}" starts in 15 minutes.`,
                        url: buildNotificationUrl('live_session', session.id),
                    }
                );
            }

            // 3. Linked parents — only when staff enabled it on the series this session
            // belongs to. A one-off session has no series and so never notifies parents.
            if (!session.series_id) continue;
            const { data: series } = await (supabase as any)
                .from('live_session_series')
                .select('notify_parents')
                .eq('id', session.series_id)
                .maybeSingle();
            if (!(series as any)?.notify_parents) continue;

            const parentIds = await this.parentsForStudents(recipientIds);
            for (const parentId of parentIds) {
                await notificationsService.logNotification(
                    parentId,
                    'Class Reminder',
                    `Your child's class "${session.title}" starts in 15 minutes.`,
                    'info'
                );
                await sendPushNotification(parentId, {
                    title: 'Class Reminder',
                    body: `Your child's class "${session.title}" starts in 15 minutes.`,
                    url: buildNotificationUrl('live_session', session.id),
                });
            }
            parentsNotified += parentIds.length;
        }

        const closed = await this.closeOverdueSessions();
        // Each on its own: one that fails never stops the next.
        const attempt = async (what: string, work: () => Promise<number>) => { try { return await work(); } catch (e) { console.error(`[live-sessions] ${what}`, e); return 0; } };
        const roomsClosed = await attempt('rooms not closed', () => closeLeftOverRooms(supabase));
        const recordingsSaved = await attempt('recordings not closed', () => closeForgotten(supabase, now));
        const missedTold = await attempt('missed class not told', () => tellWhoMissed(supabase, now));
        const helpHours = await attempt('help hour not told', () => remindHelpHours(supabase, now));
        return {
            roomsClosed, recordingsSaved, missedTold, helpHours,
            processed: sessions?.length ?? 0,
            closed: closed.length,
            materialised: materialised.created,
            parentsNotified,
        };
    }

    /**
     * Nothing ever took a session out of 'live' except the host pressing End, so a class the
     * host simply closed the tab on stayed LIVE forever — a pulsing badge on the card and a
     * Join button dropping students into an empty room. Two sessions had been stuck for 24
     * and 35 days.
     *
     * The grace is deliberately long (and longer than JOIN_LATE_GRACE_MS, so this never closes
     * something a student could still legitimately be joining): ending a class that is actually
     * running is far worse than leaving a dead one up for an extra evening.
     */
    async closeOverdueSessions(graceMs = 6 * 60 * 60 * 1000) {
        const supabase = createAdminClient();
        const { data: live, error } = await supabase
            .from('live_sessions')
            .select('*')
            .eq('status', 'live');

        if (error) throw new AppError(error.message, 500);

        const now = Date.now();
        const overdue = (live ?? []).filter((s) => {
            const startedAt = s.scheduled_at ? new Date(s.scheduled_at).getTime() : NaN;
            if (!Number.isFinite(startedAt)) return false;   // no schedule → never auto-close
            const endsAt = startedAt + (Number(s.duration_minutes) || 60) * 60_000;
            return now > endsAt + graceMs;
        });

        const closed: string[] = [];
        for (const session of overdue) {
            const { error: updErr } = await supabase
                .from('live_sessions')
                .update({ status: 'completed' })
                .eq('id', session.id)
                .eq('status', 'live');   // no-op if the host ended it in the meantime
            if (updErr) {
                console.error('[live-sessions] could not auto-close', session.id, updErr.message);
                continue;
            }
            closed.push(session.id);
            await closeLiveRoom(session.id);
            // Same bookkeeping a host-pressed End would do — but a CRM hiccup must not stop
            // the sweep from closing the rest.
            try { await this.logCompletionInteractions(session); }
            catch (e) { console.error('[live-sessions] completion log failed', session.id, e); }
            // The teacher forgot to press End, but the lesson was still taught.
            const taught = await recordCompletedLiveTeaching({ db: supabase as any, liveSessionId: session.id, notes: session.notes, actorId: session.host_id })
                .catch((e) => ({ status: 'failed' as const, error: String(e) }));
            if (taught.status === 'failed') console.error('[live-sessions] lesson not recorded', session.id, taught.error);
        }

        if (closed.length) console.log('[live-sessions] auto-closed overdue sessions:', closed.length);
        return closed;
    }

    private async logCompletionInteractions(session: Database['public']['Tables']['live_sessions']['Row']) {
        const supabase = createAdminClient();

        // 1. Fetch all attendees for this session
        const { data: attendees, error: attErr } = await supabase
            .from('live_session_attendance')
            .select(`
                portal_user_id,
                portal_users (
                    full_name,
                    school_id
                )
            `)
            .eq('session_id', session.id)
            .not('portal_user_id', 'is', null);

        if (attErr || !attendees || attendees.length === 0) return;

        // 2. Fetch host name for the log
        const { data: host } = await supabase
            .from('portal_users')
            .select('full_name')
            .eq('id', session.host_id)
            .single();

        const hostName = host?.full_name || 'Instructor';

        // 3. Log for each student (contact)
        const studentInteractions: any[] = attendees.map(att => {
            const user = (Array.isArray(att.portal_users) ? att.portal_users[0] : att.portal_users) as any;
            return {
                contact_id: att.portal_user_id,
                contact_type: 'portal_user',
                contact_name: user?.full_name || 'Unknown Student',
                type: 'meeting',
                direction: 'inbound',
                content: `Attended live session: "${session.title}" (Duration: ${session.duration_minutes} min)`,
                staff_id: session.host_id,
                staff_name: hostName,
                created_at: new Date().toISOString()
            };
        });

        if (studentInteractions.length > 0) {
            await supabase.from('crm_interactions').insert(studentInteractions);
        }

        // 4. Log for each unique school involved
        const schoolsToLog = new Map<string, number>();
        attendees.forEach(att => {
            const user = (Array.isArray(att.portal_users) ? att.portal_users[0] : att.portal_users) as any;
            if (user?.school_id) {
                schoolsToLog.set(user.school_id, (schoolsToLog.get(user.school_id) || 0) + 1);
            }
        });

        if (schoolsToLog.size > 0) {
            const { data: schools } = await supabase
                .from('schools')
                .select('id, name')
                .in('id', Array.from(schoolsToLog.keys()));

            if (schools) {
                const schoolInteractions = schools.map(school => ({
                    contact_id: school.id,
                    contact_type: 'school',
                    contact_name: school.name,
                    type: 'meeting',
                    direction: 'inbound',
                    content: `Live session completed: "${session.title}". ${schoolsToLog.get(school.id)} student(s) from this school attended. Host: ${hostName}.`,
                    staff_id: session.host_id,
                    staff_name: hostName,
                    created_at: new Date().toISOString()
                }));
                await supabase.from('crm_interactions').insert(schoolInteractions);
            }
        }
    }

    // Breakout room methods (still supported by DB)
    async getSessionAttendance(sessionId: string) {
        const supabase = createAdminClient();
        const { data, error } = await supabase
            .from('live_session_attendance')
            .select(`
                id,
                portal_user_id,
                joined_at,
                left_at,
                duration_minutes,
                portal_users (full_name, role)
            `)
            .eq('session_id', sessionId)
            .order('joined_at', { ascending: true });
        if (error) throw new AppError(error.message, 500);
        return data ?? [];
    }

    async createBreakoutRoom(sessionId: string, name: string, maxParticipants?: number, createdBy?: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_session_breakout_rooms')
            .insert([{
                session_id: sessionId,
                name,
                max_participants: maxParticipants ?? null,
                created_by: createdBy ?? null,
                status: 'active',
            }])
            .select()
            .single();
        if (error) throw new AppError(error.message, 500);
        return data;
    }

    async listBreakoutRooms(sessionId: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_session_breakout_rooms')
            .select('*, live_session_breakout_participants(id)')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: true });
        if (error) throw new AppError(error.message, 500);

        return (data ?? []).map(room => ({
            ...room,
            participant_count: Array.isArray(room.live_session_breakout_participants)
                ? room.live_session_breakout_participants.length
                : 0,
        }));
    }

    async addBreakoutParticipant(roomId: string, userId: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_session_breakout_participants')
            .insert([{
                room_id: roomId,
                portal_user_id: userId,
                joined_at: new Date().toISOString(),
            }])
            .select()
            .single();
        if (error) throw new AppError(error.message, 500);
        return data;
    }

    async createPoll(
        sessionId: string,
        question: string,
        pollType: 'poll' | 'quiz',
        options: { text: string; isCorrect?: boolean }[],
        createdBy?: string,
        allowMultiple: boolean = false,
        askNow: boolean = false,
    ) {
        // The route has checked that this person runs the class.
        const supabase = createAdminClient();
        const { data: poll, error: pollErr } = await supabase
            .from('live_session_polls')
            .insert([{
                session_id: sessionId,
                question,
                poll_type: pollType,
                status: askNow ? 'live' : 'draft',
                started_at: askNow ? new Date().toISOString() : null,
                allow_multiple: allowMultiple,
                created_by: createdBy ?? null,
            }])
            .select()
            .single();

        if (pollErr) throw new AppError(pollErr.message, 500);

        if (options.length > 0) {
            const payload: LiveSessionPollOptionInsert[] = options.map((opt, index) => ({
                poll_id: poll.id,
                option_text: opt.text,
                order_index: index + 1,
                is_correct: opt.isCorrect ?? false,
            }));
            const { error: optsErr } = await supabase
                .from('live_session_poll_options')
                .insert(payload);
            if (optsErr) throw new AppError(optsErr.message, 500);
        }

        return poll;
    }

    /** Learners cannot read these tables themselves, so the route checks access and this reads for them. */
    async listPolls(sessionId: string) {
        const supabase = createAdminClient();
        const { data, error } = await supabase
            .from('live_session_polls')
            .select('id, question, status, options:live_session_poll_options(id, option_text, order_index, is_correct)')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: true });
        if (error) throw new AppError(error.message, 500);
        if (!data?.length) return { polls: [], answers: [] };
        const { data: answers, error: answersErr } = await allRows(supabase
            .from('live_session_poll_responses')
            .select('poll_id, option_id, portal_user_id')
            .in('poll_id', data.map((poll) => poll.id)));
        if (answersErr) throw new AppError(answersErr.message, 500);
        return { polls: data as any[], answers: (answers ?? []) as any[] };
    }

    async submitPollResponse(pollId: string, optionIds: string[], userId: string) {
        const supabase = await createClient();
        const payload: LiveSessionPollResponseInsert[] = optionIds.map(optionId => ({
            poll_id: pollId,
            option_id: optionId,
            portal_user_id: userId,
        }));
        const { error } = await supabase.from('live_session_poll_responses').insert(payload);
        if (error) throw new AppError(error.message, 500);
        return true;
    }
    async listQuestions(sessionId: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_session_questions')
            .select('*, portal_users!live_session_questions_user_fkey(full_name, avatar_url)')
            .eq('session_id', sessionId)
            .order('upvotes', { ascending: false })
            .order('created_at', { ascending: true });

        if (error) throw new AppError(error.message, 500);
        return data ?? [];
    }

    async postQuestion(sessionId: string, userId: string, body: string) {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('live_session_questions')
            .insert([{
                session_id: sessionId,
                user_id: userId,
                body: body.trim(),
            }])
            .select('*, portal_users!live_session_questions_user_fkey(full_name, avatar_url)')
            .single();

        if (error) throw new AppError(error.message, 500);
        return data;
    }

    async upvoteQuestion(questionId: string) {
        const supabase = await createClient();
        const { data, error } = await supabase.rpc('increment_question_upvotes', { question_id: questionId });
        if (error) {
            // Fallback if RPC doesn't exist
            const { data: q } = await supabase.from('live_session_questions').select('upvotes').eq('id', questionId).single();
            await supabase.from('live_session_questions').update({ upvotes: (q?.upvotes ?? 0) + 1 }).eq('id', questionId);
        }
        return true;
    }

    async answerQuestion(questionId: string, answer: string, answeredBy: string) {
        const supabase = createAdminClient();
        const { data, error } = await supabase
            .from('live_session_questions')
            .update({
                answer: answer.trim(),
                answered: true,
                answered_by: answeredBy,
                answered_at: new Date().toISOString(),
            })
            .eq('id', questionId)
            .select()
            .single();

        if (error) throw new AppError(error.message, 500);
        return data;
    }

    async deleteQuestion(questionId: string) {
        const { error } = await createAdminClient().from('live_session_questions').delete().eq('id', questionId);
        if (error) throw new AppError(error.message, 500);
        return true;
    }
}

export const liveSessionService = new LiveSessionService();
