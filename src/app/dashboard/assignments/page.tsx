// @refresh reset
'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { fetchJsonWithTimeout, fetchWithTimeoutOrThrow } from '@/lib/async-timeout';
import { assignmentMessage } from '@/lib/assignments/assignment-sheet';
import { assignmentKindLabel } from '@/lib/assignments/kinds';
import { learnerSubmissionLabel, learnerSubmissionState } from '@/lib/assignments/learner-state';
import ShareToParentModal from '@/components/share/ShareToParentModal';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { boxLook } from '@/components/forms/FormKit';

/** How many are drawn at once. The count on each button is always the full one. */
const STEP = 30;

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** The whole of the last day still counts. */
function isPast(due?: string | null) {
  if (!due) return false;
  const last = new Date(due);
  const now = new Date();
  return Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()) < Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

const dueTime = (value?: string | null) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
};

type Group = { key: string; label: string; none: string; list: any[] };

const waitingIn = (a: any) => (a.assignment_submissions ?? []).filter((s: any) => learnerSubmissionState(s.status) === 'review').length;

function staffGroups(items: any[], marks: boolean): Group[] {
  const given = items.filter((a) => a.is_active !== false);
  return [
    { key: 'mark', label: marks ? 'To mark' : 'Being marked', none: 'Nothing is waiting to be marked.', list: items.filter((a) => waitingIn(a) > 0) },
    { key: 'open', label: 'Open now', none: 'No work is open now.', list: given.filter((a) => !isPast(a.due_date)) },
    { key: 'past', label: 'Past its day', none: 'Nothing has passed its day.', list: given.filter((a) => isPast(a.due_date)).reverse() },
    { key: 'held', label: 'Not given out yet', none: 'Everything has been given out.', list: items.filter((a) => a.is_active === false) },
  ];
}

const own = (a: any) => a.assignment_submissions?.[0] ?? null;

function learnerGroups(items: any[]): Group[] {
  const state = (a: any) => learnerSubmissionState(own(a)?.status);
  return [
    { key: 'todo', label: 'To do', none: 'You have nothing to hand in.', list: items.filter((a) => ['action', 'unknown'].includes(state(a))) },
    { key: 'waiting', label: 'With your teacher', none: 'Nothing is waiting for your teacher.', list: items.filter((a) => state(a) === 'review') },
    { key: 'marked', label: 'Marked', none: 'No work has been marked yet.', list: items.filter((a) => state(a) === 'complete').reverse() },
  ];
}

