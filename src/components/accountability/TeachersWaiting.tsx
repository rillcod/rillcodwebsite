'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import type { ClassFigures, TeacherFigures } from '@/lib/accountability/types';
import type { Week } from '@/lib/accountability/week';
import { buildWhatsAppShareHref, normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import { ChevronDownIcon } from '@/lib/icons';
import { lastSeen, paceOf, remindTeacher, waitingFor } from './TeacherAccountabilityPanel';
import { BTN, CARD, Section, TONE, learners } from './look';

const FEW = 6;
type Waits = Pick<TeacherFigures, 'check' | 'waiting' | 'none'>;
/** Learners, not papers: nobody is both to check and waiting for a result, so the three can be added. */
export const waits = (t: Waits) => t.check + t.waiting + t.none;
const pace = (t: TeacherFigures) => paceOf({ to_check: t.check, missing: t.none, drafts: t.waiting, days_since_active: t.days, true_students: t.here });

/** Gone quiet first, then whoever has the most waiting. */
export function whoToAsk(teachers: readonly TeacherFigures[]): TeacherFigures[] {
  return teachers.filter((t) => waits(t) > 0).sort((a, b) => Number(pace(b) === 'quiet') - Number(pace(a) === 'quiet') || waits(b) - waits(a) || a.name.localeCompare(b.name));
}

/** The one thing to ask for first: what is already written, then who is here, then what must still be written. */
export function askFirst(t: Waits): string {
  if (t.waiting) return `Publish the ${t.waiting} result${t.waiting === 1 ? '' : 's'} already written.`;
  if (t.check) return `Say which of the ${learners(t.check)} from last session ${t.check === 1 ? 'is' : 'are'} still here.`;
  return `Write the result${t.none === 1 ? '' : 's'} for ${learners(t.none)}.`;
}

const PARTS = [
  { key: 'check', says: 'to check', fill: 'bg-sky-600' },
  { key: 'waiting', says: 'to publish', fill: 'bg-amber-500' },
  { key: 'none', says: 'with no result', fill: 'bg-rose-500' },
] as const;
const inWords = (t: Waits) => PARTS.filter((p) => t[p.key] > 0).map((p) => `${t[p.key]} ${p.says}`).join(', ');
const reminded = (days: number) => (days === 0 ? 'Reminded today' : days === 1 ? 'Reminded yesterday' : `Reminded ${days} days ago`);

function Teacher({ t, classes, did, most }: { t: TeacherFigures; classes: ClassFigures[]; did: string; most: number }) {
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
        <p className="shrink-0 text-right text-2xl font-bold tabular-nums leading-tight text-foreground">{waits(t)}<span className="block text-xs font-semibold text-muted-foreground">waiting</span></p>
      </div>
      <div>
        <div aria-hidden className="h-2.5 overflow-hidden rounded bg-muted">
          <div className="flex h-full gap-0.5" style={{ width: `${Math.max((waits(t) / most) * 100, 3)}%` }}>
            {PARTS.filter((p) => t[p.key] > 0).map((p) => <span key={p.key} className={`${p.fill} min-w-1`} style={{ flexGrow: t[p.key], flexBasis: 0 }} />)}
          </div>
        </div>
        <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-foreground">
          {PARTS.filter((p) => t[p.key] > 0).map((p) => <li key={p.key} className="inline-flex items-center gap-1.5"><span aria-hidden className={`h-2 w-2 rounded-sm ${p.fill}`} />{t[p.key]} {p.says}</li>)}
        </ul>
      </div>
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
                <Link href={`/dashboard/classes/${c.id}${c.check ? '?operation=roster' : ''}`} className="block px-3 py-2.5 hover:bg-muted/50">
                  <span className="block break-words text-sm font-semibold text-primary">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{c.school ?? 'No school'}</span>
                  <span className="block text-xs text-foreground">{inWords(c)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-auto space-y-2">
        <div className="flex flex-wrap gap-2">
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

export default function TeachersWaiting({ teachers, classes, week, openTeachers }: { teachers: TeacherFigures[]; classes: ClassFigures[]; week: Week | null; openTeachers: () => void }) {
  const list = whoToAsk(teachers);
  const quiet = list.filter((t) => pace(t) === 'quiet').length;
  const most = Math.max(1, ...list.map(waits));
  const did = (name: string) => (week?.facts ?? []).flatMap((f) => f.who.filter((w) => w.name === name).map((w) => `${w.n} ${w.n === 1 ? f.label.toLowerCase().replace(/^(result|register)s/, '$1') : f.label.toLowerCase()}`)).join(', ');
  const about = !list.length ? 'Every teacher is up to date.' : `${list.length} of ${teachers.length} teachers.${quiet ? ` ${quiet} ${quiet === 1 ? 'has' : 'have'} not signed in for a week or more and come first.` : ''}`;
  return (
    <Section title="Teachers with work waiting" about={about}>
      <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, FEW).map((t) => (
          <Teacher key={t.id} t={t} most={most} did={did(t.name)} classes={classes.filter((c) => c.open && c.teacher_id === t.id && waits(c) > 0).sort((a, b) => waits(b) - waits(a))} />
        ))}
      </ul>
      <button type="button" onClick={openTeachers} className={BTN}>{list.length > FEW ? `See all ${list.length} teachers` : 'See every teacher'}</button>
    </Section>
  );
}
