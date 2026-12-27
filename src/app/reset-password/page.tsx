"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import Link from "next/link";
import { Lock, Mail, Eye, EyeOff, ArrowLeft, ArrowRight, Loader2, CheckCircle } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { withTimeoutOrThrow } from "@/lib/async-timeout";
import { validateDeliverableAuthEmail } from "@/lib/auth/email-deliverability";
import { isInAppEmail } from "@/lib/email/in-app-email";
import { ChildPassword } from "@/components/auth/ChildPassword";
import Image from "next/image";

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = useMemo(() => createClient(), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"email" | "checking" | "reset" | "invalid">(() =>
    searchParams?.get('recovery_error')
      ? 'invalid'
      : searchParams?.get('step') === 'reset'
        ? 'checking'
        : 'email',
  );
  const [done, setDone] = useState(false);
  // A link for a learner is opened by their parent, and never touches who is signed in here.
  const [childToken, setChildToken] = useState(() => searchParams?.get('child') ?? '');
  const need = (searchParams?.get('need') ?? '').split(',').filter(Boolean);
  const [learner, setLearner] = useState<{ sentTo?: string[]; teacher?: boolean } | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (searchParams?.get('recovery_error') || searchParams?.get('step') !== 'reset') return;

    let cancelled = false;
    void withTimeoutOrThrow(
      supabase.auth.getUser(),
      'The recovery link could not be verified. Request a new link.',
      12_000,
    ).then(({ data, error }) => {
      if (!cancelled) setStep(!error && data.user ? 'reset' : 'invalid');
    }).catch(() => {
      if (!cancelled) setStep('invalid');
    });
    return () => { cancelled = true; };
  }, [searchParams, supabase]);

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    const typed = email.trim();
    if (!typed.includes('@') || isInAppEmail(typed)) {
      setLoading(true);
      try {
        const res = await withTimeoutOrThrow(
          fetch('/api/auth/learner-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: typed }) }),
          'This is taking longer than expected. Please try again.',
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'It did not work just now. Please try again.');
        setLearner(data);
        setDone(true);
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'It did not work just now. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }
    const check = validateDeliverableAuthEmail(email, 'reset');
    if (!check.ok) {
      setActionError(check.message);
      toast.error(check.message);
      return;
    }
    setLoading(true);
    try {
      const { error } = await withTimeoutOrThrow(
        supabase.auth.resetPasswordForEmail(check.normalized, {
          redirectTo: `${window.location.origin}/auth/recovery`,
        }),
        'Sending the reset link is taking longer than expected. Please try again.',
      );
      if (error) {
        console.error('Password reset email request failed', error);
        throw new Error('We could not send the reset link just now. Please try again.');
      }
      toast.success("Reset link sent — check your inbox!");
      setDone(true);
    } catch (err: unknown) {
      console.error('Password reset email action failed', err);
      const message = err instanceof Error ? err.message : "We could not send the reset link. Please try again.";
      setActionError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    if (password !== confirm) { setActionError("Passwords do not match."); return; }
    if (password.length < 8) { setActionError("Password must be at least 8 characters."); return; }
    setLoading(true);
    try {
      const { error } = await withTimeoutOrThrow(
        supabase.auth.updateUser({ password }),
        'Updating the password is taking longer than expected. Please try again.',
      );
      if (error) {
        console.error('Password update failed', error);
        const expired = /session|expired|token/i.test(error.message);
        throw new Error(expired
          ? 'This reset link is no longer valid. Request a new reset link and try again.'
          : 'We could not update the password just now. Please try again.');
      }
      await supabase.auth.signOut({ scope: 'global' }).catch(() => null);
      toast.success("Password updated. Sign in with your new password.");
      router.replace('/login?password_reset=1');
    } catch (err: unknown) {
      console.error('Password update action failed', err);
      const message = err instanceof Error ? err.message : "We could not update the password. Please try again.";
      setActionError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4 py-12 relative overflow-hidden public-page-root overflow-x-clip">
      {/* Background orbs */}
      <div className="absolute top-[-15%] right-[-10%] w-[45%] h-[45%] bg-primary/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-15%] left-[-10%] w-[40%] h-[40%] bg-brand-red-600/10 rounded-full blur-[140px] pointer-events-none" />

      <div className="w-full max-w-md relative z-10">

        {/* Logo */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-3 group justify-center mb-4">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center dark:bg-white dark:shadow-md dark:border dark:border-white/20 group-hover:shadow-xl transition-all">
              <Image src="/images/logo.png" alt="Rillcod Technologies" width={56} height={56} className="object-contain w-[85%] h-[85%]" priority />
            </div>
            <div className="text-left leading-tight">
              <span className="text-2xl font-bold tracking-tight block text-foreground">
                RILLCOD<span className="not-italic text-brand-red-600">.</span>
              </span>
              <span className="text-xs font-medium text-muted-foreground block mt-0.5 uppercase tracking-widest">Technologies</span>
            </div>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground mt-4">
            {childToken ? "New password for your child" : step === "email" ? "Reset password" : step === 'invalid' ? 'Request a new link' : "Set new password"}
          </h1>
          <p className="text-muted-foreground text-sm mt-1.5">
            {childToken ? "Choose it here, then sign in" : step === "email"
              ? "Type your email. Learners, type your username or card code."
              : step === 'invalid'
                ? 'This recovery link is invalid or has expired.'
              : "Choose a strong new password for your account"}
          </p>
        </div>

        {/* Card */}
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-6 sm:p-8 shadow-xl">

          {actionError && (
            <div role="alert" className="mb-4 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive">
              {actionError}
            </div>
          )}

          {childToken && <ChildPassword token={childToken} need={need} onAgain={() => { setChildToken(''); setStep('email'); }} />}

          {step === 'checking' && (
            <div role="status" aria-live="polite" className="py-10 text-center">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-primary" />
              <p className="mt-3 text-sm font-bold text-foreground">Verifying your secure link…</p>
            </div>
          )}

          {step === 'invalid' && (
            <div className="py-4 text-center">
              <p className="text-sm leading-6 text-muted-foreground">For your security, recovery links work once and expire. Request another link to continue.</p>
              <button onClick={() => { setStep('email'); setActionError(''); }} className="mt-5 min-h-11 w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground">
                Request a new reset link
              </button>
            </div>
          )}

          {/* ── STEP: EMAIL ── */}
          {step === "email" && !done && !childToken && (
            <form onSubmit={handleSendLink} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5" htmlFor="reset-login">Email, username or card code</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    id="reset-login" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="you@gmail.com or ada123"
                    className="w-full pl-10 pr-4 py-3 bg-background border border-border rounded-xl text-foreground text-base sm:text-sm placeholder:text-muted-foreground focus:outline-none focus:border-brand-red-600 focus:ring-2 focus:ring-brand-red-600/20 transition-all" />
                </div>
              </div>

              <button type="submit" disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3.5 bg-primary hover:bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 transition-all disabled:opacity-50 min-h-11">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                {loading ? 'Sending…' : 'Send Reset Link'}
              </button>
            </form>
          )}

          {/* ── STEP: EMAIL SENT ── */}
          {step === "email" && done && learner && (
            <div className="space-y-3 py-2 text-center" role="status">
              <p className="text-lg font-bold text-foreground">{learner.teacher ? 'Your class teacher has been told' : 'We sent it to your parent'}</p>
              {learner.teacher ? (
                <>
                  <p className="text-sm text-muted-foreground">We have no parent email for you, so your teacher will give you a new password. Your old one still works if you remember it.</p>
                  <p className="text-sm text-muted-foreground">If your parent is with you and you have your card, they can join now. Next time the link will go to them.</p>
                  <Link href="/result-check" className="flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-bold text-foreground">Use your card</Link>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Ask them to open the email at <b className="break-all text-foreground">{learner.sentTo?.join(' and ')}</b> and choose a new password. The link works for one hour.</p>
              )}
              <button type="button" onClick={() => { setDone(false); setLearner(null); setEmail(''); }} className="min-h-11 text-sm font-semibold text-primary">Try another login</button>
            </div>
          )}
          {step === "email" && done && !learner && (
            <div className="text-center py-4">
              <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <CheckCircle className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="font-bold text-foreground">Check your inbox!</p>
              <p className="text-muted-foreground text-sm mt-2 leading-relaxed">
                We sent a password reset link to <strong className="text-foreground">{email}</strong>.
                Click the link to set a new password.
              </p>
              <button onClick={() => { setDone(false); setEmail(''); }}
                className="mt-5 text-sm text-primary hover:text-primary/80 transition-colors font-semibold">
                Try a different email
              </button>
            </div>
          )}

          {/* ── STEP: NEW PASSWORD ── */}
          {step === "reset" && (
            <form onSubmit={handleReset} className="space-y-4">
              {[
                { label: 'New Password', val: password, set: setPassword },
                { label: 'Confirm Password', val: confirm, set: setConfirm },
              ].map((f, idx) => (
                <div key={f.label}>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">{f.label}</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                      type={showPw ? "text" : "password"} required
                      value={f.val} onChange={e => f.set(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-10 py-3 bg-background border border-border rounded-xl text-foreground text-sm placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand-red-600 focus:ring-2 focus:ring-brand-red-600/20 transition-all" />
                    {idx === 0 && (
                      <button type="button" onClick={() => setShowPw(v => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                        {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {confirm && password && (
                <div className={`flex items-center gap-2 text-sm font-semibold ${password === confirm ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {password === confirm
                    ? <><CheckCircle className="w-4 h-4" /> Passwords match</>
                    : <>✗ Passwords do not match</>}
                </div>
              )}

              <button type="submit" disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3.5 bg-primary hover:bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 transition-all disabled:opacity-50 min-h-11">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                {loading ? 'Updating…' : 'Update Password'}
              </button>
            </form>
          )}

          {/* Footer */}
          <div className="flex items-center justify-center mt-5">
            <Link href="/login" className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" />}>
      <ResetPasswordContent />
    </Suspense>
  );
}
