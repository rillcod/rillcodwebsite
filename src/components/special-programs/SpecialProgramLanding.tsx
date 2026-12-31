"use client";

import { useState, useEffect } from "react";
import {
  Calendar, MapPin, Clock, Phone, Mail, Sparkles,
  ShieldCheck, ArrowRight, CheckCircle, Loader2,
  QrCode, BookOpen, Award, Terminal, Flame, Gamepad2, Laptop, X
} from "lucide-react";
import { toast } from "sonner";
import { HdQrCode } from "@/components/qr/HdQrCode";
import { downloadHdQrPng, HD_QR_DISPLAY_PX } from "@/lib/qr/hd-qr";
import Link from "next/link";
import { useSummerSchoolRegistration } from "@/hooks/useSummerSchoolRegistration";
import { SummerSchoolSuccessTicket } from "@/components/summer-school/SummerSchoolSuccessTicket";
import { brandContact } from '@/config/brand';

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
import { useIsNativeApp } from '@/hooks/useIsNativeApp';
import { SpecialRegisterForm } from '@/components/special-programs/SpecialRegisterForm';
import {
  ensureSummerPaymentOnboarded,
  verifySummerPaymentWithRetry,
} from '@/lib/summer-school/client-payment-return';

type Props = { page: SpecialProgramPage };

