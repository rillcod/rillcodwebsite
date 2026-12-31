'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Sheet } from '@/components/people/Sheet';
import { Field, boxLook } from '@/components/forms/FormKit';

type Deck = { id: string; title: string; class_id: string | null; lesson_plan_id: string | null; curriculum_week_number: number | null; is_public: boolean | null; flashcard_cards?: { count: number }[]; classes?: { name: string } | null };
type Plan = { id: string; class_id: string | null; status?: string | null; term?: string | null; classes?: { name?: string } | null; courses?: { title?: string } | null };

const STEP = 30;
const MAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60';

/** Every set of practice cards the person may see. One tap opens a set; everything else happens on its page. */
export function StaffDecks() {
  const { profile } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const canEdit = profile?.role === 'admin' || profile?.role === 'teacher';
  const asked = params.get('deckId');
  const topic = params.get('topic') ?? '';
  const planAsked = params.get('lesson_plan_id') ?? '';
  const courseId = params.get('course_id');
  const lessonId = params.get('lesson_id');
  const backTo = params.get('return_class_id');

  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [problem, setProblem] = useState('');
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [shown, setShown] = useState(STEP);
  const [making, setMaking] = useState(false);
  const [title, setTitle] = useState(topic);
  const [planId, setPlanId] = useState(planAsked);
  const [saving, setSaving] = useState(false);
  const [wrong, setWrong] = useState('');

  // A link that names a set goes straight to it, and keeps what else it said.
  useEffect(() => {
    if (!asked) return;
    const rest = new URLSearchParams(params);
    rest.delete('deckId');
    router.replace(`/dashboard/flashcards/${asked}${rest.size ? `?${rest}` : ''}`);
  }, [asked, params, router]);

  const load = useCallback(async () => {
    setProblem('');
    const query = new URLSearchParams();
    if (courseId) query.set('course_id', courseId);
    if (lessonId) query.set('lesson_id', lessonId);
    try {
      const res = await fetch(`/api/flashcards/decks${query.size ? `?${query}` : ''}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      setDecks(json.data ?? []);
    } catch { setProblem('The cards did not open. Check your internet, then try again.'); }
  }, [courseId, lessonId]);
  useEffect(() => { if (!asked) void load(); }, [asked, load]);
  useEffect(() => {
    if (!canEdit || asked) return;
    fetch('/api/lesson-plans').then((r) => r.json()).then((j) => setPlans((j.data ?? []).filter((p: Plan) => p.class_id && p.status !== 'archived'))).catch(() => setPlans([]));
  }, [canEdit, asked]);

  if (asked || (!decks && !problem)) return <div aria-busy="true" className="mx-auto max-w-4xl space-y-4 p-6">{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />)}</div>;

  const all = decks ?? [];
  const classes = [...new Map(all.filter((d) => d.class_id && d.classes?.name).map((d) => [d.class_id!, d.classes!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const list = all.filter((d) => (!classId || d.class_id === classId) && d.title.toLowerCase().includes(search.trim().toLowerCase()));
  const plan = plans.find((p) => p.id === planId);

  const make = async () => {
    if (!title.trim() || (!plan && profile?.role === 'admin')) { setWrong(title.trim() ? 'Choose the class.' : 'Give it a name.'); return; }
    setSaving(true); setWrong('');
    try {
      const res = await fetch('/api/flashcards/decks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: title.trim(), lesson_id: lessonId, ...(plan ? { class_id: plan.class_id, lesson_plan_id: plan.id, curriculum_week_number: planId === planAsked ? params.get('week') : null } : { course_id: courseId }) }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      router.push(`/dashboard/flashcards/${json.data.id}${topic ? `?topic=${encodeURIComponent(topic)}` : ''}`);
    } catch (cause) { setWrong(cause instanceof Error && cause.message ? cause.message : 'It was not made. Please try again.'); setSaving(false); }
  };

  return (
    <div className="mobile-page-root min-h-screen bg-background text-foreground">
      {making && (
        <Sheet title="New set of cards" onClose={() => setMaking(false)} foot={<button type="button" onClick={() => void make()} disabled={saving} className={`${MAIN} w-full`}>{saving ? 'Making it…' : 'Make it'}</button>}>
          <div className="space-y-4">
            <Field label="Name of the set"><input value={title} onChange={(e) => setTitle(e.target.value)} className={boxLook()} /></Field>
            <Field label="For which class?">
              <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={boxLook()}>
                <option value="">{profile?.role === 'admin' ? 'Choose' : 'My whole school'}</option>
                {plans.map((p) => <option key={p.id} value={p.id}>{[p.classes?.name, p.courses?.title, p.term].filter(Boolean).join(', ')}</option>)}
              </select>
            </Field>
            {wrong && <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">{wrong}</p>}
          </div>
        </Sheet>
      )}
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        <header>
          <Link href={backTo ? `/dashboard/classes/${backTo}?operation=teaching${courseId ? `&course_id=${courseId}` : ''}` : '/dashboard/classes'} className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground underline underline-offset-2">{backTo ? 'Back to class' : 'Back to classes'}</Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Practice cards</h1>
            {canEdit && <button type="button" onClick={() => setMaking(true)} className={MAIN}>New set</button>}
          </div>
        </header>
        {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">{problem} <button type="button" onClick={() => void load()} className="min-h-6 font-bold underline underline-offset-2">Try again</button></p>}
        {all.length > 6 && (
          <div className="grid gap-2 sm:grid-cols-2">
            <input type="search" aria-label="Search by name" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setShown(STEP); }} className={boxLook()} />
            {classes.length > 1 && <select aria-label="Class" value={classId} onChange={(e) => { setClassId(e.target.value); setShown(STEP); }} className={boxLook()}><option value="">Every class</option>{classes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
          </div>
        )}
        {decks && !list.length && (
          <div className="rounded-2xl border border-border bg-card p-8 text-center">
            <p className="text-base font-bold">{all.length ? 'No set matches' : 'No practice cards yet'}</p>
            <p className="mt-1 text-sm text-muted-foreground">{all.length ? 'Try another word or class.' : 'Cards are made with each week of the class plan. You can also make your own set.'}</p>
          </div>
        )}
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm empty:hidden">
          {list.slice(0, shown).map((d) => {
            const cards = d.flashcard_cards?.[0]?.count ?? 0;
            const held = d.is_public === false && !!d.lesson_plan_id;
            return (
              <li key={d.id}>
                <Link href={`/dashboard/flashcards/${d.id}${backTo ? `?return_class_id=${backTo}` : ''}`} className="block px-4 py-3 hover:bg-muted/50 sm:px-5">
                  <span className="block break-words text-base font-bold">{d.title}</span>
                  <span className="block text-sm text-muted-foreground">{[d.classes?.name, `${cards} ${cards === 1 ? 'card' : 'cards'}`].filter(Boolean).join(', ')}</span>
                  <span className={`block text-sm font-semibold ${held ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{held ? (d.curriculum_week_number ? 'Goes out with its week' : 'Learners cannot see it yet') : 'Learners can see it'}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {list.length > shown && <button type="button" onClick={() => setShown((n) => n + STEP)} className="min-h-11 w-full rounded-xl border border-border bg-background text-sm font-semibold hover:bg-muted">Show {Math.min(STEP, list.length - shown)} more. {list.length - shown} left</button>}
      </div>
    </div>
  );
}
