'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Plus, Trash2 } from 'lucide-react';
import { AbroadPreview } from '@/components/special-programs/SmallGroupFields';
import type { SmallGroup } from '@/lib/special-programs/small-group';
import { bestFirst, lessonsIn, matchWeek, perWeek, sayPlan, timesAWeek, toMinutes, type PrivateLessons, type PrivatePlan, type TeacherWeek } from '@/lib/special-programs/private-lessons';
import { sayTime, WEEK } from '@/lib/timetable/class-times';

const START: PrivateLessons = { minutes: 90, per_week: 2, plans: [{ months: 1, fee: 75_000 }], teachers: [] };
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Every start that fits between two hours, one lesson after another. */
function startsBetween(from: string, to: string, minutes: number): string[] {
  const out: string[] = [];
  for (let at = toMinutes(from); at + minutes <= toMinutes(to); at += minutes) out.push(clock(at));
  return out;
}

/** Office settings for private lessons: the plans, and when each teacher is free. */
export function PrivateLessonFields({ group, value, weeks, onChange, labelCls, fieldCls }: {
  group: SmallGroup;
  value: PrivateLessons | undefined;
  /** Every teacher with what is known of their week. Missing until the page is saved. */
  weeks: TeacherWeek[] | undefined;
  onChange: (value: PrivateLessons | undefined) => void;
  labelCls: string;
  fieldCls: string;
}) {
  const lessons = value ?? START;
  const put = (part: Partial<PrivateLessons>) => onChange({ ...lessons, ...part });
  const putPlan = (i: number, part: Partial<PrivatePlan>) => put({ plans: lessons.plans.map((p, n) => (n === i ? { ...p, ...part } : p)) });
  // The teachers already teaching here first, then the others, the freest at the top. One who has left stays until taken off.
  const chosen = lessons.teachers.map((t) => ({ id: t.id, name: t.name, week: weeks?.find((w) => w.id === t.id) }));
  const hours = [...new Map(lessons.teachers.flatMap((t) => t.times).map((t) => [`${t.day}${t.start}`, t])).values()];
  const others = bestFirst((weeks ?? []).filter((w) => !chosen.some((c) => c.id === w.id)), hours, lessons.minutes).map((w) => ({ id: w.id, name: w.name, week: w as TeacherWeek | undefined }));
  const people = [...chosen, ...others];
  const num = (v: string) => (Number(v) > 0 ? Number(v) : undefined);

  return (
    <div className="rounded-xl border border-border px-4">
      <label className="flex min-h-12 items-center gap-2 text-sm font-semibold text-foreground">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked ? START : undefined)} className="h-5 w-5 accent-primary" />
        Private lessons: one learner, one teacher
      </label>
      {value && (
        <div className="space-y-5 pb-4">
          <div className="grid grid-cols-2 gap-3">
            <label className={labelCls}>Minutes in a lesson<input type="number" min={30} step={15} value={lessons.minutes} onChange={(e) => put({ minutes: Number(e.target.value) || 60 })} className={fieldCls} /></label>
            <label className={labelCls}>Free first lesson (minutes)<input type="number" min={0} max={lessons.minutes} step={5} value={lessons.trial_minutes ?? ''} placeholder="None" onChange={(e) => put({ trial_minutes: num(e.target.value) && Math.min(lessons.minutes, num(e.target.value)!) })} className={fieldCls} /></label>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-foreground">Prices</p>
            {lessons.plans.map((p, i) => (
              <div key={i} className="space-y-2 rounded-lg bg-muted/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-foreground"><strong>{sayPlan(p)}, {timesAWeek(perWeek(lessons, p))}</strong>, {lessonsIn(lessons, p)} lessons</p>
                  {lessons.plans.length > 1 && <button type="button" aria-label={`Remove the ${p.months} month price`} onClick={() => put({ plans: lessons.plans.filter((_, n) => n !== i) })} className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className={labelCls}>Months<input type="number" min={1} max={12} value={p.months} onChange={(e) => putPlan(i, { months: Math.max(1, Number(e.target.value) || 1) })} className={fieldCls} /></label>
                  <label className={labelCls}>Lessons a week<input type="number" min={1} max={5} value={perWeek(lessons, p)} onChange={(e) => putPlan(i, { per_week: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} className={fieldCls} /></label>
                  <label className={`${labelCls} col-span-2`}>Price (₦)<input type="number" min={0} value={p.fee || ''} onChange={(e) => putPlan(i, { fee: Number(e.target.value) || 0 })} className={fieldCls} /></label>
                </div>
                <AbroadPreview group={group} fee={p.fee} />
              </div>
            ))}
            <button type="button" onClick={() => put({ plans: [...lessons.plans, { months: Math.max(0, ...lessons.plans.map((p) => p.months)) + 1, fee: 0 }] })} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><Plus className="h-4 w-4" /> Add a price</button>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-foreground">When each teacher is free <span className="block font-normal text-muted-foreground">Nigerian time. Families only see times that are still free. School classes and other lessons on the timetable are taken out for you, with half an hour to get home from school.</span></p>
            {!weeks?.length && <p className="text-sm text-muted-foreground">Save this page once. Every teacher then shows here.</p>}
            {people.map((person) => (
              <TeacherTimes key={person.id} name={person.name} gone={Boolean(weeks?.length) && !person.week} week={person.week} hours={hours} minutes={lessons.minutes} fieldCls={fieldCls}
                times={lessons.teachers.find((t) => t.id === person.id)?.times ?? []}
                onChange={(times) => put({ teachers: [...lessons.teachers.filter((t) => t.id !== person.id), ...(times.length ? [{ id: person.id, name: person.name, times }] : [])] })} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TeacherTimes({ name, gone, week, hours, minutes, times, onChange, fieldCls }: {
  name: string; gone: boolean; week?: TeacherWeek; hours: PrivateLessons['teachers'][number]['times']; minutes: number; times: PrivateLessons['teachers'][number]['times'];
  onChange: (times: PrivateLessons['teachers'][number]['times']) => void; fieldCls: string;
}) {
  const [days, setDays] = useState<string[]>([]);
  const [from, setFrom] = useState('16:00');
  const [to, setTo] = useState('20:30');
  const fits = startsBetween(from, to, minutes);
  const wanted = days.flatMap((day) => fits.map((start) => ({ day, start })));
  const match = (list: typeof times) => (week ? matchWeek(week, list, minutes) : { free: list, taken: [], check: [] });
  const next = match(wanted);
  const now = match(times);
  const same = match(hours);
  const add = (list: typeof times, over: string[]) => {
    onChange([...times.filter((t) => !over.includes(t.day)), ...list]);
    setDays([]);
  };
  const say = (t: { day: string; start: string; what: string }) => `${t.day} ${sayTime(t.start)}: ${t.what}`;
  const all = week ? week.sure.length + week.maybe.length + week.unknown.length : 0;
  return (
    <details className="rounded-lg bg-muted/40 px-3">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-foreground">
        {name}<span className={`font-normal ${gone ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>{gone ? 'No longer a teacher here' : times.length ? `${times.length - now.taken.length} free times` : !hours.length ? 'No times yet' : week?.unknown.length ? 'Not sure yet' : `Free for ${same.free.length} of these ${hours.length}`}</span>
      </summary>
      <div className="space-y-3 pb-3">
        {week && (week.unknown.length > 0 ? (
          <p className="text-sm text-foreground">We do not know when {name} teaches {week.unknown.length === 1 ? week.unknown[0] : `${week.unknown.length} classes`}. Ask before you open hours here. <Link href="/dashboard/timetable" target="_blank" className="font-semibold text-primary">Add the times on the timetable</Link></p>
        ) : !all && <p className="text-sm text-muted-foreground">No other class.</p>)}
        {now.taken.length > 0 && <p className="text-sm text-foreground"><strong>Hidden from families, because a class is on then.</strong> {now.taken.map(say).join('. ')}.</p>}
        {now.check.length > 0 && <p className="text-sm text-foreground"><strong>Please check.</strong> Past registers say there may be a class then. {now.check.map(say).join('. ')}.</p>}
        {!times.length && !week?.unknown.length && same.free.length > 0 && <button type="button" onClick={() => add(same.free, [])} className="min-h-11 w-full rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground">Use the same hours as the others ({same.free.length})</button>}
        {WEEK.filter((d) => times.some((t) => t.day === d)).map((day) => (
          <div key={day} className="flex flex-wrap items-center gap-2">
            <span className="w-10 text-sm font-semibold text-foreground">{day.slice(0, 3)}</span>
            {times.filter((t) => t.day === day).sort((a, b) => a.start.localeCompare(b.start)).map((t) => (
              <button key={t.start} type="button" aria-label={`Remove ${day} ${sayTime(t.start)}`} onClick={() => onChange(times.filter((x) => x !== t))} className="min-h-11 rounded-lg border border-border bg-background px-3 text-sm tabular-nums text-foreground hover:border-rose-500">{sayTime(t.start)} ×</button>
            ))}
          </div>
        ))}
        <div className="flex flex-wrap gap-1.5">
          {WEEK.map((day) => (
            <button key={day} type="button" aria-pressed={days.includes(day)} onClick={() => setDays(days.includes(day) ? days.filter((d) => d !== day) : [...days, day])}
              className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${days.includes(day) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground'}`}>{day.slice(0, 3)}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm text-foreground">From<input type="time" value={from} onChange={(e) => setFrom(e.target.value || '16:00')} className={fieldCls} /></label>
          <label className="text-sm text-foreground">To<input type="time" value={to} onChange={(e) => setTo(e.target.value || '20:30')} className={fieldCls} /></label>
        </div>
        {next.taken.length > 0 && <p className="text-sm text-foreground"><strong>Left out.</strong> {next.taken.map(say).join('. ')}.</p>}
        {next.check.length > 0 && <p className="text-sm text-foreground"><strong>Please check first.</strong> There may be a class then. {next.check.map(say).join('. ')}.</p>}
        <button type="button" disabled={!next.free.length && !next.check.length} onClick={() => add([...next.free, ...next.check.map(({ day, start }) => ({ day, start }))], days)} className="min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {!days.length ? 'Tap the days first' : !fits.length ? 'No lesson fits between those hours' : !next.free.length && !next.check.length ? 'All of these are taken' : `Set ${next.free.length + next.check.length} times`}
        </button>
      </div>
    </details>
  );
}
