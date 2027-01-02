"use client";

import { brandContact } from '@/config/brand';
import { useState, useEffect } from "react";
import Image from "next/image";
import { ArrowRight, BookOpen, Calendar, CheckCircle, Clock, Laptop, Loader2, MapPin, MessageCircle, PlayCircle, QrCode, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { HdQrCode } from "@/components/qr/HdQrCode";
import { downloadHdQrPng, HD_QR_DISPLAY_PX } from "@/lib/qr/hd-qr";
import Link from "next/link";
import { useSummerSchoolRegistration } from "@/hooks/useSummerSchoolRegistration";
import { SummerSchoolSuccessTicket } from "@/components/summer-school/SummerSchoolSuccessTicket";
import { WhereYouLive } from '@/components/special-programs/WhereYouLive';
import { abroadRule, classTimes, groupOf, hasAbroadPrice, PRICE_REASON, sayFee, sayMoney, lagosToday, placesWords, sayDue, startElsewhere } from '@/lib/special-programs/small-group';

import type { SpecialProgramPage } from '@/lib/special-programs/types';
import {
  formatSpecialDate,
  isPromotable,
  specialProgramPublicPath,
  specialTuitionLabels,
  resolveSpecialBonus,
  resolveSpecialOutcomes,
  DEFAULT_WEEKS_HEADING,
  DEFAULT_WEEKS_INTRO,
  DEFAULT_OUTCOMES_HEADING,
  DEFAULT_OUTCOMES_INTRO,
  DEFAULT_REGISTER_HEADING,
  DEFAULT_NEXT_PATH_HEADING,
  DEFAULT_NEXT_PATH_INTRO,
} from '@/lib/special-programs/types';
import {
  SPECIAL_LEARNER_AGE_MAX,
  AFTER_COHORT_BANNER,
} from '@/lib/special-programs/learner-path';
import { ParentWords } from '@/components/reviews/ParentWords';
import type { Review } from '@/lib/reviews/reviews';
import { HELP_WHERE, readHelp, sayHelp } from '@/lib/special-programs/help-hour';
import { useIsNativeApp } from '@/hooks/useIsNativeApp';
import type { OtherClass } from '@/components/special-programs/OnlineSteps';
import { lessonsIn, perWeek, privateOf, sayLessons, sayPlan, timesAWeek } from '@/lib/special-programs/private-lessons';
import { SpecialRegisterForm } from '@/components/special-programs/SpecialRegisterForm';
import {
  ensureSummerPaymentOnboarded,
  verifySummerPaymentWithRetry,
} from '@/lib/summer-school/client-payment-return';

type Props = { page: SpecialProgramPage; /** Null when the programme has no limit. */ placesLeft?: number | null; /** The other online class, when one is open. */ other?: OtherClass;
  /** True of every teacher here, from the office's own record. */ checks?: string[]; reviews?: Review[]; /** How long a recorded lesson is kept. 0 when lessons are not recorded. */ recordedDays?: number };

const PHOTO = '/images/EVENTS/WhatsApp Image 2026-08-14 at 7.29.57 PM.jpeg';
/** Where most families abroad who ask us live. */
const ABROAD = [{ city: 'London', zone: 'Europe/London' }, { city: 'New York', zone: 'America/New_York' }, { city: 'Dubai', zone: 'Asia/Dubai' }];
const shortDay = (iso: string | null | undefined) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function SpecialProgramLanding({ page, placesLeft = null, other, checks = [], reviews = [], recordedDays = 0 }: Props) {
  const isNativeApp = useIsNativeApp();
  const content = page.content || {};
  const TRACKS = content.tracks || [];
  const WEEKS = content.weeks || [];
  const bonus = resolveSpecialBonus(content);
  const outcomes = resolveSpecialOutcomes(content);
  const weeksHeading = (content.weeks_heading || '').trim() || DEFAULT_WEEKS_HEADING;
  const weeksIntro = (content.weeks_intro || '').trim() || DEFAULT_WEEKS_INTRO;
  const outcomesHeading = (content.outcomes_heading || '').trim() || DEFAULT_OUTCOMES_HEADING;
  const outcomesIntro = (content.outcomes_intro || '').trim() || DEFAULT_OUTCOMES_INTRO;
  const registerHeading = (content.register_heading || '').trim() || DEFAULT_REGISTER_HEADING;
  const nextPathHeading = (content.next_path_heading || '').trim() || DEFAULT_NEXT_PATH_HEADING;
  const nextPathIntro = (content.next_path_intro || '').trim() || DEFAULT_NEXT_PATH_INTRO || AFTER_COHORT_BANNER.body;
  const lsKey = `rillcod_special_${page.slug}_draft`;
  const registrationOpen = isPromotable(page);
  const ageMin = content.age_min ?? 8;
  const ageMax = content.age_max ?? SPECIAL_LEARNER_AGE_MAX;
  const reg = useSummerSchoolRegistration({
    lsKey,
    receiptInputId: `page-receipt-upload-${page.slug}`,
    specialProgramId: page.id,
    specialProgramSlug: page.slug,
    pricingPage: page,
    placesLeft,
    ageMin,
    ageMax,
  });
  const { form, isSuccess, setIsSuccess, successInfo, setSuccessInfo, whatsappGroupLink, nextLearner, left, full } = reg;
  const group = groupOf(page);
  const lessons = privateOf(page);

  const [appUrl, setAppUrl] = useState(`https://www.rillcod.com${specialProgramPublicPath(page)}`);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const onlineLabels = specialTuitionLabels(page, 'Online');
  const onsiteLabels = specialTuitionLabels(page, 'Onsite');
  /** Shown only to somebody whose clock is not Nigeria's. */
  const [here, setHere] = useState('');
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const at = startElsewhere(group, page.starts_on, page.starts_on, zone)?.time;
    const home = startElsewhere(group, page.starts_on, page.starts_on, 'Africa/Lagos')?.time;
    setHere(at && at !== home ? at : '');
  }, [group, page.starts_on]);
  // The form is much taller than the answer, so without this a phone is left looking at the bottom of the page.
  useEffect(() => {
    if (isSuccess) document.getElementById('register')?.scrollIntoView({ block: 'start' });
  }, [isSuccess]);
  // The bar leads to the form, so it steps aside once the form is on the screen.
  const [atForm, setAtForm] = useState(false);
  useEffect(() => {
    const form = document.getElementById('register');
    if (!form) return;
    const seen = new IntersectionObserver(([entry]) => setAtForm(entry.isIntersecting), { rootMargin: '0px 0px -35% 0px' });
    seen.observe(form);
    return () => seen.disconnect();
  }, [isNativeApp]);
  const showStickyCta = registrationOpen && !isSuccess && !verifyingPayment && !atForm;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setAppUrl(window.location.origin + specialProgramPublicPath(page));

    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference")?.trim();
    if (params.get("payment") === "success" && reference) {
      setVerifyingPayment(true);
      (async () => {
        const result = await verifySummerPaymentWithRetry(reference);
        if (!result.ok) {
          toast.error(result.error || "Payment verification failed. Contact support if you were charged.");
          window.history.replaceState({}, document.title, window.location.pathname);
          setVerifyingPayment(false);
          return;
        }
        setSuccessInfo({
          studentName: params.get("name") || result.studentName || "Student",
          parentPhone: "",
          plan: params.get("plan") || "full",
          method: params.get("method") || "paystack",
          reference,
          paymentVerified: true,
        });
        setIsSuccess(true);
        // Guarded and silent by design: clearing a saved draft is a convenience, and
        // blocked site data must not surface as an error on a public landing page.
        try { localStorage.removeItem(lsKey); } catch {}
        const onboard = await ensureSummerPaymentOnboarded(reference);
        if (!onboard.ok) {
          toast.message("Payment confirmed. Portal access email may take a few minutes.");
        }
        window.history.replaceState({}, document.title, window.location.pathname);
        setVerifyingPayment(false);
      })();
    }
  }, [setIsSuccess, setSuccessInfo]);

  const downloadQRCode = async () => {
    try {
      await downloadHdQrPng(appUrl, `rillcod-${page.slug}-qr.png`);
      toast.success("4K QR downloaded (4096×4096) — ready for print!");
    } catch {
      toast.error("Could not download QR code. Try again or copy the link.");
    }
  };

  const copyRegisterLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(appUrl);
      toast.success("Registration link copied to clipboard!");
    }
  };

  const registerForm = (
    <SpecialRegisterForm registration={reg} title={page.title} onlineFee={onlineLabels.total} onsiteFee={onsiteLabels.total} ageMin={ageMin} ageMax={ageMax} other={other} />
  );
  const ticket = isSuccess && successInfo ? (
    <SummerSchoolSuccessTicket
      successInfo={successInfo}
      whatsappGroupLink={whatsappGroupLink}
      programmeTitle={page.title}
      dates={lessons ? (reg.times.length ? `${sayLessons(reg.times, lessons.minutes)}, Nigerian time` : '') : page.starts_on ? `${shortDay(page.starts_on)} to ${shortDay(page.ends_on)}` : ''}
      learnerAge={form.age ? parseInt(form.age, 10) : null}
      learnerGrade={form.currentClass || null}
      onRegisterAnother={() => {
        nextLearner();
        window.history.replaceState({}, document.title, window.location.pathname);
      }}
    />
  ) : null;
  const closed = (
    <div className="space-y-4">
      <h3 className="text-xl font-bold text-foreground">Registration for {page.title} has closed</h3>
      <p className="text-sm text-muted-foreground">Term classes are open all year, online or at a partner school.</p>
      <Link href="/student-registration" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground">
        Register for term classes <ArrowRight className="h-4 w-4" />
      </Link>
      <p className="text-sm text-muted-foreground">Already registered and still owing? <Link href="/summer-school/pay-balance" className="font-semibold text-primary underline underline-offset-2">Pay your balance</Link></p>
    </div>
  );

  if (isNativeApp) {
    return (
      <div className="min-h-screen bg-background px-5 pb-16 pt-28 text-foreground">
        <div className="mx-auto max-w-xl space-y-6">
          <h1 className="text-3xl font-bold tracking-tight">{page.title}</h1>
          {left != null && !isSuccess && registrationOpen && <p className="text-base font-semibold text-foreground">{classTimes(group)}. {placesWords(left)}.</p>}
          {ticket ?? (registrationOpen ? registerForm : closed)}
        </div>
      </div>
    );
  }

  const facts = lessons ? [
    { label: 'Session Frequency', value: `${[...new Set(lessons.plans.map((p) => perWeek(lessons, p)))].sort().map(timesAWeek).join(' or ').replace(/^o/, 'O').replace(/^t/, 'T')}, ${lessons.minutes / 60} hours each`, icon: Clock },
    { label: 'Schedule', value: 'Flexible — choose available slots', icon: Calendar },
    { label: 'Instruction Format', value: 'Dedicated 1-on-1 instructor', icon: ShieldCheck },
    { label: 'Age Group', value: content.ages_label || `Ages ${ageMin}–${ageMax}`, icon: Users },
    { label: 'Requirements', value: group.needs ?? '', icon: Laptop },
    { label: 'Delivery', value: 'Live online from anywhere', icon: MapPin },
  ].filter((f) => f.value) : [
    { label: 'Class Schedule', value: classTimes(group), icon: Clock },
    { label: 'Cohort Dates', value: page.starts_on ? `${shortDay(page.starts_on)} – ${shortDay(page.ends_on)}` : '', icon: Calendar },
    { label: 'Duration', value: content.duration_label ?? '', icon: BookOpen },
    { label: 'Age Group', value: content.ages_label || `Ages ${ageMin}–${ageMax}`, icon: Users },
    { label: 'Class Size', value: group.places ? `Small group — max ${group.places} learners` : '', icon: ShieldCheck },
    { label: 'Requirements', value: group.needs ?? '', icon: Laptop },
    { label: 'Delivery', value: group.online_only ? 'Live online from anywhere' : 'Live online or at our centre', icon: MapPin },
  ].filter((f) => f.value);
  const abroadTimes = ABROAD.map((c) => ({ city: c.city, at: startElsewhere(group, page.starts_on, page.ends_on, c.zone) })).filter((c) => c.at);
  const earlyOn = Boolean(group.early_fee && group.early_until && lagosToday() <= group.early_until);
  const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
  const own = (fee: number) => sayFee(group, fee, reg.place);
  const hasAbroad = Boolean(group.online_only && hasAbroadPrice(group));
  const away = hasAbroad && Boolean(abroadRule(group, reg.place));
  const inParts = reg.monthly ? `Or ${sayMoney(group, reg.monthly.now, reg.place)} now and ${sayMoney(group, reg.monthly.later, reg.place)} ${reg.monthly.due ? `on ${sayDue(reg.monthly.due)}` : 'next month'}` : (page.deposit_percent || 50) < 100 ? 'You can pay in two parts' : '';
  /** Like most services sold in many countries, each family sees the price for where they live. */
  const prices: Array<{ label: string; fee: string; note: string }> = lessons ? lessons.plans.map((p) => ({
    label: `${sayPlan(p)}, ${timesAWeek(perWeek(lessons, p))} (${lessonsIn(lessons, p)} lessons)`, fee: own(p.fee), note: '',
  })) : away ? [{ label: 'One child', fee: own(page.online_fee), note: inParts }] : [
    ...(group.online_only ? [] : [{ label: 'At our centre', fee: onsiteLabels.total, note: '' }]),
    { label: group.online_only ? 'One child' : 'Online', fee: onlineLabels.total, note: group.online_only ? inParts : '' },
    ...(earlyOn ? [{ label: `Paid by ${shortDay(group.early_until)}`, fee: naira(group.early_fee!), note: '' }] : []),
    ...(group.family_fee ? [{ label: 'Brother or sister, or a child at a Rillcod partner school', fee: naira(group.family_fee), note: '' }] : []),
    ...(!hasAbroad ? (['uk', 'abroad'] as const).flatMap((place) => { const rule = abroadRule(group, place); return rule?.place === place ? [{ label: PRICE_REASON[place].replace('Price for families', 'Families'), fee: sayFee(group, page.online_fee, place), note: '' }] : []; }) : []),
  ];
  const lowest = lessons ? (lessons.plans[0] ? `${own(lessons.plans[0].fee)}${lessons.plans[0].months === 1 ? ' a month' : ''}` : '') : group.online_only ? (away ? prices[0].fee : onlineLabels.total) : [onsiteLabels, onlineLabels].map((l) => l.total).sort((x, y) => x.length - y.length || x.localeCompare(y))[0];
  const help = readHelp(group.help);
  const care = [
    ...(recordedDays ? [{ icon: PlayCircle, title: 'On-Demand Class Recordings', text: `Every live session is recorded and available for ${recordedDays} days. Recordings capture only the instructor’s screen and voice — never students on camera.` }] : []),
    ...(help ? [{ icon: MessageCircle, title: 'Between-Class Instructor Support', text: `${sayHelp(help)}, ${HELP_WHERE[help.where]}. Students can ask questions and get guidance between live sessions.` }]
      : group.online_only ? [{ icon: MessageCircle, title: 'Between-Class Support', text: `${brandContact.hours}, West Africa Time (WAT), ${HELP_WHERE.whatsapp}. Reach our team anytime with questions about lessons.` }] : []),
    ...(checks.length ? [{ icon: ShieldCheck, title: lessons ? 'Vetted & Verified Instructors' : 'Vetted & Verified Instructor', text: `${checks.join('. ')}.` }] : []),
    ...(group.online_only ? [{ icon: BookOpen, title: 'Monthly Parent Progress Reports', text: 'Receive structured monthly summaries covering skills mastered, attendance, and upcoming milestones.' }] : []),
  ];
  const callToAction = full ? 'Join the Waitlist' : lessons ? (lessons.trial_minutes ? 'Book a Free Trial Lesson' : 'Choose Your Schedule') : 'Enrol Now';
  const mainButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2';
  const heading = 'text-2xl font-bold tracking-tight text-foreground sm:text-3xl';

  return (
    <div className={`public-page-root min-h-screen overflow-x-clip bg-background pt-24 text-foreground sm:pt-28 ${showStickyCta ? 'pb-[calc(var(--app-sticky-actions-height)+1rem)] sm:pb-24' : 'pb-16'}`}>
      <div className="mx-auto max-w-6xl space-y-16 px-5 sm:space-y-20 sm:px-6">
        <section className="no-print grid items-center gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-12">
          <div>
            <h1 className="text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
              {[content.title_line1, content.title_line2].filter(Boolean).join(' ') || page.title}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">{content.hero_blurb || page.title}</p>
            {registrationOpen ? (
              <>
                <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
                  <a href="#register" className={mainButton}>{callToAction} <ArrowRight className="h-5 w-5" /></a>
                  <p className="text-base text-foreground">
                    <strong className="text-xl tabular-nums">{prices.length > 1 && (lessons || !group.online_only) ? 'From ' : ''}{lowest}</strong>
                    {left != null && <span className={`ml-3 font-semibold ${full ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>{placesWords(left)}</span>}
                  </p>
                </div>
                {earlyOn && <p className="mt-3 text-base text-foreground"><strong className="tabular-nums">{naira(group.early_fee!)}</strong> if you pay by {shortDay(group.early_until)}.</p>}
                {other && (
                  <p className="mt-3 text-base text-muted-foreground">{other.isPrivate ? 'Want a teacher just for your child?' : 'Rather learn with other children?'} <Link href={other.href} className="font-semibold text-primary underline underline-offset-4">See {other.title}</Link></p>
                )}
                {page.registration_deadline && <p className="mt-3 text-sm text-muted-foreground">Registration closes on {formatSpecialDate(page.registration_deadline)}.</p>}
              </>
            ) : (
              <p className="mt-7 inline-block rounded-xl bg-muted px-4 py-3 text-base font-semibold text-foreground">Registration is closed for this programme.</p>
            )}
          </div>
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-muted">
            <Image src={content.photo || PHOTO} alt="Learners coding on a laptop in a Rillcod class" fill priority sizes="(min-width: 1024px) 44vw, 92vw" className="object-cover" />
          </div>
        </section>

        <section className="no-print" aria-label="Class times and dates">
          <dl className="grid gap-x-8 gap-y-6 rounded-3xl border border-border bg-card p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="flex gap-3">
                <f.icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div>
                  <dt className="text-sm text-muted-foreground">{f.label}</dt>
                  <dd className="text-base font-semibold text-foreground">{f.value}</dd>
                </div>
              </div>
            ))}
          </dl>
          {abroadTimes.length > 0 && (
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              {here && <><strong className="text-foreground">Where you are, class starts at {here}.</strong>{' '}</>}
              In other places it starts at {abroadTimes.map((c, i) => (
                <span key={c.city}>{i ? (i === abroadTimes.length - 1 ? ' and ' : ', ') : ''}<strong className="text-foreground">{c.at!.time}</strong> in {c.city}{c.at!.then ? ` (${c.at!.then.time} from ${c.at!.then.from}, when clocks change)` : ''}</span>
              ))}.
            </p>
          )}
        </section>

        {TRACKS.length > 0 && (
          <section className="no-print">
            <h2 className={heading}>{content.curriculum_heading || 'What learners will do'}</h2>
            {content.curriculum_intro && <p className="mt-2 max-w-2xl text-base text-muted-foreground">{content.curriculum_intro}</p>}
            <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {TRACKS.map((t) => (
                <article key={t.id} className="rounded-2xl border border-border bg-card p-6">
                  {t.week && <p className="text-sm font-semibold text-primary">{t.week}</p>}
                  <h3 className="mt-1 text-lg font-bold text-foreground">{t.title}</h3>
                  {t.desc && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t.desc}</p>}
                  <ul className="mt-4 space-y-2">
                    {t.topics.filter(Boolean).map((topic) => (
                      <li key={topic} className="flex gap-2.5 text-sm text-foreground"><CheckCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />{topic}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </section>
        )}

        {bonus.enabled && (
          <section className="no-print rounded-3xl bg-primary/5 p-6 sm:p-8">
            <p className="text-sm font-semibold text-primary">{bonus.badge}</p>
            <h2 className="mt-1 text-xl font-bold text-foreground sm:text-2xl">{bonus.title}</h2>
            <p className="mt-2 max-w-3xl text-base leading-relaxed text-muted-foreground">{bonus.desc}</p>
            <ul className="mt-5 grid gap-4 sm:grid-cols-3">
              {bonus.items.map((b) => (
                <li key={b.label}><p className="font-semibold text-foreground">{b.label}</p><p className="text-sm text-muted-foreground">{b.desc}</p></li>
              ))}
            </ul>
          </section>
        )}

        {WEEKS.length > 0 && (
          <section className="no-print">
            <h2 className={heading}>{weeksHeading}</h2>
            <p className="mt-2 max-w-2xl text-base text-muted-foreground">{weeksIntro}</p>
            <ol className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
              {WEEKS.map((w, i) => (
                <li key={`${w.num}-${i}`} className="grid gap-1 p-5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
                  <p className="text-sm font-semibold text-primary">{w.num}{w.tag && <span className="block font-normal text-muted-foreground">{w.tag}</span>}</p>
                  <div>
                    <h3 className="text-base font-bold text-foreground">{w.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{w.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {outcomes.length > 0 && (
          <section className="no-print">
            <h2 className={heading}>{outcomesHeading}</h2>
            <p className="mt-2 max-w-2xl text-base text-muted-foreground">{outcomesIntro}</p>
            <ul className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              {outcomes.map((o) => (
                <li key={o.title} className="flex gap-3">
                  <CheckCircle aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <div><p className="font-semibold text-foreground">{o.title}</p><p className="text-sm text-muted-foreground">{o.desc}</p></div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {care.length > 0 && (
          <section className="no-print">
            <h2 className={heading}>Student Support &amp; Safety</h2>
            <dl className="mt-6 grid gap-5 sm:grid-cols-2">
              {care.map((c) => (
                <div key={c.title} className="flex gap-3.5 rounded-2xl border border-border/80 bg-card p-5 shadow-sm">
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <c.icon className="h-5 w-5" />
                  </span>
                  <div><dt className="font-bold text-foreground">{c.title}</dt><dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{c.text}</dd></div>
                </div>
              ))}
            </dl>
          </section>
        )}

        <ParentWords reviews={reviews} />

        <section id="register" className="grid scroll-mt-24 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
          {verifyingPayment ? (
            <div className="flex items-center justify-center gap-3 rounded-2xl border border-border bg-card py-16 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-base font-semibold">Verifying your payment…</p>
            </div>
          ) : (
            <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
              {ticket ?? (registrationOpen ? (
                <>
                  <h2 className="text-2xl font-bold text-foreground">{reg.waitsForTime ? 'Join the Waitlist' : full ? 'Cohort Currently Full' : registerHeading}</h2>
                  <p className="mb-6 mt-1 text-base text-muted-foreground">
                    {reg.waitsForTime ? 'Leave your details and we will notify you as soon as a slot opens. No payment required now.' : full ? 'Leave your details and we will notify you as soon as a seat opens. No payment required now.' : reg.again ? 'Confirm your preferred times, then complete payment.' : lessons?.trial_minutes ? 'Start with a free trial lesson, or choose a monthly or termly plan.' : group.online_only ? 'Complete the short enrolment form below to reserve your seat.' : 'Complete enrolment in under two minutes.'}
                  </p>
                  {registerForm}
                </>
              ) : closed)}
            </div>
          )}

          <aside className="no-print space-y-6 lg:sticky lg:top-24">
            {registrationOpen && (
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                <div className="h-1 bg-gradient-to-r from-brand-red-600 via-primary to-brand-red-600" />
                <div className="p-5">
                  <h2 className="text-lg font-bold text-foreground">Tuition &amp; Fees</h2>
                  {group.online_only && !lessons && <p className="text-sm text-muted-foreground">Full programme tuition{content.duration_label ? ` (${content.duration_label})` : ''}</p>}
                  <dl className="mt-3 divide-y divide-border">
                    {prices.map((p) => (
                      <div key={p.label} className="flex items-start justify-between gap-4 py-3">
                        <dt className="text-sm text-foreground">{p.label}</dt>
                        <dd className="text-right text-base font-bold tabular-nums text-foreground">{p.fee}{p.note && <span className="block text-xs font-normal text-muted-foreground">{p.note}</span>}</dd>
                      </div>
                    ))}
                  </dl>
                  {hasAbroad && !reg.again && (
                    <div className="border-t border-border pt-3"><WhereYouLive place={reg.place} onChange={reg.setPlace} /></div>
                  )}
                  {(group.family_fee || group.early_fee) && !away ? <p className="border-t border-border pt-3 text-sm text-muted-foreground">Eligible early-bird or sibling discounts are applied automatically at checkout.</p> : null}
                </div>
              </div>
            )}
            {(content.rules ?? []).some((r) => r.title && r.text) && (
              <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <h2 className="text-lg font-bold text-foreground">Enrolment Policies</h2>
                <dl className="mt-3 space-y-3">
                  {content.rules!.filter((r) => r.title && r.text).map((r) => (
                    <div key={r.title}><dt className="text-sm font-semibold text-foreground">{r.title}</dt><dd className="text-sm leading-relaxed text-muted-foreground">{r.text}</dd></div>
                  ))}
                </dl>
              </div>
            )}
            <details className="group rounded-2xl border border-border bg-card px-5 shadow-sm">
              <summary className="flex min-h-14 cursor-pointer items-center justify-between text-base font-semibold text-foreground">Share This Programme <QrCode aria-hidden className="h-5 w-5 text-primary" /></summary>
              <div className="space-y-4 pb-5">
                <div className="mx-auto w-fit max-w-full overflow-hidden rounded-xl border border-border bg-white p-3">
                  <HdQrCode id="summer-school-page-qr-svg" value={appUrl} size={HD_QR_DISPLAY_PX} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={downloadQRCode} className="min-h-12 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted">Download QR</button>
                  <button type="button" onClick={copyRegisterLink} className="min-h-12 rounded-xl bg-primary text-sm font-semibold text-primary-foreground hover:opacity-90">Copy Link</button>
                </div>
              </div>
            </details>
          </aside>
        </section>

        <section className="no-print rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm">
          <h2 className="text-xl font-bold text-foreground sm:text-2xl">{nextPathHeading}</h2>
          <p className="mt-2 max-w-3xl text-base leading-relaxed text-muted-foreground">{nextPathIntro}</p>
          <dl className="mt-5 grid gap-4 sm:grid-cols-3">
            {[
              { who: 'Ages 8–10', path: 'Young Innovators → Teen Developers' },
              { who: 'Teenagers', path: 'Teen Developers → Web, AI, Design or Robotics' },
              { who: 'Adult Learners', path: 'Foundations or Direct Specialised Track' },
            ].map((row) => (
              <div key={row.who} className="rounded-2xl border border-border/70 bg-muted/20 p-4"><dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{row.who}</dt><dd className="mt-1 font-semibold text-foreground">{row.path}</dd></div>
            ))}
          </dl>
          <Link href="/student-registration" className="mt-5 inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary underline underline-offset-4">Explore Termly Programmes <ArrowRight className="h-4 w-4" /></Link>
        </section>
      </div>

      {showStickyCta && (
        <div className="no-print fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{page.title}</p>
              <p className="text-sm text-muted-foreground"><span className="font-bold tabular-nums text-foreground">{lowest}</span>{left != null && <>, {placesWords(left).toLowerCase()}</>}</p>
            </div>
            <a href="#register" className={`${mainButton} shrink-0 px-5`}>{full ? 'Waiting list' : lessons ? (lessons.trial_minutes ? 'Free lesson' : 'Pick times') : 'Register'}</a>
          </div>
        </div>
      )}
    </div>
  );
}
