'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react';
import { Agree, Field, KeptNote, boxLook, goToFirstProblem } from '@/components/forms/FormKit';
import { PaymentBox } from '@/components/forms/PaymentBox';
import { LessonTimePicker, sayDay } from '@/components/special-programs/LessonTimePicker';
import type { useSummerSchoolRegistration } from '@/hooks/useSummerSchoolRegistration';
import { WhereYouLive } from '@/components/special-programs/WhereYouLive';
import { classTimes, PRICE_REASON, sayFee, sayMoney } from '@/lib/special-programs/small-group';
import { sayTime } from '@/lib/timetable/class-times';
import { inZone, isFree, lessonDates, lessonsIn, perWeek, planKey, plansByLength, sayPlan, timesAWeek, sayLessons } from '@/lib/special-programs/private-lessons';

type Registration = ReturnType<typeof useSummerSchoolRegistration>;
type Step = 'times' | 'child' | 'you' | 'pay';
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const HOME = 'Africa/Lagos';
const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** The other way to learn with us online, for a child this one does not fit. */
export type OtherClass = { title: string; href: string; isPrivate: boolean; ages: [number, number] };

/** Joining online classes: one short question at a time, and nothing asked that we can work out. */
export function OnlineSteps({ registration: r, title, ageMin, ageMax, other }: { registration: Registration; title: string; ageMin: number; ageMax: number; other?: OtherClass }) {
  const { form, setForm, lessons, plan, times, again, full, price, tuitionNumbers: money } = r;
  /** A waiting family and a free first lesson have nothing to pay, so they finish one step sooner. */
  const noPay = full || r.freeLesson;
  const steps: Step[] = again ? ['times', 'pay'] : [...(lessons ? ['times' as const] : []), 'child', 'you', ...(noPay ? [] : ['pay' as const])];
  const [at, setAt] = useState<Step>(steps[0]);
  const [tried, setTried] = useState<Step | null>(null);
  /** Their own clock, so lesson times are shown in it too. */
  const [zone, setZone] = useState(HOME);
  useEffect(() => { setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || HOME); }, []);
  const box = useRef<HTMLFormElement>(null);
  const moved = useRef(false);
  const step = steps.includes(at) ? at : steps[0];
  const index = steps.indexOf(step);
  const last = index === steps.length - 1;
  const put = (name: keyof typeof form, value: string | boolean) => setForm((p) => ({ ...p, [name]: value }));
  const child = again?.child || firstName(form.studentName) || 'your child';
  const bad = tried === step || r.attempted ? r.problems : {};
  const inStep: Record<Step, Array<keyof typeof r.problems>> = { times: [], child: ['studentName', 'age'], you: ['parentName', 'phone', 'email', ...(noPay ? ['parentConsent' as const] : [])], pay: ['parentConsent', 'transferAmount', 'paymentReference'] };
  const stuck = step === 'times' ? !r.waitsForTime && Boolean(lessons) && times.length !== r.need : inStep[step].some((k) => r.problems[k]);

  const { setWaitsForTime } = r;
  // Back at the times, they are choosing again and no longer waiting.
  const go = useCallback((to: Step) => { moved.current = true; setTried(null); if (to === 'times') setWaitsForTime(false); setAt(to); }, [setWaitsForTime]);
  // Each step starts at its own top, with the first box ready. The page does not jump when it is first opened.
  useEffect(() => {
    if (!moved.current) return;
    box.current?.scrollIntoView({ block: 'nearest' });
    box.current?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
  }, [step]);
  // A time went while they were typing: back to the times, which are read again.
  useEffect(() => { if (r.timesGone) go('times'); }, [r.timesGone, go]);

  const next = () => {
    if (stuck) { setTried(step); goToFirstProblem(box.current); return; }
    go(steps[index + 1]);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && !last) { e.preventDefault(); next(); }
  };

  const dates = lessons && plan && times.length === r.need ? lessonDates(times, plan.months, { after: again?.until }) : null;
  const theirs = lessons && zone !== HOME ? times.map((t) => inZone(t, zone, dates?.from)).map((t) => `${t.day} ${sayTime(t.start)}`).join(' and ') : '';
  const heading: Record<Step, ReactNode> = {
    times: again ? `More lessons for ${again.child}?` : r.need === 1 ? 'Pick your lesson time' : 'Pick your lesson times',
    child: 'Who is joining?',
    you: r.freeLesson ? 'Where do we send the lesson link?' : r.waitsForTime ? 'Where do we write when a time opens?' : full ? 'Where do we write when a place opens?' : `Who do we write to about ${child}?`,
    pay: `Almost there. This is ${child}'s place`,
  };
  const payNow = money ? (form.paymentPlan === 'installment' ? money.deposit : money.total) : 0;
  const sending = r.freeLesson ? 'Book the free lesson' : full ? 'Join the waiting list' : r.isNativeApp || form.paymentMethod === 'bank_transfer' ? 'Send registration' : `Pay ${naira(payNow)}`;

  return (
    <form ref={box} noValidate onKeyDown={onKey} className="scroll-mt-28"
      onSubmit={(e) => { if (last && stuck) { e.preventDefault(); setTried(step); goToFirstProblem(box.current); return; } void r.handleSubmit(e); }}>
      <ol className="flex gap-1.5" aria-label={`Step ${index + 1} of ${steps.length}`}>
        {steps.map((s, i) => <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= index ? 'bg-primary' : 'bg-muted'}`} />)}
      </ol>
      <h3 tabIndex={-1} className="mt-5 text-2xl font-bold tracking-tight text-foreground outline-none">{heading[step]}</h3>
      {r.restored && index === 0 && !again && <div className="mt-4"><KeptNote onClear={r.clearDraft} /></div>}

      <div className="mt-5 space-y-5">
        {step === 'times' && lessons && (
          <>
            {r.plans.length > 1 && (
              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-foreground">What would you like?</legend>
                <div className="space-y-4">
                {plansByLength(r.plans).map((group) => (
                <div key={group.months} role="group" aria-label={group.heading || undefined}>
                {group.heading && <p className="mb-1.5 text-sm text-muted-foreground">{group.heading}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.plans.map((p) => {
                    const id = planKey(lessons, p);
                    const on = plan != null && id === planKey(lessons, plan);
                    return (
                      <button key={id} type="button" aria-pressed={on} onClick={() => r.setPlan(id)}
                        className={`min-h-16 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${on ? 'border-primary bg-primary/10' : 'border-border bg-background hover:border-primary/50'}`}>
                        <span className="block text-base font-bold text-foreground">{isFree(p) ? sayPlan(p) : capital(timesAWeek(perWeek(lessons, p)))}</span>
                        <span className="block text-sm text-muted-foreground">{isFree(p) ? `${lessons.trial_minutes} minutes, nothing to pay` : `${lessonsIn(lessons, p)} lessons`}{r.isNativeApp || isFree(p) ? '' : `, ${sayFee(r.pageGroup, p.fee, r.place)}`}</span>
                      </button>
                    );
                  })}
                </div>
                </div>
                ))}
                </div>
              </fieldset>
            )}
            <LessonTimePicker registration={r} attempted={tried === 'times'} onWait={again ? undefined : () => { r.setTimes([]); r.setWaitsForTime(true); go('child'); }} />
          </>
        )}

        {step === 'child' && (
          <>
            <Field label="Child's full name" problem={bad.studentName}>
              <input name="studentName" value={form.studentName} onChange={r.handleChange} autoComplete="off" className={boxLook(!!bad.studentName)} />
            </Field>
            <fieldset>
              <legend className={`mb-2 text-sm font-semibold ${bad.age ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>How old?</legend>
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: Math.min(ageMax - ageMin + 1, 16) }, (_, i) => String(ageMin + i)).map((age, i) => (
                  <label key={age} className={`relative grid size-12 cursor-pointer place-items-center rounded-xl border text-base font-bold tabular-nums focus-within:ring-2 focus-within:ring-primary/50 ${form.age === age ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:border-primary/50'}`}>
                    <input type="radio" name="age" value={age} checked={form.age === age} onChange={() => put('age', age)} aria-invalid={bad.age && i === 0 ? true : undefined} className="absolute inset-0 cursor-pointer opacity-0" />
                    {age}
                  </label>
                ))}
              </div>
              {bad.age && <p className="mt-1.5 text-sm font-medium text-rose-600 dark:text-rose-400">Tap the age.</p>}
              {other && (other.ages[0] < ageMin || other.ages[1] > ageMax) && (
                <p className="mt-3 text-sm text-muted-foreground">Younger or older? <Link href={other.href} className="font-semibold text-primary underline underline-offset-4">{other.title}</Link> {other.isPrivate ? 'are' : 'is'} for ages {other.ages[0]} to {other.ages[1]}.</p>
              )}
            </fieldset>
          </>
        )}

        {step === 'you' && (
          <>
            {r.freeLesson && dates && <p className="rounded-2xl bg-primary/5 px-5 py-4 text-base text-foreground">Free lesson for {child}: <strong>{sayDay(dates.from)}, {sayTime(times[0].start)}</strong> <span className="block text-sm text-muted-foreground">Nigerian time{theirs ? `. For you that is ${theirs}` : ''}</span></p>}
            <Field label="Your name" problem={bad.parentName}>
              <input name="parentName" value={form.parentName} onChange={r.handleChange} autoComplete="name" className={boxLook(!!bad.parentName)} />
            </Field>
            <Field label="WhatsApp number" problem={bad.phone} hint="Outside Nigeria? Start with + and your country code.">
              <input name="phone" type="tel" inputMode="tel" value={form.phone} onChange={r.handleChange} onBlur={r.handlePhoneBlur} autoComplete="tel" className={boxLook(!!bad.phone)} />
            </Field>
            <Field label="Email" problem={bad.email} hint={full ? undefined : r.freeLesson ? 'We confirm the lesson here.' : 'The receipt and login details go here.'}>
              <input name="email" type="email" inputMode="email" value={form.email} onChange={r.handleChange} onBlur={r.handleEmailBlur} autoComplete="email" className={boxLook(!!bad.email)} />
              {r.emailHint && (
                <button type="button" onClick={() => { put('email', r.emailHint!); r.setEmailHint(null); }} className="min-h-11 text-left text-sm font-semibold text-primary">Did you mean {r.emailHint}? Tap to use it.</button>
              )}
            </Field>
            {r.waitsForTime && (
              <Field label="Days and times that suit you" hint="Your choice. It helps us find the right teacher.">
                <input name="wants" value={r.wants} maxLength={120} onChange={(e) => r.setWants(e.target.value)} placeholder="Weekdays after 5pm" className={boxLook(false)} />
              </Field>
            )}
          </>
        )}

        {step === 'pay' && (
          <>
            <dl className="divide-y divide-border rounded-2xl bg-primary/5 px-5">
              <Row label={title} value={again?.child ?? form.studentName} />
              <Row label="When" value={lessons ? sayLessons(times, lessons.minutes) : classTimes(r.group).replace(', Nigerian time', '')} note={theirs ? `Nigerian time. For you that is ${theirs}` : 'Nigerian time'} />
              {dates && <Row label="First lesson" value={sayDay(dates.from)} note={`Last lesson ${sayDay(dates.until)}`} />}
              {!r.isNativeApp && price && (
                <Row label={PRICE_REASON[price.reason] || 'Price'} value={r.abroad ? `About ${sayMoney(r.group, price.fee, r.place)}` : naira(price.fee)}
                  note={r.abroad ? `We charge ${naira(price.fee)}, and your bank changes it to your own money.` : price.fee < price.usual ? `Instead of ${naira(price.usual)}` : undefined} />
              )}
            </dl>
            {r.asksCountry && !again && (
              <WhereYouLive place={r.place} onChange={r.setPlace} />
            )}
            {!r.isNativeApp && money && (
              <PaymentBox total={money.total} deposit={money.deposit} depositPercent={money.depositPercent} canSplit={money.deposit < money.total} monthly={r.monthly} say={(n) => sayMoney(r.group, n, r.place)}
                plan={form.paymentPlan === 'installment' ? 'part' : 'full'}
                onPlan={(p) => setForm((f) => ({ ...f, paymentPlan: p === 'part' ? 'installment' : 'full', transferAmount: '' }))}
                method={form.paymentMethod} onMethod={(m) => put('paymentMethod', m)} accounts={r.bankAccounts} amount={form.transferAmount}
                onAmount={(v) => put('transferAmount', v)} settlement={r.bankTransferSettlement} reference={form.paymentReference}
                onReference={(v) => { if (!v && form.paymentReference.startsWith('http')) void r.handleReceiptRemove(); else put('paymentReference', v); }}
                uploading={r.uploadingReceipt} onReceipt={(f) => void r.handleReceiptUpload(f)} attempted={tried === 'pay' || r.attempted} cardOnly={r.abroad} />
            )}
          </>
        )}

        {last && (
          <div className="space-y-3">
            {!again && (
              <Agree name="parentConsent" checked={form.parentConsent} onChange={(on) => put('parentConsent', on)} problem={bad.parentConsent}>
                I am the parent or guardian. I agree to {child} joining, and to Rillcod keeping their school records.
              </Agree>
            )}
            <Agree name="whatsappConsent" checked={form.whatsappConsent} onChange={(on) => put('whatsappConsent', on)}>
              Write to me on WhatsApp too. <span className="text-muted-foreground">(your choice)</span>
            </Agree>
          </div>
        )}
      </div>

      <div className="mt-7 flex items-center gap-3">
        {index > 0 && (
          <button type="button" onClick={() => go(steps[index - 1])} aria-label="Back" className="grid size-14 shrink-0 place-items-center rounded-xl border border-border text-foreground hover:bg-muted"><ArrowLeft className="h-5 w-5" /></button>
        )}
        {last ? (
          <button key="send" type="submit" disabled={r.loading || r.uploadingReceipt} className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60">
            {r.loading ? <><Loader2 className="h-5 w-5 animate-spin" /> Sending…</> : <>{sending} <Check className="h-5 w-5" /></>}
          </button>
        ) : (
          <button key="next" type="button" onClick={next} className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground hover:opacity-90">
            Next <ArrowRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </form>
  );
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="py-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-base font-bold text-foreground">{value}{note && <span className="block text-sm font-normal text-muted-foreground">{note}</span>}</dd>
    </div>
  );
}