export default function SpecialProgramLanding({ page }: Props) {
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
    ageMin,
    ageMax,
  });
  const { form, isSuccess, setIsSuccess, successInfo, setSuccessInfo, whatsappGroupLink, nextLearner } = reg;

  const [appUrl, setAppUrl] = useState(`https://www.rillcod.com${specialProgramPublicPath(page.slug)}`);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const onlineLabels = specialTuitionLabels(page, 'Online');
  const onsiteLabels = specialTuitionLabels(page, 'Onsite');
  const showStickyCta = registrationOpen && !isSuccess && !verifyingPayment;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setAppUrl(window.location.origin + specialProgramPublicPath(page.slug));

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
    <SpecialRegisterForm registration={reg} title={page.title} onlineFee={onlineLabels.total} onsiteFee={onsiteLabels.total} ageMin={ageMin} ageMax={ageMax} />
  );
  const ticket = isSuccess && successInfo ? (
    <SummerSchoolSuccessTicket
      successInfo={successInfo}
      whatsappGroupLink={whatsappGroupLink}
      programmeTitle={page.title}
      dates={[formatSpecialDate(page.starts_on), formatSpecialDate(page.ends_on)].filter(Boolean).join(' to ')}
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
          {ticket ?? (registrationOpen ? registerForm : closed)}
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-background text-foreground pt-24 relative overflow-hidden public-page-root overflow-x-clip ${showStickyCta ? 'pb-[calc(var(--app-sticky-actions-height)+1rem)] sm:pb-24' : 'pb-16'}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden no-print">
        <div className="absolute top-20 right-0 w-[500px] h-[500px] bg-primary/5 rounded-full blur-[120px]" />
        <div className="absolute top-[800px] left-0 w-[400px] h-[400px] bg-emerald-500/5 rounded-full blur-[100px]" />
      </div>

      <div className="max-w-6xl mx-auto px-6 relative z-10 space-y-16">
        {/* Hero Section */}
        <section className="text-center space-y-6 p-8 sm:p-14 bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl shadow-xl relative overflow-hidden no-print">
          <div className="absolute -right-32 -top-32 w-96 h-96 bg-primary/10 rounded-full blur-[120px] pointer-events-none" />
          <div className="relative z-10 space-y-6">
            <span className="inline-block px-4 py-1.5 bg-brand-red-accent text-white text-[10px] font-black uppercase tracking-widest rounded-full shadow-sm">
              {content.season_badge || page.title}
            </span>
            <h1 className="text-4xl sm:text-6xl md:text-7xl font-black uppercase tracking-tighter leading-none">
              {content.title_line1 || 'Rillcod'} <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-500 to-amber-600 dark:from-amber-400 dark:to-amber-500">
                {content.title_line2 || page.title}
              </span>
            </h1>
            <p className="text-sm sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed italic">
              {content.hero_blurb || page.title}
            </p>

            {/* Price and closing date, from this programme's own record */}
            <div className="flex flex-col items-center justify-center gap-2 max-w-2xl mx-auto pt-2">
              <p className="text-xs sm:text-sm font-bold text-foreground text-center">
                <span className="text-emerald-600 dark:text-emerald-400">In-person {onsiteLabels.total}</span>
                <span className="text-muted-foreground"> · </span>
                Online {onlineLabels.total}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground font-medium text-center">
                {content.duration_label}
                {registrationOpen && page.registration_deadline ? (
                  <>{content.duration_label ? ' · ' : ''}Closes <span className="text-rose-600 dark:text-rose-400 font-bold">{formatSpecialDate(page.registration_deadline)}</span></>
                ) : null}
              </p>
            </div>

            {registrationOpen && (
              <div className="pt-2">
                <a
                  href="#register"
                  className="inline-flex items-center justify-center gap-2 px-8 py-4 bg-gradient-to-r from-amber-700 via-orange-700 to-orange-700 text-white text-[11px] font-black uppercase tracking-[0.2em] rounded-xl shadow-xl shadow-orange-500/20 hover:opacity-95 transition-all"
                >
                  Secure a seat
                  <ArrowRight className="w-4 h-4" />
                </a>
                <p className="text-[10px] text-muted-foreground mt-3 font-medium">
                  Receipt sent instantly · Seat reserved on payment · WhatsApp group after confirmation
                </p>
              </div>
            )}

            {!registrationOpen && (
              <div className="max-w-xl mx-auto rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-bold text-rose-600 dark:text-rose-400">
                Registration is closed for this programme.
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 max-w-4xl mx-auto pt-6">
              {[
                { label: "Start Date", val: formatSpecialDate(page.starts_on) },
                { label: "Deadline", val: formatSpecialDate(page.registration_deadline), highlight: true },
                { label: "Ending Date", val: formatSpecialDate(page.ends_on) },
                { label: "Duration", val: content.duration_label || "Cohort" },
                { label: "Audience", val: content.ages_label || `Ages ${ageMin} – ${ageMax}` }
              ].map(m => (
                <div key={m.label} className={`border p-4 rounded-xl transition-all ${m.highlight ? 'bg-rose-500/15 border-rose-500/30 text-rose-500 dark:text-rose-400' : 'bg-card border-border text-foreground'}`}>
                  <p className={`text-[9px] uppercase font-black tracking-widest ${m.highlight ? 'text-rose-500 dark:text-rose-400' : 'text-muted-foreground'}`}>{m.label}</p>
                  <p className={`text-xs sm:text-sm font-black mt-1 ${m.highlight ? 'animate-pulse' : ''}`}>{m.val}</p>
                </div>
              ))}
            </div>
          </div>
        </section>


        {/* Tracks Overview */}
        <section className="space-y-8 no-print">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-4xl font-black uppercase">{content.curriculum_heading || 'Curriculum'}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto">
              {content.curriculum_intro || ''}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {TRACKS.map(t => (
              <div key={t.id} className="bg-card border border-border p-6 rounded-2xl flex flex-col justify-between hover:border-primary/40 transition-all">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-3xl">{t.icon}</span>
                    <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-full uppercase tracking-wider">
                      {t.week}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-foreground uppercase">{t.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{t.desc}</p>

                  <div className="space-y-2 pt-2">
                    <p className="text-[9px] font-black text-muted-foreground uppercase tracking-wider">Core Topics Covered:</p>
                    <ul className="grid grid-cols-1 gap-1.5">
                      {t.topics.map(topic => (
                        <li key={topic} className="text-xs text-foreground/80 flex items-start gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full mt-1.5 shrink-0" />
                          <span>{topic}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Bonus Video Module */}
        {bonus.enabled && (
          <section className="bg-gradient-to-r from-amber-500/5 to-emerald-500/5 border border-amber-500/20 rounded-3xl p-6 sm:p-10 space-y-6 no-print">
            <div className="flex items-center gap-3">
              <span className="text-3xl">{bonus.icon}</span>
              <div>
                <p className="text-[9px] text-amber-600 dark:text-amber-400 uppercase font-black tracking-widest">{bonus.badge}</p>
                <h3 className="text-xl sm:text-2xl font-black uppercase text-foreground">{bonus.title}</h3>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-3xl">
              {bonus.desc}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              {bonus.items.map((b) => (
                <div key={b.label} className="bg-card/50 border border-border/50 p-4 rounded-xl">
                  <p className="text-xs font-black text-foreground">{b.label}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">{b.desc}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Schedule */}
        <section className="space-y-8 no-print">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-4xl font-black uppercase">{weeksHeading}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto">
              {weeksIntro}
            </p>
          </div>

          <div className="border border-border rounded-2xl overflow-hidden divide-y divide-border bg-card">
            {WEEKS.map(w => (
              <div key={w.num} className="p-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-start hover:bg-muted/30 transition-colors">
                <div className="space-y-1.5">
                  <span className="text-xs font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest">{w.num}</span>
                  <div className="text-[9px] font-black text-foreground/50 bg-muted border border-border w-fit px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    {w.tag}
                  </div>
                </div>
                <div className="md:col-span-3 space-y-1">
                  <h4 className="text-sm font-black text-foreground uppercase">{w.title}</h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">{w.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Outcomes */}
        <section className="space-y-8 no-print">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-4xl font-black uppercase">{outcomesHeading}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-xl mx-auto">
              {outcomesIntro}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {outcomes.map(o => (
              <div key={o.title} className="bg-card border border-border p-5 rounded-xl text-center space-y-2">
                <span className="text-3xl block">{o.icon}</span>
                <h4 className="text-xs font-black text-foreground uppercase tracking-wider">{o.title}</h4>
                <p className="text-[11px] text-muted-foreground leading-normal">{o.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* After cohort / matriculation path */}
        <section className="space-y-4 no-print rounded-3xl border border-primary/20 bg-primary/5 p-6 sm:p-8">
          <div className="text-center space-y-2 max-w-3xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-black uppercase">{nextPathHeading}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{nextPathIntro}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-4xl mx-auto pt-2">
            {[
              { title: 'Kids (~8–10)', path: 'Young Innovators → Teen Developers' },
              { title: 'Teens', path: 'Teen Developers → Web / AI / Design / Robotics' },
              { title: 'Adults & individuals', path: 'Foundations or specialist track by goal' },
            ].map((row) => (
              <div key={row.title} className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl text-center">
                <p className="text-[10px] font-black uppercase tracking-widest text-primary">{row.title}</p>
                <p className="text-xs font-bold text-foreground mt-2">{row.path}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
            <a
              href="/student-registration"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-primary text-white text-[10px] font-black uppercase tracking-widest hover:opacity-90"
            >
              Continue with term enrolment
            </a>
            {registrationOpen && (
              <a
                href="#register"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-border text-[10px] font-black uppercase tracking-widest hover:bg-muted"
              >
                Register for {page.title}
              </a>
            )}
          </div>
        </section>

        {/* Form + QR Code Grid */}
        <section id="register" className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start pt-8">
          {/* Form / Success Ticket Column */}
          {verifyingPayment ? (
            <div className="lg:col-span-2 flex items-center justify-center gap-3 py-16 text-muted-foreground bg-card border border-border rounded-2xl">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <p className="text-sm font-semibold">Checking your payment…</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8 lg:col-span-2">
              {ticket ?? (registrationOpen ? (
                <>
                  <h3 className="text-2xl font-bold text-foreground">{registerHeading}</h3>
                  <p className="mb-6 mt-1 text-sm text-muted-foreground">
                    It takes about two minutes.{page.registration_deadline ? ` Registration closes on ${formatSpecialDate(page.registration_deadline)}.` : ''}
                  </p>
                  {registerForm}
                </>
              ) : closed)}
            </div>
          )}

          {/* QR Code Scan Card */}
          <div className="bg-card border border-border p-6 rounded-2xl flex flex-col items-center justify-center text-center space-y-6 shadow-2xl h-full lg:sticky lg:top-24 overflow-hidden relative no-print">
            <style>{`
              @keyframes rillcodScan {
                0% { transform: translateY(0); opacity: 0.3; }
                50% { transform: translateY(160px); opacity: 0.9; }
                100% { transform: translateY(0); opacity: 0.3; }
              }
              .rillcod-scan-line {
                animation: rillcodScan 3s infinite ease-in-out;
              }
            `}</style>

            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-xl text-primary">📱</div>

            <div className="space-y-2">
              <h3 className="text-sm font-black uppercase text-foreground">Scan to Share or Open</h3>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed font-medium">
                Scan this barcode to instantly open this registration form on your phone or share it with others on WhatsApp.
              </p>
            </div>

            <div className="relative p-4 bg-white dark:bg-zinc-950 border-2 border-primary/30 rounded-2xl shadow-[0_0_30px_-5px_rgba(245,158,11,0.25)] flex items-center justify-center overflow-hidden w-72 h-72 select-none">
              {/* Target bracket corners */}
              <div className="absolute top-2.5 left-2.5 w-4.5 h-4.5 border-t-2 border-l-2 border-primary rounded-tl-md" />
              <div className="absolute top-2.5 right-2.5 w-4.5 h-4.5 border-t-2 border-r-2 border-primary rounded-tr-md" />
              <div className="absolute bottom-2.5 left-2.5 w-4.5 h-4.5 border-b-2 border-l-2 border-primary rounded-bl-md" />
              <div className="absolute bottom-2.5 right-2.5 w-4.5 h-4.5 border-b-2 border-r-2 border-primary rounded-br-md" />

              <div className="relative z-30 p-3 bg-white rounded-xl shadow-sm">
                <HdQrCode id="summer-school-page-qr-svg" value={appUrl} size={HD_QR_DISPLAY_PX} />
              </div>
            </div>

            <div className="flex gap-2 w-full">
              <button
                type="button"
                onClick={downloadQRCode}
                className="flex-1 py-3 bg-muted hover:bg-muted/80 border border-border text-foreground font-black text-[10px] uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
              >
                📥 Download
              </button>
              <button
                type="button"
                onClick={copyRegisterLink}
                className="flex-1 py-3 bg-primary text-primary-foreground hover:opacity-90 font-black text-[10px] uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
              >
                🔗 Copy Link
              </button>
            </div>

            <div className="text-[10px] text-muted-foreground font-mono select-all break-all w-full px-2 py-1 bg-background rounded border border-border">
              {appUrl}
            </div>
          </div>
        </section>
      </div>

      {showStickyCta && (
        <div className="fixed inset-x-0 bottom-0 z-50 border-t border-amber-500/30 bg-background/95 backdrop-blur-md shadow-[0_-8px_30px_rgba(0,0,0,0.25)] no-print pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="min-w-0 text-center sm:text-left">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 truncate">
                {page.title}
              </p>
              <p className="text-xs font-bold text-foreground">
                In-person {onsiteLabels.total}
                {' · '}Online {onlineLabels.total}
                {page.registration_deadline ? (
                  <span className="text-rose-600 dark:text-rose-400">
                    {' · '}Closes {formatSpecialDate(page.registration_deadline)}
                  </span>
                ) : null}
              </p>
            </div>
            <a
              href="#register"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-gradient-to-r from-amber-700 via-orange-700 to-orange-700 text-white text-[11px] font-black uppercase tracking-[0.18em] rounded-xl shadow-lg shadow-orange-500/20 hover:opacity-95 transition-all shrink-0"
            >
              Secure a seat
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
