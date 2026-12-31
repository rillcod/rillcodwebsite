// @refresh reset
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import LiveClassPanel, { useClassQuestions } from '@/components/live-session/LiveClassPanel';
import { buildClassTeachingHref } from '@/lib/curriculum/href';
import { endLiveClass } from '@/lib/live-sessions/end-class';
import { JOIN_EARLY_MS } from '@/lib/live-sessions/join-window';
import { joinLiveNotes, parseLiveTeachingLink, splitLiveNotes } from '@/lib/live-sessions/teaching-link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { motion, AnimatePresence } from 'framer-motion';

import ClassReplays from '@/components/live-session/ClassReplays';
import RecurrenceFields, { blankRecurrence, type RecurrenceForm, type TermOption } from '@/components/live-session/RecurrenceFields';
import { MOBILE_PAGE_BOTTOM, MOBILE_TOUCH_BTN } from '@/components/mobile/mobile-styles';
import BodyPortal from '@/components/ui/BodyPortal';
import LiveMeetingBoundary from '@/components/live-session/LiveMeetingBoundary';
import { toast } from 'sonner';
import { isJitsiUrl, isJaasUrl, isInternalClassroomUrl, normalizeLiveSessionUrl } from '@/lib/live-sessions/destination';

// Dynamic import — loads LiveKit CSS only on client, avoids SSR flash
const JaaSMeeting = dynamic(
  () => import('@/components/live-session/JaaSMeeting'),
  { ssr: false },
);

