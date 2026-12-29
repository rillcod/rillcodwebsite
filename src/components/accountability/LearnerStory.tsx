'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { LearnerStory as Story, StoryResult } from '@/lib/accountability/learner-story';
import { OUTCOME_WORDS } from '@/lib/communication/plain-delivery';
import type { Group } from '@/lib/accountability/types';
import { buildWhatsAppShareHref } from '@/lib/finance/smart-communication';
import { BTN, TONE } from './look';

const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
const FEW = 5;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-0.5 py-2 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3"><dt className="text-sm font-semibold text-muted-foreground">{label}</dt><dd className="min-w-0 break-words text-sm text-foreground">{children}</dd></div>;
}
const marked = (r: StoryResult) => `${r.course}${r.score === null ? '' : `, ${r.score}`}`;

/** One child, from what the system saved: where they are, what is done, what is not, and what happened when. */
export default function LearnerStory({ p }: { p: { id: string; full_name: string | null; school_name: string | null; group: Group } }) {
  const [story, setStory] = useState<Story | null>(null);
  const [problem, setProblem] = useState('');
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/admin/accountability/learner?id=${encodeURIComponent(p.id)}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setStory(json.story);
    } catch (cause) { setProblem((cause instanceof Error && cause.message) || 'This learner could not be read. Please try again.'); }
  }, [p.id]);
  useEffect(() => { void load(); }, [load]);

  if (problem) return <p role="alert" className="p-3 text-sm text-foreground">{problem} <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary">Try again</button></p>;
  if (!story) return <p className="p-3 text-sm text-muted-foreground">Reading their records…</p>;
  const { published, drafts } = story.now, here = p.group === 'here';
  return (
    <div className="space-y-3 bg-muted/30 p-3 sm:p-4">
      <dl className="divide-y divide-border">
        <Fact label="This term">
          {here ? 'Marked as here.' : p.group === 'left' ? 'Has left.' : 'From last session. Nobody has said if they are still here or left.'}
          {story.lessons.of > 0 ? ` Came to ${story.lessons.came} of the ${story.lessons.of} lessons marked.` : ' No lesson has been marked for them.'}
          {story.lessons.last && ` Last seen in class on ${day(story.lessons.last)}.`}
        </Fact>
        <Fact label="Class">
          {story.class ? <Link href={`/dashboard/classes/${story.class.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline">{story.class.name}</Link> : 'Not in a class.'}
          {story.class && (story.teacher ? `, taught by ${story.teacher}` : ', with no teacher yet')}{story.grade ? `. ${story.grade}.` : '. No class level written.'}
        </Fact>
        <Fact label="Result">
          {published && <span className={`block font-semibold ${TONE.good}`}>Published{published.shown ? ` on ${day(published.shown)}` : ''}: {marked(published)}</span>}
          {drafts.map((r, i) => <span key={i} className={`block font-semibold ${TONE.warn}`}>Written{r.written ? ` on ${day(r.written)}` : ''}{r.teacher ? ` for ${r.teacher}` : ''}, not published: {marked(r)}</span>)}
          {!published && !drafts.length && <span className={here ? `font-semibold ${TONE.bad}` : ''}>None written this term.</span>}
        </Fact>
        <Fact label="Parent">
          {story.parents.length ? story.parents.map((one, i) => (
            <span key={i} className="block">{one.name ?? 'No name written'}{one.phone && <>, <a target="_blank" rel="noopener noreferrer" href={buildWhatsAppShareHref(one.phone, '')} className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline">+{one.phone}</a></>}{one.email && `, ${one.email}`}</span>
          )) : <span className={`font-semibold ${TONE.bad}`}>No phone number and no email.</span>}
        </Fact>
        <Fact label="We wrote to them">
          {story.messages.length ? <>{story.messages.slice(0, 3).map((m, i) => <span key={i} className="block">{day(m.at)}, {m.channel === 'whatsapp' ? 'WhatsApp' : m.channel === 'sms' ? 'SMS' : 'email'}: {m.about}. {OUTCOME_WORDS[m.outcome]}.</span>)}{story.messages.length > 3 && <span className="block text-muted-foreground">And {story.messages.length - 3} before that.</span>}</> : 'No message has gone to this parent.'}
        </Fact>
        <Fact label="Earlier terms">{story.earlier.length ? story.earlier.map((r, i) => <span key={i} className="block">{r.term}: {marked(r)}, {r.published ? 'published' : 'not published'}</span>) : 'No results from earlier terms.'}</Fact>
      </dl>
      {story.steps.length > 0 && (
        <section aria-label="What happened">
          <h4 className="text-sm font-bold text-foreground">What happened, newest first</h4>
          <ol className="mt-1.5 space-y-1.5 border-l-2 border-border pl-3">
            {(all ? story.steps : story.steps.slice(0, FEW)).map((step, i) => <li key={i} className="text-sm text-foreground"><span className="block text-xs text-muted-foreground">{day(step.at)}</span>{step.text}</li>)}
          </ol>
          {story.steps.length > FEW && <button type="button" onClick={() => setAll(!all)} className="min-h-11 text-sm font-semibold text-primary">{all ? 'Show fewer' : `Show all ${story.steps.length}`}</button>}
        </section>
      )}
      <Link href={`/dashboard/records?${new URLSearchParams({ type: 'Student', q: p.full_name ?? '', ...(p.school_name && { school: p.school_name }) })}`} className={BTN}>Open on People</Link>
    </div>
  );
}
