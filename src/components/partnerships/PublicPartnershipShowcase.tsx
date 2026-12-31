'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { brandContact } from '@/config/brand';
import {
  AcademicCapIcon,
  CheckCircleIcon,
  ClipboardIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserGroupIcon,
} from '@/lib/icons';

function buildWhatsAppUrl(rawPhone: string, message: string): string {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  const target = digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

export function PublicPartnershipShowcase() {
  const [students, setStudents] = useState(120);
  const [fee, setFee] = useState(15000);
  const [schoolSharePct, setSchoolSharePct] = useState(30);
  const [copied, setCopied] = useState(false);

  const calc = useMemo(() => {
    const gross = students * fee;
    const schoolTerm = Math.round((gross * schoolSharePct) / 100);
    const schoolYear = schoolTerm * 3;
    return { gross, schoolTerm, schoolYear };
  }, [students, fee, schoolSharePct]);

  const handleCopyLink = () => {
    const url = typeof window !== 'undefined' ? window.location.href : `${brandContact.siteUrl}/partnership`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    toast.success('Partnership link copied — ready to share on WhatsApp!');
    setTimeout(() => setCopied(false), 2000);
  };

  const whatsappHref = buildWhatsAppUrl(
    brandContact.phoneShort || brandContact.phone,
    `Hello Rillcod Technologies, we would like to discuss a STEM & Coding School Partnership for our school (~${students} students).`,
  );

  return (
    <div className="space-y-12">
      {/* Executive Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-slate-950 via-teal-950 to-emerald-950 p-6 sm:p-10 text-white shadow-2xl">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-teal-400/15 blur-3xl" />

        <div className="relative z-10 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-1 text-[11px] font-black uppercase tracking-widest text-emerald-300">
              <SparklesIcon className="w-3.5 h-3.5" />
              Partner School STEM Programme · Nigeria
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-[1.1]">
              Turn Your School Into a Future-Ready{' '}
              <span className="text-emerald-300">Coding, Robotics &amp; AI</span> Innovation Hub
            </h1>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl">
              Zero upfront lab or staffing cost. Rillcod provides vetted STEM instructors, structured Basic 1–SS 3 curriculum,
              branded student access cards, CBT assessments, automated report cards, and transparent class-by-class billing — while
              your school earns a guaranteed revenue share every term.
            </p>

            <a
              href="#apply-partnership"
              className="flex min-h-16 w-full items-center justify-center gap-3 whitespace-nowrap rounded-2xl bg-emerald-400 px-4 text-lg font-black text-slate-950 shadow-xl shadow-emerald-500/40 ring-4 ring-emerald-300/25 transition-colors hover:bg-emerald-300 focus-visible:outline-none focus-visible:ring-white sm:w-fit sm:px-8 sm:text-xl"
            >
              Register your school
              <svg viewBox="0 0 20 20" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 4v12m-5-5 5 5 5-5" /></svg>
            </a>

            <div className="flex flex-wrap gap-2 text-[11px] font-bold text-emerald-100">
              {[
                'Basic 1–6 · JSS 1–3 · SS 1–3',
                'Trained Rillcod Instructors',
                'Automated CBT & Report Cards',
                'Flexible Revenue Share',
              ].map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1"
                >
                  <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-300" />
                  {pill}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 hover:bg-white/15 text-white px-5 py-3 text-xs font-black uppercase tracking-wider transition-colors"
              >
                Chat on WhatsApp
              </a>
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-transparent hover:bg-white/10 text-slate-200 px-4 py-3 text-xs font-bold transition-colors"
              >
                {copied ? <CheckCircleIcon className="w-4 h-4 text-emerald-300" /> : <ClipboardIcon className="w-4 h-4" />}
                {copied ? 'Link Copied' : 'Share Page'}
              </button>
            </div>
          </div>

          {/* Interactive School Revenue-Share Estimator Card */}
          <div className="lg:col-span-5 rounded-2xl border border-white/15 bg-white/[0.07] backdrop-blur-md p-5 space-y-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-300">
                Interactive School Estimator
              </p>
              <h2 className="text-base font-black text-white mt-0.5">
                See Your School&apos;s Potential Termly Share
              </h2>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-200">Participating Students</span>
                  <span className="text-emerald-300 font-black tabular-nums">{students} students</span>
                </div>
                <input
                  type="range"
                  aria-label="Participating students estimate"
                  min={20}
                  max={600}
                  step={10}
                  value={students}
                  onChange={(e) => setStudents(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                    Fee / Student (₦)
                  </label>
                  <select
                    aria-label="Termly fee per student"
                    value={fee}
                    onChange={(e) => setFee(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/20 bg-slate-900/90 px-3 py-2 text-xs font-black text-white"
                  >
                    {[10000, 12000, 15000, 18000, 20000, 25000].map((v) => (
                      <option key={v} value={v}>
                        ₦{v.toLocaleString('en-NG')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                    School Share (%)
                  </label>
                  <select
                    aria-label="School revenue share percentage"
                    value={schoolSharePct}
                    onChange={(e) => setSchoolSharePct(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/20 bg-slate-900/90 px-3 py-2 text-xs font-black text-white"
                  >
                    {[20, 25, 30, 35, 40].map((v) => (
                      <option key={v} value={v}>
                        {v}% to School
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 p-3 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">School Share / Term</p>
                <p className="text-xl font-black text-white tabular-nums mt-0.5">
                  ₦{calc.schoolTerm.toLocaleString('en-NG')}
                </p>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/15 p-3 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Annual (3 Terms)</p>
                <p className="text-xl font-black text-emerald-300 tabular-nums mt-0.5">
                  ₦{calc.schoolYear.toLocaleString('en-NG')}
                </p>
              </div>
            </div>
            <p className="text-[10px] text-slate-300 text-center">
              Illustrative estimate. Final terms &amp; pricing are tailored to your school in your official Proposal.
            </p>
          </div>
        </div>
      </section>

      {/* What Every Partner School Gets */}
      <section className="space-y-4">
        <div className="text-center max-w-2xl mx-auto">
          <p className="text-[11px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
            Built for Proprietors, Principals &amp; Teachers
          </p>
          <h2 className="text-2xl sm:text-3xl font-black text-foreground mt-1">
            Everything Needed to Run a World-Class STEM Programme
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: AcademicCapIcon,
              title: 'Structured Basic 1 – SS 3 Tracks',
              desc: 'Age-appropriate Young Innovators (Basic 1–6), Teen Developers (JSS 1–3), and Future Engineers (SS 1–3) covering Coding, Web, Python, Robotics & AI.',
            },
            {
              icon: UserGroupIcon,
              title: 'Vetted Instructors & Zero HR Stress',
              desc: 'Rillcod assigns trained instructors, lesson plans, and weekly practical projects so your existing staff are supported, not overloaded.',
            },
            {
              icon: DocumentTextIcon,
              title: '2-Page Exam Papers & Report Cards',
              desc: 'Automated CBT assessments, crisp 2-page printable exam papers, and branded termly STEM progress reports for every student.',
            },
            {
              icon: ShieldCheckIcon,
              title: 'Transparent Class-by-Class Billing',
              desc: 'Choose School-Collects (with class-grouped payment registers & manual receipt tracking) or Parent-Direct portal billing — zero reconciliation guesswork.',
            },
            {
              icon: SparklesIcon,
              title: 'Student Access Cards & Parent Portal',
              desc: 'Every learner gets a branded QR access card and parents can view progress reports, attendance, and projects from their phone.',
            },
            {
              icon: CheckCircleIcon,
              title: 'Demo Days & Certificates',
              desc: 'End-of-term innovation showcases that delight parents, boost school admissions, and award verifiable STEM certificates.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm hover:border-emerald-500/40 transition-colors space-y-2.5"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-black text-foreground">{item.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Simple 4-Step Launch Strip */}
      <section className="rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm">
        <p className="text-[11px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 text-center">
          Fast &amp; Transparent Onboarding
        </p>
        <h2 className="text-xl sm:text-2xl font-black text-foreground text-center mt-1 mb-6">
          From Inquiry to Live Classes in 4 Simple Steps
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { step: '01', title: 'Apply Online (2 mins)', desc: 'Submit your school details and estimated class roll below.' },
            { step: '02', title: 'Tailored Proposal', desc: 'Receive a clear programme proposal & revenue-share options within 24 hours.' },
            { step: '03', title: 'Digital MoU Signing', desc: 'Approve terms and sign your Memorandum of Understanding online.' },
            { step: '04', title: 'Launch in 7 Days', desc: 'We issue student access cards, assign instructors, and begin classes.' },
          ].map((s) => (
            <div key={s.step} className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1.5">
              <span className="inline-block text-xs font-black font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                STEP {s.step}
              </span>
              <h3 className="text-sm font-black text-foreground">{s.title}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