const LiveKitMeeting = dynamic(
  () => import('@/components/live-session/LiveKitMeeting'),
  { ssr: false, loading: () => (
    <BodyPortal>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0a0a0a]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
      </div>
    </BodyPortal>
  )},
);
import { VideoCameraIcon, PencilIcon, TrashIcon, PlusIcon, XMarkIcon, FilmIcon } from '@/lib/icons';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getYouTubeId(url: string) {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}
function getVimeoId(url: string) {
  const m = url.match(/vimeo\.com\/(\d+)/); return m ? m[1] : null;
}
function getRecordingType(url: string): 'youtube' | 'vimeo' | 'video' | 'link' {
  if (getYouTubeId(url)) return 'youtube';
  if (getVimeoId(url)) return 'vimeo';
  if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) return 'video';
  return 'link';
}
/** "Sat 3 Jan, 10:00" */
function whenText(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
function getCountdown(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0 || diff > 24 * 60 * 60 * 1000) return null;
  const totalMins = Math.floor(diff / 60000);
  const hrs = Math.floor(totalMins / 60), mins = totalMins % 60;
  return hrs > 0 ? `In ${hrs}h ${mins}m` : `In ${mins}m`;
}
function blankForm(): SessionForm {
  // The next full hour, on tomorrow's date when it is late at night.
  const now = new Date();
  now.setHours(now.getHours() + 1, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    title: '', description: '', platform: 'other', session_url: '',
    scheduled_date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    scheduled_time: `${pad(now.getHours())}:00`,
    duration_minutes: 60, school_id: '', program_id: '',
    status: 'scheduled', recording_url: '', notes: '',
  };
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface LiveSession {
  id: string; title: string; description: string | null;
  host_id: string; school_id: string | null; program_id: string | null;
  /** Set when this class was generated from a recurring series. */
  series_id?: string | null;
  session_url: string | null;
  platform: 'zoom' | 'google_meet' | 'teams' | 'discord' | 'other' | 'team_talk';
  /** The class of a team talk. */
  class_id?: string | null;
  scheduled_at: string; duration_minutes: number;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled';
  recording_url: string | null; notes: string | null; created_at: string;
  host?: { full_name: string; role: string };
  program?: { name: string };
}
interface School { id: string; name: string; }
interface Program { id: string; name: string; }
interface SessionForm {
  title: string; description: string;
  platform: 'zoom' | 'google_meet' | 'teams' | 'discord' | 'other';
  session_url: string; scheduled_date: string; scheduled_time: string;
  duration_minutes: number; school_id: string; program_id: string;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled';
  recording_url: string; notes: string;
  /** The week of a class plan this live class belongs to, saved with the notes. */
  link?: string | null;
}
type FilterTab = 'upcoming' | 'past';

// Whether the current viewer can manage (edit / delete / moderate) a given session.
// Mirrors the server-side canManageLiveSession(): an admin or the session host. A partner school watches,
// and our own staff plan and run the class.
function canManageSession(
  profile: { id?: string | null; role?: string | null; school_id?: string | null } | null | undefined,
  session: { host_id?: string | null; school_id?: string | null },
) {
  if (!profile?.role) return false;
  if (profile.role === 'admin') return true;
  if (session.host_id && session.host_id === profile.id) return true;
  return false;
}

/** One dialog for this page. It uses the app's own colours, so it reads well in light and dark. */
function Sheet({ title, note, onClose, children, footer }: { title: string; note?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-background text-foreground shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-base font-bold">{title}</h2>
            {note && <p className="truncate text-sm text-muted-foreground">{note}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex min-h-11 min-w-11 items-center justify-center text-muted-foreground"><XMarkIcon className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
        {footer && <div className="shrink-0 border-t border-border p-4 sm:px-6">{footer}</div>}
      </div>
    </div>
  );
}

function QuestionsSheet({ session, canManage, userId, onClose }: { session: LiveSession; canManage: boolean; userId: string; onClose: () => void }) {
  const questions = useClassQuestions(session.id);
  return (
    <Sheet title="Class questions" note={session.title} onClose={onClose}>
      <LiveClassPanel sessionId={session.id} canManage={canManage} userId={userId} live={session.status === 'live'} questions={questions} />
    </Sheet>
  );
}

function AttendanceSheet({ session, onClose }: { session: LiveSession; onClose: () => void }) {
  const [records, setRecords] = useState<any[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let left = false;
    fetch(`/api/live-sessions/${session.id}/attendance`, { cache: 'no-store' })
      .then(async (res) => { if (!res.ok) throw new Error(); const json = await res.json(); if (!left) setRecords(json.data ?? []); })
      .catch(() => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [session.id]);
  const clock = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null);
  const people = (records ?? []).map((row) => ({ ...row, person: Array.isArray(row.portal_users) ? row.portal_users[0] : row.portal_users }));
  const learners = people.filter((row) => row.person?.role === 'student');
  return (
    <Sheet title="Who joined" note={session.title} onClose={onClose}>
      {failed ? <p role="alert" className="text-sm">The list could not be loaded. Close this and try again.</p>
        : !records ? <p className="text-sm text-muted-foreground">Loading…</p>
          : people.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has joined.</p> : (
            <>
              <p className="mb-3 text-sm font-semibold">{learners.length} {learners.length === 1 ? 'learner' : 'learners'}</p>
              <ul className="divide-y divide-border">
                {people.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0 break-words">{row.person?.full_name ?? 'Unknown'}{row.person?.role && row.person.role !== 'student' ? ` (${row.person.role})` : ''}</span>
                    <span className="shrink-0 text-muted-foreground">{[clock(row.joined_at), clock(row.left_at)].filter(Boolean).join(' to ')}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
    </Sheet>
  );
}

function RecordingModal({ session, onClose }: { session: LiveSession; onClose: () => void }) {
  const url = session.recording_url!;
  const type = getRecordingType(url);
  const ytId = type === 'youtube' ? getYouTubeId(url) : null;
  const vmId = type === 'vimeo' ? getVimeoId(url) : null;

  return (
    <Sheet title="Watch again" note={session.title} onClose={onClose}>
          {ytId ? (
            <div className="aspect-video w-full">
              <iframe
                src={`https://www.youtube.com/embed/${ytId}`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : vmId ? (
            <div className="aspect-video w-full">
              <iframe
                src={`https://player.vimeo.com/video/${vmId}`}
                className="w-full h-full"
                allow="autoplay; fullscreen; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : type === 'video' ? (
            <video src={url} controls className="w-full max-h-[60dvh] bg-background" />
          ) : (
            <div className="flex flex-col items-center gap-4 py-10">
              <FilmIcon className="w-12 h-12 text-muted-foreground" />
              <p className="text-muted-foreground text-sm">The recording opens in a new page.</p>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
              >
                Open the recording
              </a>
            </div>
          )}
    </Sheet>
  );
}

// ─── Session Card ─────────────────────────────────────────────────────────────

function SessionCard({ session, canManage, role, onEdit, onDelete, onStopSeries, onJoin, onStart, onEnd, onRecording, onAttendance, onQuestions }: {
  session: LiveSession; canManage: boolean; role: string;
  onEdit: (s: LiveSession) => void; onDelete: (id: string) => void;
  onStopSeries: (s: LiveSession) => void;
  onJoin: (id: string, url: string | null) => void;
  onStart: (s: LiveSession) => void;
  onEnd: (s: LiveSession) => void;
  onRecording: (s: LiveSession) => void;
  onAttendance: (s: LiveSession) => void;
  onQuestions: (s: LiveSession) => void;
}) {
  const isLive = session.status === 'live';
  // A team talk is typed on the team page. It has no video room.
  const typed = session.platform === 'team_talk';
  const scheduled = session.status === 'scheduled';
  const countdown = scheduled ? getCountdown(session.scheduled_at) : null;
  const tooEarly = role === 'student' && scheduled && new Date(session.scheduled_at).getTime() - Date.now() > JOIN_EARLY_MS;
  const week = role === 'student' ? null : parseLiveTeachingLink(session.notes);
  const more = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary';
  const main = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold';

  return (
    <article className={`flex flex-col gap-4 rounded-2xl border bg-card p-4 ${isLive ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-border'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`text-xs font-semibold ${isLive ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}>
            {isLive ? '● Live now' : session.status === 'cancelled' ? 'Cancelled' : session.status === 'completed' ? 'Ended' : countdown ? `Starts ${countdown.toLowerCase()}` : 'Planned'}
            {session.series_id ? ' · Repeats' : ''}
          </p>
          <h3 className="mt-1 break-words text-lg font-bold leading-snug text-foreground">{session.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{whenText(session.scheduled_at)} · {session.duration_minutes} minutes</p>
          {session.host && <p className="text-sm text-muted-foreground">{session.host.full_name}</p>}
        </div>
        {canManage && !typed && (
          <div className="flex shrink-0">
            <button type="button" onClick={() => onEdit(session)} aria-label="Change this class" title="Change" className="flex min-h-11 min-w-9 items-center justify-center text-muted-foreground hover:text-primary"><PencilIcon className="h-4 w-4" /></button>
            <button type="button" onClick={() => onDelete(session.id)} aria-label="Delete this class" title="Delete" className="flex min-h-11 min-w-9 items-center justify-center text-muted-foreground hover:text-rose-600"><TrashIcon className="h-4 w-4" /></button>
          </div>
        )}
      </div>
      {session.description && <p className="line-clamp-2 text-sm text-foreground">{session.description}</p>}

      <div className="mt-auto space-y-1">
        {typed && (isLive || scheduled) && role !== 'school' && <Link href={role === 'student' ? '/dashboard/projects' : `/dashboard/projects?tab=groups&class=${session.class_id}`} className={`${main} bg-primary text-primary-foreground`}>{role === 'student' ? 'Open my team' : 'Open the teams'}</Link>}
        {isLive && !typed && <button type="button" onClick={() => onJoin(session.id, session.session_url)} className={`${main} bg-emerald-700 text-white hover:bg-emerald-800`}><VideoCameraIcon className="h-5 w-5" /> {canManage ? 'Enter the class' : 'Join the class'}</button>}
        {scheduled && canManage && !typed && <button type="button" onClick={() => onStart(session)} className={`${main} bg-primary text-primary-foreground`}><VideoCameraIcon className="h-5 w-5" /> Start class</button>}
        {scheduled && !canManage && !typed && (tooEarly
          ? <p className="py-2 text-sm text-muted-foreground">You can join 30 minutes before it starts.</p>
          : <button type="button" onClick={() => onJoin(session.id, session.session_url)} className={`${main} bg-primary text-primary-foreground`}>Join the class</button>)}
        {session.status === 'completed' && session.recording_url && <button type="button" onClick={() => onRecording(session)} className={`${main} bg-primary text-primary-foreground`}><FilmIcon className="h-5 w-5" /> Watch again</button>}
        <div className={typed ? 'hidden' : 'flex flex-wrap gap-x-5'}>
          {(isLive || session.status === 'completed') && <button type="button" onClick={() => onQuestions(session)} className={more}>Questions</button>}
          {canManage && !scheduled && session.status !== 'cancelled' && <button type="button" onClick={() => onAttendance(session)} className={more}>Who joined</button>}
          {week && <Link href={buildClassTeachingHref({ classId: week.classId, courseId: week.courseId, week: week.week, session: week.session })} className={more}>Class plan, week {week.week}</Link>}
          {canManage && session.series_id && scheduled && <button type="button" onClick={() => onStopSeries(session)} className={more}>Stop repeating</button>}
          {canManage && isLive && <button type="button" onClick={() => onEnd(session)} className="inline-flex min-h-11 items-center text-sm font-semibold text-rose-600 dark:text-rose-400">End class</button>}
        </div>
      </div>
    </article>
  );
}

// ─── Session Form ─────────────────────────────────────────────────────────────

function SessionModal({ initial, isEdit, schools, programs, terms, canGlobal, saving, error, onClose, onSave }: {
  initial: SessionForm; isEdit: boolean; schools: School[]; programs: Program[];
  terms: TermOption[];
  canGlobal: boolean; saving: boolean; error: string | null;
  onClose: () => void; onSave: (form: SessionForm, recurrence: RecurrenceForm, startNow?: boolean) => void;
}) {
  const [form, setForm] = useState<SessionForm>(initial);
  const [recurrence, setRecurrence] = useState<RecurrenceForm>(() => blankRecurrence(initial.scheduled_date));
  const [elsewhere, setElsewhere] = useState(!!initial.session_url && !isInternalClassroomUrl(initial.session_url) && !isJitsiUrl(initial.session_url));
  const set = (k: keyof SessionForm, v: string | number) => setForm(prev => ({ ...prev, [k]: v }));

  // A repeating series needs days, and a bound so it cannot generate forever.
  const recurrenceIncomplete = recurrence.enabled && (
    recurrence.weekdays.length === 0
    || (recurrence.boundary === 'term' ? !recurrence.term_id : !recurrence.ends_on)
  );
  const linkMissing = elsewhere && !/^https:\/\//i.test(form.session_url.trim());
  const incomplete = saving || !form.title.trim() || !form.scheduled_date || !form.scheduled_time || recurrenceIncomplete || linkMissing || (!canGlobal && schools.length > 0 && !form.school_id);

  const fieldCls = 'min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm';
  const labelCls = 'mb-1.5 block text-sm font-semibold text-foreground';

  return (
    <Sheet title={isEdit ? 'Change this live class' : 'New live class'} onClose={onClose} footer={
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <button type="button" onClick={() => onSave(form, recurrence)} disabled={incomplete}
          className={`min-h-12 flex-1 rounded-xl px-5 text-sm font-bold disabled:opacity-50 sm:flex-none ${isEdit || recurrence.enabled || elsewhere ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-foreground'}`}>
          {saving ? 'Saving…' : isEdit ? 'Save' : recurrence.enabled ? 'Save all the classes' : 'Save for later'}
        </button>
        {!isEdit && !recurrence.enabled && !elsewhere && (
          <button type="button" onClick={() => onSave(form, recurrence, true)} disabled={incomplete} className="min-h-12 flex-1 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white disabled:opacity-50 sm:flex-none">Start now</button>
        )}
      </div>
    }>
      <div className="space-y-5">
        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        {form.link && <p className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-sm">This belongs to the class plan. Only this class is told. When it ends and learners joined, the lesson is ticked as taught.</p>}

        <label className="block"><span className={labelCls}>What is the lesson?</span>
          <input type="text" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Week 3: Loops" className={fieldCls} />
        </label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="col-span-2 block sm:col-span-1"><span className={labelCls}>Date</span>
            <input type="date" value={form.scheduled_date} onChange={e => set('scheduled_date', e.target.value)} className={fieldCls} /></label>
          <label className="block"><span className={labelCls}>Time</span>
            <input type="time" value={form.scheduled_time} onChange={e => set('scheduled_time', e.target.value)} className={fieldCls} /></label>
          <label className="block"><span className={labelCls}>Minutes</span>
            <input type="number" min={5} max={480} value={form.duration_minutes} onChange={e => set('duration_minutes', Number(e.target.value))} className={fieldCls} /></label>
        </div>
        {(canGlobal || schools.length > 1) && (
          <label className="block"><span className={labelCls}>School</span>
            <select value={form.school_id} onChange={e => set('school_id', e.target.value)} className={fieldCls}>
              {canGlobal ? <option value="">All schools</option> : !form.school_id && <option value="">Choose a school</option>}
              {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
        )}
        {/* Editing one class must not silently rewrite the whole timetable, and a class plan week happens once. */}
        {!isEdit && !form.link && (
          <RecurrenceFields value={recurrence} onChange={setRecurrence} terms={terms} startTime={form.scheduled_time}
            durationMinutes={Number(form.duration_minutes) || 60} fieldCls={fieldCls} labelCls={labelCls} />
        )}
        {isEdit && (
          <label className="block"><span className={labelCls}>State</span>
            <select value={form.status} onChange={e => set('status', e.target.value)} className={fieldCls}>
              <option value="scheduled">Planned</option><option value="live">Live now</option><option value="completed">Ended</option><option value="cancelled">Cancelled</option>
            </select></label>
        )}

        <details open={elsewhere || (isEdit && !!(form.recording_url || form.notes))} className="rounded-2xl border border-border px-4">
          <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold">More choices</summary>
          <div className="space-y-5 pb-4">
            <label className="block"><span className={labelCls}>Message to learners</span>
              <textarea value={form.description} onChange={e => set('description', e.target.value)} rows={2} placeholder="Bring your exercise book." className={`${fieldCls} py-2`} /></label>
            {!form.link && (
              <label className="block"><span className={labelCls}>Only for one programme</span>
                <select value={form.program_id} onChange={e => set('program_id', e.target.value)} className={fieldCls}>
                  <option value="">Everyone in the school</option>
                  {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
            )}
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" checked={elsewhere} className="h-5 w-5 accent-primary" onChange={e => {
                setElsewhere(e.target.checked); set('session_url', '');
                set('platform', e.target.checked ? 'google_meet' : 'other');
              }} />
              Use Google Meet or another link
            </label>
            {elsewhere && (
              <div>
                <label className="block"><span className={labelCls}>Class link</span>
                  <input type="url" value={form.session_url} placeholder="https://meet.google.com/abc-defg-hij" className={fieldCls}
                    onChange={e => { const url = e.target.value; set('session_url', url); set('platform', /meet\.google/i.test(url) ? 'google_meet' : /zoom\./i.test(url) ? 'zoom' : /teams\./i.test(url) ? 'teams' : 'other'); }} /></label>
                <a href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Make a Google Meet link, then paste it here</a>
              </div>
            )}
            {isEdit && <label className="block"><span className={labelCls}>Recording link</span>
              <input type="url" value={form.recording_url} onChange={e => set('recording_url', e.target.value)} placeholder="https://" className={fieldCls} /></label>}
            <label className="block"><span className={labelCls}>My notes</span>
              <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} className={`${fieldCls} py-2`} /></label>
          </div>
        </details>
      </div>
    </Sheet>
  );
}

// ─── Live invitation (learner chooses when media starts) ─────────────────────

function AutoJoinToast({ session, onJoin, onDismiss }: {
  session: LiveSession; onJoin: () => void; onDismiss: () => void;
}) {
  return (
    <motion.div
      initial={{ y: 80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 80, opacity: 0 }}
      className="fixed bottom-[calc(var(--app-bottom-nav-height)+1rem)] left-1/2 z-[70] w-full max-w-md -translate-x-1/2 md:bottom-6"
    >
      <div className="mx-3 rounded-2xl border border-emerald-500/60 bg-card p-4 shadow-2xl flex items-center gap-4">
        {/* Pulse dot */}
        <div className="flex-shrink-0 w-10 h-10 bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-400" />
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">Your class is on</p>
          <p className="text-xs font-bold text-foreground truncate mt-0.5">{session.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Join when you are ready. Your attendance starts only after you enter.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={onJoin}
            className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Join Now
          </button>
          <button
            onClick={onDismiss}
            className="min-h-11 min-w-11 p-2.5 text-muted-foreground"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({ tab, canManage, onAdd }: { tab: FilterTab; canManage: boolean; onAdd: () => void }) {
  const text = tab === 'past' ? 'No past classes yet.' : canManage ? 'No live class is planned.' : 'No live class is planned. You will be told when one is.';
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-4 py-14 text-center">
      <VideoCameraIcon className="h-10 w-10 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{text}</p>
      {canManage && tab !== 'past' && <button type="button" onClick={onAdd} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Plan a live class</button>}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LiveSessionsPage() {
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const searchParams = useSearchParams();
  const [sessions, setSessions]     = useState<LiveSession[]>([]);
  const [schools, setSchools]       = useState<School[]>([]);
  const [programs, setPrograms]     = useState<Program[]>([]);
  const [terms, setTerms]           = useState<TermOption[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [filter, setFilter]         = useState<FilterTab>('upcoming');

  // Modals
  const [showModal, setShowModal]           = useState(false);
  const [editingSession, setEditingSession] = useState<LiveSession | null>(null);
  const [modalForm, setModalForm]           = useState<SessionForm>(blankForm());
  const [modalError, setModalError]         = useState<string | null>(null);
  const [saving, setSaving]                 = useState(false);
  const [jitsiSession, setJitsiSession]     = useState<LiveSession | null>(null);
  const [recordingSession, setRecordingSession] = useState<LiveSession | null>(null);
  const [attendanceSession, setAttendanceSession] = useState<LiveSession | null>(null);
  const [qaSession, setQaSession] = useState<LiveSession | null>(null);

  /** Stable so the memoised LiveKitMeeting survives realtime re-renders of this page. */
  const closeMeeting = useCallback(() => setJitsiSession(null), []);

  const canCreateSession = profile?.role === 'admin' || profile?.role === 'teacher';
  const canManage = canCreateSession;
  const isAdmin   = profile?.role === 'admin';

  // ── Data loading ────────────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true); setError(null);
    try {
      const supabase = createClient();
      const res = await fetch('/api/live-sessions', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load sessions');
      setSessions((json.data ?? []) as LiveSession[]);

      // Which schools this user may scope a session to (admin → all, teacher → assigned,
      // school → none). Resolved server-side so teacher_schools/RLS never blocks it.
      if (canCreateSession) {
        try {
          const sr = await fetch('/api/live-sessions/assignable-schools', { cache: 'no-store' });
          if (sr.ok) { const sj = await sr.json(); setSchools((sj.schools ?? []) as School[]); }
        } catch { /* non-fatal — modal simply won't show a school picker */ }
      }
      const { data: progs } = await supabase.from('programs').select('id, name').order('name');
      setPrograms(progs ?? []);

      // Terms bound a recurring series. Only future-ending ones are offerable — you cannot
      // schedule a timetable into a term that has already finished.
      if (canCreateSession) {
        const today = new Date().toISOString().slice(0, 10);
        const { data: termRows } = await supabase
          .from('academic_terms')
          .select('id, term_label, academic_year, start_date, end_date')
          .gte('end_date', today)
          .order('start_date', { ascending: true });
        setTerms((termRows ?? []) as TermOption[]);
      }
    } catch (err: any) {
      setError(err?.message ?? 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  }, [profile?.id, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-join toast for external sessions ──────────────────────────────────
  const [autoJoinToast, setAutoJoinToast] = useState<LiveSession | null>(null);

  // ── Realtime subscription ───────────────────────────────────────────────────
  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!profile) {
      // Avoid an eternal spinner if auth finished with no profile (PWA resume / soft logout).
      setLoading(false);
      return;
    }
    loadData();

    const db = createClient();
    const sub = db
      .channel('live_sessions_rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live_sessions' }, payload => {
        if (payload.eventType === 'UPDATE') {
          const updated = payload.new as LiveSession;
          setSessions(prev => prev.map(s => s.id === updated.id ? { ...s, ...updated } : s));

          // A team talk opens on the team page. The teacher calls that class.
          if (updated.platform === 'team_talk') return;

          // ── Auto-join when a session flips to "live" ──────────────────────
          const wasLive = payload.old?.status === 'live';
          const nowLive = updated.status === 'live';
          if (!wasLive && nowLive && profile.role === 'student') {
            // A live signal is an invitation, not attendance. Wait for the learner's
            // explicit Join action before opening media or recording attendance.
            setSessions(prev => {
              const full = prev.find(s => s.id === updated.id);
              if (full) setAutoJoinToast({ ...full, ...updated });
              return prev;
            });
          }
        } else if (payload.eventType === 'INSERT') {
          loadData(); // need host/program joins
        } else if (payload.eventType === 'DELETE') {
          setSessions(prev => prev.filter(s => s.id !== (payload.old as any).id));
        }
      })
      .subscribe();

    return () => { db.removeChannel(sub); };
  }, [authLoading, profileLoading, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Filtered list ───────────────────────────────────────────────────────────
  const filtered = sessions
    .filter((s) => (s.status === 'scheduled' || s.status === 'live') === (filter === 'upcoming'))
    // What is on now comes first, then the nearest class; past classes run newest first.
    .sort((a, b) => filter === 'past'
      ? b.scheduled_at.localeCompare(a.scheduled_at)
      : Number(b.status === 'live') - Number(a.status === 'live') || a.scheduled_at.localeCompare(b.scheduled_at));

  // ── CRUD handlers ───────────────────────────────────────────────────────────
  function openCreate(prefill?: Partial<SessionForm>) {
    setEditingSession(null);
    const base = { ...blankForm(), ...prefill };
    // Non-admins can't broadcast globally — preselect their (first) assigned school so
    // the picker is never empty. Admins keep the "All schools (global)" default.
    if (!base.school_id && !isAdmin && schools.length > 0) base.school_id = schools[0].id;
    setModalForm(base); setModalError(null); setShowModal(true);
  }

  // Deep-link from class teaching workspace: ?create=1&title=...&notes=...
  useEffect(() => {
    if (authLoading || loading || !profile || !canCreateSession) return;
    if (searchParams.get('create') !== '1') return;
    if (showModal) return;
    const title = searchParams.get('title')?.trim() || '';
    const notes = searchParams.get('notes')?.trim() || '';
    const { link, text } = splitLiveNotes(notes);
    const asked = searchParams.get('school_id') ?? '';
    openCreate({
      title,
      notes: text,
      link,
      program_id: searchParams.get('program_id') ?? '',
      school_id: (isAdmin || schools.some((school) => school.id === asked) ? asked : '') || profile.school_id || schools[0]?.id || '',
    });
    // Strip the create flag so refresh doesn't re-open the modal forever.
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('create');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, loading, profile?.id, schools.length, canCreateSession]);

  function openEdit(s: LiveSession) {
    const d = new Date(s.scheduled_at);
    const pad = (n: number) => String(n).padStart(2, '0');
    setEditingSession(s);
    setModalForm({
      title: s.title, description: s.description ?? '', platform: s.platform === 'team_talk' ? 'other' : s.platform,
      session_url: s.session_url ?? '',
      scheduled_date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      scheduled_time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      duration_minutes: s.duration_minutes, school_id: s.school_id ?? '',
      program_id: s.program_id ?? '', status: s.status,
      recording_url: s.recording_url ?? '', notes: splitLiveNotes(s.notes).text, link: splitLiveNotes(s.notes).link,
    });
    setModalError(null); setShowModal(true);
  }

  async function handleSave(form: SessionForm, recurrence?: RecurrenceForm, startNow?: boolean) {
    if (!profile) return;
    setSaving(true); setModalError(null);
    try {
      // A repeating class is a different object: the series owns the pattern and the cron
      // materialises the individual classes from it.
      if (recurrence?.enabled && !editingSession) {
        const res = await fetch('/api/live-sessions/series', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: form.title.trim(),
            description: form.description.trim() || null,
            platform: form.platform,
            weekdays: recurrence.weekdays,
            start_time: form.scheduled_time,
            duration_minutes: Number(form.duration_minutes) || 60,
            school_id: form.school_id || profile?.school_id || (schools[0]?.id ?? null),
            program_id: form.program_id || null,
            term_id: recurrence.boundary === 'term' ? recurrence.term_id : null,
            starts_on: recurrence.boundary === 'custom' ? (recurrence.starts_on || form.scheduled_date) : form.scheduled_date,
            ends_on: recurrence.boundary === 'custom' ? recurrence.ends_on : null,
            notify_parents: recurrence.notify_parents,
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || 'Failed to create the series');
        setShowModal(false);
        await loadData();
        return;
      }

      let scheduled_at: string;
      try {
        const d = form.scheduled_date || new Date().toISOString().split('T')[0];
        const t = form.scheduled_time || '10:00';
        const parsed = new Date(`${d}T${t}`);
        scheduled_at = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
      } catch {
        scheduled_at = new Date().toISOString();
      }
      const resolvedSchoolId = form.school_id || profile?.school_id || (schools[0]?.id ?? null);
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        platform: form.platform,
        // Auto-generate Jitsi URL if platform is jitsi and no URL set
        session_url: form.session_url.trim() || null,
        scheduled_at: startNow ? new Date().toISOString() : scheduled_at,
        duration_minutes: Number(form.duration_minutes) || 60,
        school_id: resolvedSchoolId,
        program_id: form.program_id || null,
        status: startNow ? 'live' : form.status,
        recording_url: form.recording_url.trim() || null,
        notes: joinLiveNotes(form.link, form.notes),
      };

      const url = editingSession
        ? `/api/live-sessions/${editingSession.id}`
        : '/api/live-sessions';
      const method = editingSession ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(saved.error || 'Failed to save');
      setShowModal(false);
      if (startNow && saved.data?.id) setJitsiSession({ ...saved.data, session_url: `livekit:${saved.data.id}` });
      await loadData();
    } catch (err: any) {
      setModalError(err?.message ?? 'Failed to save session');
    } finally { setSaving(false); }
  }

  // Stopping a series keeps the classes that already ran — they have attendance and replays
  // attached — and only clears the ones still ahead.
  async function handleStopSeries(session: LiveSession) {
    if (!session.series_id) return;
    if (!confirm(
      `Stop the repeating series for "${session.title}"?\n\n`
      + 'Upcoming classes that nobody has joined will be removed. '
      + 'Classes that already ran are kept, with their attendance and replays.',
    )) return;
    try {
      const res = await fetch(`/api/live-sessions/series/${session.series_id}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to stop the series');
      await loadData();
    } catch (err: any) { toast.error(err?.message ?? 'Failed to stop the series'); }
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this live session? This cannot be undone.')) return;
    try {
      const res = await fetch(`/api/live-sessions/${id}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to delete'); }
      // Realtime will handle removal from state
    } catch (err: any) { toast.error(err?.message ?? 'Failed to delete session'); }
  }

  // ── Start / End session (host only) ────────────────────────────────────────
  async function handleStart(session: LiveSession) {
    const outside = !!session.session_url && !isInternalClassroomUrl(session.session_url) && !isJitsiUrl(session.session_url);
    // The other page has to open on the tap itself, or the browser blocks it.
    if (outside) void handleJoin(session.id, session.session_url);
    try {
      // Mark as live — LiveKit room is created on-demand via token
      const response = await fetch(`/api/live-sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(outside ? { status: 'live' } : { status: 'live', session_url: `livekit:${session.id}` }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The session could not be started.');
      if (outside) return;
      // Open the meeting immediately for the host
      const s = { ...session, session_url: `livekit:${session.id}` };
      setJitsiSession(s);
    } catch (err: any) { toast.error(err?.message ?? 'The session could not be started.'); }
  }

  async function handleEnd(session: LiveSession) {
    if (!confirm('End this class for everyone?')) return;
    try {
      const { ok, message } = await endLiveClass(session.id);
      if (ok) toast.success(message); else toast.warning(message);
      if (jitsiSession?.id === session.id) setJitsiSession(null);
    } catch (err: any) { toast.error(err?.message ?? 'The session could not be ended.'); }
  }

  async function handleJoin(id: string, url: string | null): Promise<boolean> {
    let resolvedUrl: string;
    try {
      resolvedUrl = normalizeLiveSessionUrl(url || `livekit:${id}`, { sessionId: id, allowInternal: true })!;
    } catch (err: any) {
      toast.error(err?.message ?? 'This classroom link is not valid.');
      return false;
    }
    const externalWindow = !isInternalClassroomUrl(resolvedUrl) && !isJitsiUrl(resolvedUrl)
      ? window.open('', '_blank')
      : null;
    if (externalWindow) externalWindow.opener = null;

    try {
      const joinResponse = await fetch(`/api/live-sessions/${id}/join`, { method: 'POST' });
      const joinPayload = await joinResponse.json().catch(() => ({}));
      if (!joinResponse.ok) throw new Error(joinPayload.error || 'You could not join this session.');

      if (isInternalClassroomUrl(resolvedUrl) || isJitsiUrl(resolvedUrl)) {
        const session = sessions.find(s => s.id === id) ?? null;
        if (!session) throw new Error('This session is no longer in your live-session list.');
        setJitsiSession({ ...session, session_url: resolvedUrl });
      } else if (!externalWindow) {
        throw new Error('Allow pop-ups to open this external classroom.');
      } else {
        externalWindow.location.href = resolvedUrl;
      }
      return true;
    } catch (err: any) {
      if (externalWindow && !externalWindow.closed) externalWindow.close();
      toast.error(err?.message ?? 'You could not join this session.');
      return false;
    }
  }

  // ── Loading state ───────────────────────────────────────────────────────────
  if (authLoading || profileLoading || loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center bg-background mobile-page-root">
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const liveSessions    = sessions.filter(s => s.status === 'live');
  const pastCount       = sessions.filter(s => s.status === 'completed' || s.status === 'cancelled').length;
  const TABS: { key: FilterTab; label: string; count: number }[] = [
    { key: 'upcoming', label: 'Now and next', count: sessions.length - pastCount },
    { key: 'past',     label: 'Past',         count: pastCount },
  ];

  return (
    <div className={`bg-background text-foreground selection:bg-primary/30 mobile-page-root ${MOBILE_PAGE_BOTTOM}`}>
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:space-y-8 sm:px-6 lg:px-8 lg:py-8">

        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Live classes</h1>
            {!canManage && <p className="mt-1 text-sm text-muted-foreground">Join, answer and ask your teacher.</p>}
          </div>
          {canCreateSession && (
            <button type="button" onClick={() => openCreate()} className={`${MOBILE_TOUCH_BTN} bg-primary px-5 text-primary-foreground`}>
              <PlusIcon className="h-4 w-4" /> New live class
            </button>
          )}
        </header>

        {/* ── Error ── */}
        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex gap-2" role="tablist" aria-label="Which classes">
          {TABS.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={filter === t.key} onClick={() => setFilter(t.key)}
              className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${filter === t.key ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-foreground'}`}>
              {t.label}{t.count > 0 ? ` (${t.count})` : ''}
            </button>
          ))}
        </div>

        {/* ── Session Grid ── */}
        {filtered.length === 0 ? (
          <EmptyState tab={filter} canManage={canCreateSession} onAdd={() => openCreate()} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(s => (
              <SessionCard
                key={s.id}
                session={s}
                role={profile?.role ?? ''}
                canManage={canManageSession(profile, s)}
                onEdit={openEdit}
                onDelete={handleDelete}
                onStopSeries={handleStopSeries}
                onJoin={handleJoin}
                onStart={handleStart}
                onEnd={handleEnd}
                onRecording={setRecordingSession}
                onAttendance={setAttendanceSession}
                onQuestions={setQaSession}
              />
            ))}
          </div>
        )}

        {/* ── Class Replays — cloud recordings (host sees their own, admin all) ── */}
        <div className="mt-10">
          <ClassReplays heading="Class Replays" />
        </div>
      </div>

      {/* ── Modals ── */}
      {showModal && (
        <SessionModal
          terms={terms}
          initial={modalForm}
          isEdit={!!editingSession}
          schools={schools}
          programs={programs}
          canGlobal={isAdmin}
          saving={saving}
          error={modalError}
          onClose={() => setShowModal(false)}
          onSave={handleSave}
        />
      )}
      {attendanceSession && (
        <AttendanceSheet
          session={attendanceSession}
          onClose={() => setAttendanceSession(null)}
        />
      )}
      {qaSession && (
        <QuestionsSheet
          session={qaSession}
          canManage={canManageSession(profile, qaSession)}
          userId={profile?.id ?? ''}
          onClose={() => setQaSession(null)}
        />
      )}
      {recordingSession && recordingSession.recording_url && (
        <RecordingModal
          session={recordingSession}
          onClose={() => setRecordingSession(null)}
        />
      )}
      {jitsiSession && isJaasUrl(jitsiSession.session_url) && (
        <JaaSMeeting
          key={jitsiSession.id}
          sessionId={jitsiSession.id}
          sessionTitle={jitsiSession.title}
          onClose={closeMeeting}
        />
      )}
      {jitsiSession && !isJaasUrl(jitsiSession.session_url) && (
        <LiveMeetingBoundary key={jitsiSession.id} sessionId={jitsiSession.id} sessionTitle={jitsiSession.title} onClose={closeMeeting}>
          <LiveKitMeeting
            sessionId={jitsiSession.id}
            sessionTitle={jitsiSession.title}
            onClose={closeMeeting}
          />
        </LiveMeetingBoundary>
      )}

      {/* ── Auto-join toast for external sessions ── */}
      <AnimatePresence>
        {autoJoinToast && (
          <AutoJoinToast
            session={autoJoinToast}
            onJoin={() => {
              void handleJoin(autoJoinToast.id, autoJoinToast.session_url)
                .then(joined => { if (joined) setAutoJoinToast(null); });
            }}
            onDismiss={() => setAutoJoinToast(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
