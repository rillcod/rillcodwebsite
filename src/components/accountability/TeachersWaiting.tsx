'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import type { ClassFigures, TeacherFigures } from '@/lib/accountability/types';
import type { Week } from '@/lib/accountability/week';
import { buildWhatsAppShareHref, normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import { ChevronDownIcon } from '@/lib/icons';
import { lastSeen, paceOf, remindTeacher, waitingFor } from './TeacherAccountabilityPanel';
import type { TraceLink } from './OverviewTab';
import { BTN, CARD, ResultBar, Section, TONE, learners, toneOf } from './look';

const FEW = 6;
type Waits = Pick<TeacherFigures, 'check' | 'waiting' | 'none'>;
const waits = (t: Waits) => t.check + t.waiting + t.none;
const results = (t: Waits) => t.waiting + t.none;
const pace = (t: TeacherFigures) => paceOf({ to_check: t.check, missing: t.none, drafts: t.waiting, days_since_active: t.days, true_students: t.here });

/** Gone quiet first, then whoever has the most results to do. */
export function whoToAsk(teachers: readonly TeacherFigures[]): TeacherFigures[] {
  return teachers.filter((t) => waits(t) > 0).sort((a, b) => Number(pace(b) === 'quiet') - Number(pace(a) === 'quiet') || results(b) - results(a) || b.check - a.check || a.name.localeCompare(b.name));
}

/** The one thing to ask for first: what is already written, then who is here, then what must still be written. */
export function askFirst(t: Waits): string {
  if (t.waiting) return `Publish the ${t.waiting} result${t.waiting === 1 ? '' : 's'} already written.`;
  if (t.check) return `Say which of the ${learners(t.check)} from last session ${t.check === 1 ? 'is' : 'are'} still here.`;
  return `Write the result${t.none === 1 ? '' : 's'} for ${learners(t.none)}.`;
}

/** Children from last session are never added to results: they are only counted once somebody says they are here. */
const lastSession = (n: number) => `${n} ${n === 1 ? 'child' : 'children'} from last session: still here, or left?`;
const reminded = (days: number) => (days === 0 ? 'Reminded today' : days === 1 ? 'Reminded yesterday' : `Reminded ${days} days ago`);

function Teacher({ t, classes, did, traceLink }: { traceLink: TraceLink; t: TeacherFigures; classes: ClassFigures[]; did: string }) {
  const [sending, setSending] = useState(false);
  const [sentNow, setSentNow] = useState(false);
  const todo = waitingFor({ to_check: t.check, missing: t.none, drafts: t.waiting });
  const told = sentNow ? 0 : t.reminded;
  const remind = async () => {
    setSending(true);
    const sent = await remindTeacher(t.id, todo);
    setSending(false);
    if (!sent) return void toast.error('The reminder could not be sent. Please try again.');
    setSentNow(true);
    toast.success(`${t.name} will see it in the app.`);
  };
  return (
    <li className={`${CARD} flex flex-col gap-3 p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-bold text-foreground">{t.name}</h3>
          <p className={`text-xs font-semibold ${pace(t) === 'quiet' ? TONE.bad : 'text-muted-foreground'}`}>{lastSeen(t.days)}</p>
        </div>
        {t.here > 0 && <p className={`shrink-0 text-right text-2xl font-bold tabular-nums leading-tight ${TONE[toneOf((t.published / t.here) * 100)]}`}>{t.published} of {t.here}<span className="block text-xs font-semibold text-muted-foreground">results published</span></p>}
      </div>
      <ResultBar f={t} />
      {t.check > 0 && <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{lastSession(t.check)} Not in the numbers above. <Link href={traceLink({ teacher: t.id, show: 'check' })} className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline">See them</Link></p>}
      <p className="text-sm text-foreground"><b>Ask first:</b> {askFirst(t)}</p>
      <p className="text-xs text-muted-foreground">Last 7 days: {did || 'no register, result or publishing'}.</p>
      {classes.length > 0 && (
        <details className="group rounded-xl border border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
            In {classes.length} class{classes.length === 1 ? '' : 'es'}<ChevronDownIcon aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="divide-y divide-border border-t border-border">
            {classes.map((c) => (
              <li key={c.id}>
                <Link href={traceLink({ school: c.school_id ?? '', teacher: t.id })} className="block px-3 py-2.5 hover:bg-muted/50">
                  <span className="block break-words text-sm font-semibold text-primary">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{c.school ?? 'No school'}</span>
                  <span className="mt-1.5 block"><ResultBar f={c} /></span>
                  {c.check > 0 && <span className="mt-1 block text-xs text-foreground">{lastSession(c.check)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-auto space-y-2">
        <div className="flex flex-wrap gap-2">
          <Link href={traceLink({ teacher: t.id, show: t.waiting ? 'waiting' : t.none ? 'none' : 'check' })} className={`${BTN} w-full`}>See the names</Link>
          <button type="button" disabled={sending || told === 0} onClick={() => void remind()} className={`${BTN} flex-1`}>{sending ? 'Sending…' : told === 0 ? 'Reminded today' : 'Remind in the app'}</button>
          {normalizeWhatsAppPhone(t.phone) && <a target="_blank" rel="noopener noreferrer" href={buildWhatsAppShareHref(t.phone, `Hello ${t.name}, please look at these on Rillcod: ${todo.join('; ')}. Thank you.`)} className={`${BTN} flex-1`}>WhatsApp</a>}
        </div>
        {(told !== null && told > 0 || !normalizeWhatsAppPhone(t.phone)) && (
          <p className="text-xs text-muted-foreground">{[told !== null && told > 0 ? `${reminded(told)}.` : '', normalizeWhatsAppPhone(t.phone) ? '' : 'No phone number on their account.'].filter(Boolean).join(' ')}</p>
        )}
      </div>
    </li>
  );
}

export default function TeachersWaiting({ traceLink, teachers, classes, week, openTeachers }: { traceLink: TraceLink; teachers: TeacherFigures[]; classes: ClassFigures[]; week: Week | null; openTeachers: () => void }) {
  const list = whoToAsk(teachers);
  const quiet = list.filter((t) => pace(t) === 'quiet').length;
  const did = (name: string) => (week?.facts ?? []).flatMap((f) => f.who.filter((w) => w.name === name).map((w) => `${w.n} ${w.n === 1 ? f.label.toLowerCase().replace(/^(result|register)s/, '$1') : f.label.toLowerCase()}`)).join(', ');
  const about = !list.length ? 'Every teacher is up to date.' : `${list.length} of ${teachers.length} teachers.${quiet ? ` ${quiet} ${quiet === 1 ? 'has' : 'have'} not signed in for a week or more and come first.` : ''}`;
  return (
    <Section title="Teachers and their results this term" about={about}>
      <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, FEW).map((t) => (
          <Teacher key={t.id} traceLink={traceLink} t={t} did={did(t.name)} classes={classes.filter((c) => c.open && c.teacher_id === t.id && waits(c) > 0).sort((a, b) => waits(b) - waits(a))} />
        ))}
      </ul>
      <button type="button" onClick={openTeachers} className={BTN}>{list.length > FEW ? `See all ${list.length} teachers` : 'See every teacher'}</button>
    </Section>
  );
}