function AssignmentsPageInner() {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const role = profile?.role ?? 'student';
  const isStaff = role === 'admin' || role === 'teacher' || role === 'school';
  /** A school reads; the office and teachers make, change and mark. */
  const canMark = role === 'admin' || role === 'teacher';

  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState(searchParams?.get('type') || 'all');
  const [chosen, setChosen] = useState('');
  const [shown, setShown] = useState(STEP);
  const [plans, setPlans] = useState<any[]>([]);
  const [planId, setPlanId] = useState(searchParams?.get('lesson_plan_id') ?? '');
  const [classId, setClassId] = useState(searchParams?.get('class_id') ?? '');
  const [sharing, setSharing] = useState<any | null>(null);
  const [deleting, setDeleting] = useState('');

  useEffect(() => {
    if (!profile?.id || !canMark) return;
    let gone = false;
    fetchJsonWithTimeout('/api/lesson-plans', { data: [] }, 'class plans')
      .then((json) => { if (!gone) setPlans(json.data ?? []); })
      .catch((cause) => console.error('[assignments] class plans', cause));
    return () => { gone = true; };
  }, [profile?.id, canMark]);

  useEffect(() => {
    if (authLoading || !profile?.id) return;
    let gone = false;
    void (async () => {
      setError('');
      try {
        const response = await fetchWithTimeoutOrThrow(`/api/assignments?view=summary${planId ? `&lesson_plan_id=${encodeURIComponent(planId)}` : ''}`, { cache: 'no-store' }, 'This is taking longer than usual. Please try again.', 25_000);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error || 'The work could not be loaded.');
        if (!gone) setItems(json.data ?? []);
      } catch (cause) {
        if (!gone) setError(cause instanceof Error && cause.message ? cause.message : 'The work could not be loaded.');
      }
    })();
    return () => { gone = true; };
  }, [profile?.id, authLoading, planId, refreshKey]);

  if (!authLoading && !profile) return <div className="p-8 text-center"><Link href="/login" className="font-semibold text-primary underline">Sign in to see your work</Link></div>;
  if (!items && !error) return (
    <div aria-busy="true" className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <div className="h-9 w-48 animate-pulse rounded-lg bg-muted" />
      {[1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />)}
    </div>
  );

  const all = items ?? [];
  const matching = all
    .filter((a) => (a.title ?? '').toLowerCase().includes(search.trim().toLowerCase()))
    .filter((a) => kind === 'all' || a.assignment_type === kind)
    .filter((a) => !classId || a.class_id === classId)
    .filter((a) => !planId || a.lesson_plan_id === planId)
    .sort((a, b) => dueTime(a.due_date) - dueTime(b.due_date));
  const groups = isStaff ? staffGroups(matching, canMark) : learnerGroups(matching);
  // The first group with something in it opens, so the page is never empty while work exists.
  const group = groups.find((g) => g.key === chosen) ?? groups.find((g) => g.list.length > 0) ?? groups[0];
  const kinds = [...new Set(all.map((a) => a.assignment_type).filter(Boolean))] as string[];
  const classes = [...new Map(all.filter((a) => a.class_id && a.classes?.name).map((a) => [a.class_id, a.classes.name as string])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const remove = async (a: any) => {
    if (!confirm(`Delete "${a.title}"? It cannot be brought back.`)) return;
    setDeleting(a.id);
    try {
      const response = await fetch(`/api/assignments/${a.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'It could not be deleted.');
      setItems((prev) => (prev ?? []).filter((x) => x.id !== a.id));
      toast.success(`"${a.title}" is deleted.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'It could not be deleted.');
    } finally {
      setDeleting('');
    }
  };

  const main = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-90';
  const plain = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted';
  const item = 'flex min-h-11 w-full items-center px-4 text-left text-sm font-medium';

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <ShareToParentModal open={!!sharing} onClose={() => setSharing(null)} title={sharing?.title}
        defaultMessage={sharing ? assignmentMessage(sharing, window.location.origin) : ''} />
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{isStaff ? 'Work for learners' : 'My work'}</h1>
          {canMark && <Link href={`/dashboard/assignments/new${classId ? `?class_id=${classId}` : ''}`} className={main}>Make new work</Link>}
        </header>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">
            {error} <button type="button" onClick={() => setRefreshKey((k) => k + 1)} className="min-h-6 font-bold underline underline-offset-2">Try again</button>
          </p>
        )}

        {items && (
          <>
            <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <button key={g.key} type="button" aria-pressed={g.key === group.key} onClick={() => { setChosen(g.key); setShown(STEP); }}
                  className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${g.key === group.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}>
                  {g.label} {g.list.length}
                </button>
              ))}
            </div>

            {(all.length > 6 || planId || classId) && (
              <div className="grid gap-2 sm:grid-cols-2">
                <input type="search" aria-label="Search by name" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} className={boxLook()} />
                {kinds.length > 1 && (
                  <select aria-label="Kind of work" value={kind} onChange={(e) => setKind(e.target.value)} className={boxLook()}>
                    <option value="all">Every kind</option>
                    {kinds.map((k) => <option key={k} value={k}>{assignmentKindLabel(k)}</option>)}
                  </select>
                )}
                {isStaff && (classes.length > 1 || classId) && (
                  <select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className={boxLook()}>
                    <option value="">Every class</option>
                    {classId && !classes.some(([id]) => id === classId) && <option value={classId}>This class</option>}
                    {classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                )}
                {isStaff && (planId || (classId && plans.some((p) => p.class_id === classId))) && (
                  <select aria-label="Class plan" value={planId} onChange={(e) => setPlanId(e.target.value)} className={boxLook()}>
                    <option value="">Every class plan</option>
                    {planId && !plans.some((p) => p.id === planId) && <option value={planId}>This class plan</option>}
                    {plans.filter((p) => !classId || p.class_id === classId || p.id === planId).map((p) => <option key={p.id} value={p.id}>{[p.classes?.name, p.courses?.title, p.term].filter(Boolean).join(', ')}</option>)}
                  </select>
                )}
              </div>
            )}

            {group.list.length === 0 && (
              <div className="rounded-2xl border border-border bg-card p-8 text-center">
                <p className="text-base font-bold">{group.none}</p>
                {all.length > matching.length && <button type="button" onClick={() => { setSearch(''); setKind('all'); setClassId(''); setPlanId(''); }} className="mt-2 min-h-11 text-sm font-semibold text-primary underline underline-offset-2">Show all work</button>}
              </div>
            )}

            <ul className="space-y-3">
              {group.list.slice(0, shown).map((a) => {
                const past = isPast(a.due_date);
                const open = `/dashboard/assignments/${a.id}`;
                const about = [assignmentKindLabel(a.assignment_type), isStaff ? a.classes?.name : null, a.courses?.title].filter(Boolean).join(', ');
                if (!isStaff) {
                  const mine = own(a);
                  const state = learnerSubmissionState(mine?.status);
                  const toDo = state === 'action' || state === 'unknown';
                  const late = toDo && past;
                  return (
                    <li key={a.id} className={`rounded-2xl border border-l-4 border-border bg-card p-4 shadow-sm sm:p-5 ${late ? 'border-l-rose-500' : toDo ? 'border-l-primary' : state === 'review' ? 'border-l-amber-500' : 'border-l-emerald-500'}`}>
                      <h2 className="break-words text-base font-bold">{a.title}</h2>
                      <p className="text-sm text-muted-foreground">{about}</p>
                      <p className={`mt-1 text-sm font-semibold ${late ? 'text-rose-700 dark:text-rose-400' : 'text-foreground'}`}>
                        {state === 'complete' ? (mine?.grade != null ? `${mine.grade} out of ${a.max_points ?? 100}` : 'Marked')
                          : state === 'review' ? learnerSubmissionLabel(mine?.status)
                            : mine?.status === 'returned_for_revision' ? 'Your teacher sent it back. Correct it and hand it in again.'
                              : late ? `It was for ${day(a.due_date)}. You can still hand it in.` : a.due_date ? `Hand in by ${day(a.due_date)}` : 'Hand it in when you finish'}
                      </p>
                      {mine?.feedback && <p className="mt-2 whitespace-pre-line rounded-xl bg-muted/40 p-3 text-sm text-foreground"><strong>Your teacher says: </strong>{mine.feedback}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link href={open} className={toDo ? main : plain}>{state === 'complete' ? 'See your work' : state === 'review' ? 'See what you sent' : mine?.status === 'draft' ? 'Go on' : mine?.status === 'returned_for_revision' ? 'Correct it' : 'Start'}</Link>
                        {toDo && a.assignment_type === 'coding' && <Link href={`/dashboard/playground?assignmentId=${a.id}`} className={plain}>Open in Playground</Link>}
                      </div>
                    </li>
                  );
                }
                const sent = (a.assignment_submissions ?? []).filter((s: any) => ['review', 'complete'].includes(learnerSubmissionState(s.status))).length;
                const waiting = waitingIn(a);
                const practice = a.metadata?.result_eligible === false;
                const noClass = !practice && !a.class_id;
                return (
                  <li key={a.id} className={`rounded-2xl border border-l-4 border-border bg-card p-4 shadow-sm sm:p-5 ${waiting ? 'border-l-amber-500' : a.is_active === false ? 'border-l-slate-400' : past ? 'border-l-slate-400' : 'border-l-emerald-500'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="break-words text-base font-bold">{a.title}</h2>
                        <p className="text-sm text-muted-foreground">{about}</p>
                      </div>
                      {canMark && (
                        <MoreMenu label="More" className="min-h-11 shrink-0 rounded-xl border border-border px-3 text-sm font-semibold">
                          <Link href={`${open}/edit`} className={item}>Change it</Link>
                          <button type="button" onClick={() => setSharing(a)} className={item}>Share with parents</button>
                          {a.class_id && <Link href={`/dashboard/classes/${a.class_id}?operation=assessment`} className={item}>Open the class</Link>}
                          {a.class_id && <Link href={`/dashboard/reports/builder?class_id=${a.class_id}${a.course_id ? `&course_id=${a.course_id}` : ''}`} className={item}>Write results</Link>}
                          <button type="button" onClick={() => void remove(a)} disabled={deleting === a.id} className={`${item} text-rose-600 dark:text-rose-400`}>Delete</button>
                        </MoreMenu>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-foreground">
                      {[a.due_date && (a.is_active === false ? `For ${day(a.due_date)}` : past ? `Was for ${day(a.due_date)}` : `Hand in by ${day(a.due_date)}`), `${a.max_points ?? 100} marks`, practice && 'practice only', a.is_active !== false && (sent ? `${sent} handed in` : 'nobody has handed in')].filter(Boolean).join(', ')}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {canMark && waiting > 0
                        ? <Link href={`/dashboard/grades?assignment_id=${a.id}`} className={main}>Mark {waiting}</Link>
                        : null}
                      <Link href={open} className={plain}>Open</Link>
                      {canMark && noClass && <Link href={`${open}/edit`} className="inline-flex min-h-11 items-center text-sm font-semibold text-amber-700 underline underline-offset-2 dark:text-amber-400">Choose its class</Link>}
                    </div>
                  </li>
                );
              })}
            </ul>
            {group.list.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + STEP)} className={`${plain} w-full`}>Show {Math.min(STEP, group.list.length - shown)} more. {group.list.length - shown} left</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function AssignmentsPage() {
  return <Suspense fallback={null}><AssignmentsPageInner /></Suspense>;
}
