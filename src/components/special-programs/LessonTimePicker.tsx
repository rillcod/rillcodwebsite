'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { useSummerSchoolRegistration } from '@/hooks/useSummerSchoolRegistration';
import { inZone, lessonDates, pickable, type LessonTime } from '@/lib/special-programs/private-lessons';
import { sayTime, WEEK } from '@/lib/timetable/class-times';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';
import { brandContact } from '@/config/brand';

export const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const same = (a: LessonTime, b: LessonTime) => a.day === b.day && a.start === b.start;
const inZoneOrder = (a: { here: LessonTime }, b: { here: LessonTime }) => WEEK.indexOf(a.here.day as never) - WEEK.indexOf(b.here.day as never) || a.here.start.localeCompare(b.here.start);

/** Only free times are shown, in the family's own clock. Times one teacher cannot do together are not offered. */
export function LessonTimePicker({ registration: r, attempted, onWait }: { registration: ReturnType<typeof useSummerSchoolRegistration>; attempted: boolean; /** Leaves their name instead. Not for a family carrying on, who has a teacher to write to. */ onWait?: () => void }) {
  const { lessons, times, setTimes, setAgain, timesGone, slug } = r;
  const [lists, setLists] = useState<LessonTime[][] | null>(null);
  const [failed, setFailed] = useState(false);
  const [zone, setZone] = useState('Africa/Lagos');
  const { need, freeLesson } = r;
  const minutes = freeLesson ? lessons!.trial_minutes! : lessons!.minutes;

  const load = useCallback(async () => {
    setFailed(false);
    const before = new URLSearchParams(window.location.search).get('again');
    try {
      const res = await fetch(`/api/online-classes/times?slug=${encodeURIComponent(slug)}${before ? `&again=${encodeURIComponent(before)}` : ''}`, { cache: 'no-store' });
      const data = res.ok ? await res.json() : null;
      if (!Array.isArray(data?.teachers)) { setFailed(true); return; }
      setLists(data.teachers);
      if (data.again && !timesGone) {
        setAgain(data.again);
        setTimes((now: LessonTime[]) => (now.length ? now : (data.teachers as LessonTime[][]).some((l) => data.again.times.every((t: LessonTime) => l.some((x) => same(x, t)))) ? data.again.times : []));
      }
    } catch { setFailed(true); }
  }, [slug, timesGone, setAgain, setTimes]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos'); }, []);

  const days = useMemo(() => {
    if (!lists) return [];
    // With one time to pick, another tap simply changes it.
    const open = [...pickable(lists, need === 1 ? [] : times, need), ...times];
    const all = [...new Map(pickable(lists, [], need).map((t) => [`${t.day}${t.start}`, t])).values()].map((t) => ({ t, here: inZone(t, zone), on: times.some((x) => same(x, t)), free: open.some((x) => same(x, t)) })).sort(inZoneOrder);
    return WEEK.map((day) => ({ day, items: all.filter((x) => x.here.day === day) })).filter((d) => d.items.length);
  }, [lists, times, zone, need]);
  const abroad = zone !== 'Africa/Lagos' && days.some((d) => d.items.some((x) => !same(x.here, x.t)));

  const tap = (t: LessonTime) => setTimes((now: LessonTime[]) => {
    if (now.some((x) => same(x, t))) return now.filter((x) => !same(x, t));
    // Another time on a day already picked takes its place.
    return [...now.filter((x) => x.day !== t.day), t].slice(-need);
  });

  if (failed) return <p role="alert" className="text-base text-foreground">The free times did not load. <button type="button" onClick={() => void load()} className="min-h-11 font-bold text-primary underline underline-offset-4">Try again</button></p>;
  if (!lists) return <p className="py-6 text-base text-muted-foreground">Finding the free times…</p>;
  if (!days.length) {
    if (onWait) return (
      <div className="space-y-3">
        <p className="text-base text-foreground">No lesson time is open just now. Leave your details and we will write to you when one opens. You pay nothing now.</p>
        <button type="button" onClick={onWait} className="min-h-12 w-full rounded-xl border border-primary px-5 text-base font-bold text-primary hover:bg-primary/5">Join the waiting list</button>
      </div>
    );
    return (
      <p className="text-base text-foreground">
        No lesson time is open just now. <a className="font-bold text-primary underline underline-offset-4" target="_blank" rel="noopener noreferrer" href={manualWhatsAppUrl(brandContact.phone, 'Hello Rillcod. Please tell me when a private lesson time opens.')}>Ask us to tell you when one opens</a>
      </p>
    );
  }
  const left = need - times.length;
  return (
    <div className="space-y-4">
      <p role="status" className={`text-sm font-semibold ${attempted && left > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>
        {left > 0 ? need === 1 ? 'Tap the time that suits you' : `Tap ${left} ${left === 1 ? 'time' : 'times'}${times.length ? ' more' : ''}, on different days`
          : freeLesson ? `Good. The lesson is on ${sayDay(lessonDates(times, 0).from)}` : need === 1 ? 'Good. The same time every week' : 'Good. The same times every week'}
        <span className="block font-normal text-muted-foreground">{abroad ? 'Shown in your own time.' : 'Nigerian time.'} {freeLesson ? 'The free lesson' : 'Each lesson'} is {minutes === 90 ? 'an hour and a half' : minutes === 60 ? 'one hour' : `${minutes} minutes`}.</span>
      </p>
      <div className="divide-y divide-border border-y border-border">
        {days.map((d) => (
          <div key={d.day} className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-start gap-3 py-3">
            <p className="pt-3 text-sm font-bold text-foreground"><abbr title={d.day} className="no-underline">{d.day.slice(0, 3)}</abbr></p>
            <div className="flex flex-wrap gap-2">
              {d.items.map((x) => {
                // A time on a day already picked may always be swapped.
                const swap = !x.free && times.some((p) => p.day === x.t.day) && pickable(lists, times.filter((p) => p.day !== x.t.day), need).some((p) => same(p, x.t));
                const off = !x.free && !swap;
                return (
                  <button key={x.t.day + x.t.start} type="button" aria-pressed={x.on} aria-label={`${d.day} ${sayTime(x.here.start)}`} disabled={off} onClick={() => tap(x.t)}
                    className={`min-h-11 rounded-xl border px-3.5 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${x.on ? 'border-primary bg-primary text-primary-foreground' : off ? 'border-border text-muted-foreground line-through opacity-50' : 'border-border bg-background text-foreground hover:border-primary/60'}`}>
                    {sayTime(x.here.start).replace(':00', '')}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {onWait && <button type="button" onClick={onWait} className="min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4">None of these suit you? Join the waiting list</button>}
    </div>
  );
}
