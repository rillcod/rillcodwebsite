'use client';

import { useState, useEffect, useRef } from 'react';
import { suggestEmailFix } from '@/lib/email-typo';
import { PortalAccessBar } from './PortalAccessBar';
import type { ParentClaimLinkedResult } from '@/lib/parent-claim/linked-result';
import { formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { isValidParentPhone, isValidParentName, isValidParentRelationship } from '@/lib/parents/contact';
import { fetchActionJson, withTimeoutOrThrow } from '@/lib/async-timeout';

const RESEND_COOLDOWN = 30; // seconds before a code can be resent

// The form is handed to Google and must survive the OAuth round-trip. Session
// storage (not local) so it dies with the tab and never outlives the claim.
const GOOGLE_CLAIM_STASH = 'rc:parent-claim:google';
const VERIFIED_PARENT_STASH = 'rc:parent-claim:verified-profile';

// Verification is on by default. Frictionless intake only works when BOTH
// NEXT_PUBLIC_PARENT_CLAIM_SKIP_OTP=true (UI) and PARENT_CLAIM_ALLOW_SKIP_OTP=true (server).
const SKIP_OTP = process.env.NEXT_PUBLIC_PARENT_CLAIM_SKIP_OTP === 'true';

type Step = 'cta' | 'form' | 'otp' | 'done';
type ClaimCompletionResponse = {
  error: string;
  childName?: string | null;
  accountCreated?: boolean;
  siblingsLinked?: number;
  siblingNames?: string[];
  credentials?: ParentClaimLinkedResult['credentials'];
  enrichment?: { genderRecorded?: boolean; ageRecorded?: boolean; dobRecorded?: boolean; whatsappOptInSet?: boolean } | null;
};

type ClaimPreviewState = {
  found: boolean;
  error?: string;
  student?: {
    displayName: string;
    schoolName: string | null;
    classLabel: string | null;
    hasSchool: boolean;
  };
  recordGaps?: { needsGender?: boolean; needsAge?: boolean };
  alreadyLinkedToOtherParent?: boolean;
  loggedInParent?: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    alreadyLinkedToChild: boolean;
  } | null;
};

function claimRequestError(error: unknown): string {
  if (error instanceof Error && /taking longer than expected/i.test(error.message)) return error.message;
  return 'We could not connect. Check your connection and try again.';
}

function otpDeliveryHint(sentVia: { email: boolean; whatsapp: boolean } | null): string {
  if (!sentVia) return 'Check your email for a 6-digit code.';
  if (sentVia.email && sentVia.whatsapp) return 'We sent a 6-digit code to your email and WhatsApp.';
  if (sentVia.email) return 'We sent a 6-digit code to your email — check your inbox (and spam folder).';
  return 'We sent a 6-digit code via WhatsApp.';
}

function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalised = path.startsWith('/') ? path : `/${path}`;
  if (typeof window !== 'undefined') return `${window.location.origin}${normalised}`;
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '');
  return `${base}${normalised}`;
}

function CopyLinkRow({ label, url, accent = 'text-foreground' }: { label: string; url: string; accent?: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  return (
    <div className="rounded-lg border border-border bg-background p-3 space-y-2">
      <p className={`text-[10px] font-black uppercase tracking-widest ${accent}`}>{label}</p>
      <div className="flex items-start gap-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className="flex-1 break-all text-xs font-mono text-primary underline underline-offset-2">
          {url}
        </a>
        <button
          type="button"
          onClick={() => {
            setCopyError(false);
            void navigator.clipboard.writeText(url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }).catch(() => setCopyError(true));
          }}
          className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {copyError && <p className="text-xs text-rose-600 dark:text-rose-400">Could not copy automatically. Select the link and copy it manually.</p>}
    </div>
  );
}

// Self-service parent link on result-check. Student number identifies the child; parent
// enters their details once → email code → child linked automatically + login details sent.
export default function ParentClaim({
  code,
  recordGaps,
  initialPhone = '',
  autoOpen = true,
  onLinked,
  onClaimAnotherSibling,
}: {
  code: string;
  recordGaps?: { needsGender?: boolean; needsAge?: boolean };
  /** Optional phone captured during class intake — pre-fills so parent can confirm/verify. */
  initialPhone?: string;
  /** When true (default), open the details form immediately — no extra “Set up” tap. */
  autoOpen?: boolean;
  onLinked?: (result: ParentClaimLinkedResult) => void;
  /** Optional callback to claim another sibling's RC code right after completion. */
  onClaimAnotherSibling?: () => void;
}) {
  const [step, setStep] = useState<Step>(autoOpen ? 'form' : 'cta');
  const [form, setForm] = useState({
    fullName: '', email: '', phone: initialPhone, relationship: 'Guardian',
    childGender: '' as '' | 'male' | 'female', childAge: '', childDob: '', whatsappOptIn: true,
  });
  const [previewState, setPreviewState] = useState<ClaimPreviewState | null>(null);
  const [forceManualForm, setForceManualForm] = useState(false);
  /** null until the number has been checked against what we already hold. */
  const [numberCheck, setNumberCheck] = useState<null | 'onfile' | 'new'>(null);
  const [claimId, setClaimId] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const googleReturnHandled = useRef(false);
  const [otp, setOtp] = useState('');
  const [sentVia, setSentVia] = useState<{ email: boolean; whatsapp: boolean } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    childName: string | null;
    accountCreated: boolean;
    siblingsLinked: number;
    siblingNames?: string[];
    credentials?: {
      email?: boolean;
      whatsapp?: boolean;
      parentPasswordSent?: boolean;
      studentPasswordSent?: boolean;
      parentEmail?: string;
      studentEmail?: string;
      parentLoginUrl?: string;
      studentLoginUrl?: string;
    } | null;
    genderRecorded?: boolean;
    enrichment?: { genderRecorded?: boolean; ageRecorded?: boolean; dobRecorded?: boolean; whatsappOptInSet?: boolean } | null;
  } | null>(null);

  // Restore verified parent contact from sessionStorage when claiming Sibling #2/#3 in the same tab,
  // and fetch card preview + signed-in parent session status.
  useEffect(() => {
    try {
      const savedRaw = window.sessionStorage.getItem(VERIFIED_PARENT_STASH);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw) as { fullName?: string; email?: string; phone?: string; relationship?: string };
        setForm((prev) => ({
          ...prev,
          fullName: prev.fullName || saved.fullName || '',
          email: prev.email || saved.email || '',
          phone: prev.phone || saved.phone || initialPhone || '',
          relationship: saved.relationship || prev.relationship || 'Guardian',
        }));
      }
    } catch {
      /* ignore sessionStorage restrictions */
    }

    let cancelled = false;
    fetch(`/api/parent-claim/session-link?code=${encodeURIComponent(code)}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as ClaimPreviewState | null;
        if (cancelled || !json) return;
        setPreviewState(json);
        if (json.loggedInParent) {
          setForm((prev) => ({
            ...prev,
            fullName: prev.fullName || json.loggedInParent?.fullName || '',
            email: prev.email || json.loggedInParent?.email || '',
            phone: prev.phone || json.loggedInParent?.phone || initialPhone || '',
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [code, initialPhone]);

  // Resend cooldown ticker.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Bring the details form into view as soon as the gate appears.
  useEffect(() => {
    if (step !== 'form') return;
    const el = document.getElementById('parent-claim-form');
    if (!el) return;
    const t = window.setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [step, code]);

  // Seamless: auto-verify as soon as all 6 digits are in — no extra tap.
  useEffect(() => {
    if (step === 'otp' && otp.length === 6 && !loading) void verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, step]);

  // Returning from Google. Runs once: the query params and the stash are both
  // cleared immediately so a refresh cannot replay the claim.
  useEffect(() => {
    if (googleReturnHandled.current) return;
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const googleError = params.get('google_error');
    const googleVerified = params.get('google') === 'verified';
    if (!googleError && !googleVerified) return;

    googleReturnHandled.current = true;

    const clearQuery = () => {
      params.delete('google');
      params.delete('google_error');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    };

    if (googleError) {
      console.warn('[parent-claim] Google verification did not complete:', googleError);
      setError('Google verification did not complete. Please try again or use the emailed code.');
      clearQuery();
      return;
    }

    let stashed: { code?: string; form?: typeof form } | null = null;
    try {
      const raw = window.sessionStorage.getItem(GOOGLE_CLAIM_STASH);
      stashed = raw ? JSON.parse(raw) : null;
    } catch { stashed = null; }
    window.sessionStorage.removeItem(GOOGLE_CLAIM_STASH);
    clearQuery();

    // Guard against a stash left over from a different child's card.
    if (!stashed?.form || (stashed.code && stashed.code !== code)) {
      setError('Your details were not carried over. Please re-enter them and try again.');
      return;
    }

    setForm(stashed.form);
    setNumberCheck('new');
    setStep('form');
    void completeWithGoogle(stashed.form);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const emailFix = suggestEmailFix(form.email);
  const field = 'w-full min-h-12 px-4 py-3 bg-background border border-border rounded-xl text-base sm:text-sm text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition-colors touch-manipulation';
  const box = 'bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-4';

  function applyDone(j: {
    childName?: string | null;
    accountCreated?: boolean;
    siblingsLinked?: number;
    siblingNames?: string[];
    credentials?: ParentClaimLinkedResult['credentials'];
    enrichment?: { genderRecorded?: boolean; ageRecorded?: boolean; dobRecorded?: boolean; whatsappOptInSet?: boolean } | null;
  }) {
    try {
      window.sessionStorage.setItem(
        VERIFIED_PARENT_STASH,
        JSON.stringify({
          fullName: form.fullName,
          email: j.credentials?.parentEmail || form.email,
          phone: form.phone,
          relationship: form.relationship,
        }),
      );
    } catch {
      /* ignore sessionStorage restrictions */
    }
    const result: ParentClaimLinkedResult = {
      childName: j.childName ?? null,
      accountCreated: !!j.accountCreated,
      siblingsLinked: j.siblingsLinked ?? 0,
      siblingNames: j.siblingNames ?? [],
      credentials: j.credentials ?? null,
    };
    if (onLinked) {
      // Unlock the report immediately — no intermediate "done" screen when gated.
      onLinked(result);
      return;
    }
    setDone({
      ...result,
      genderRecorded: !!j.enrichment?.genderRecorded,
      enrichment: j.enrichment ?? null,
    });
    setStep('done');
  }

  async function linkAsLoggedInParent() {
    setError(null);
    setLoading(true);
    try {
      const { response, data } = await fetchActionJson<ClaimCompletionResponse>('/api/parent-claim/session-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          relationship: form.relationship,
          phone: form.phone || undefined,
          childGender: form.childGender || undefined,
          childAge: form.childAge || undefined,
          childDob: form.childDob || undefined,
          whatsappOptIn: form.whatsappOptIn,
        }),
      });
      if (!response.ok) {
        setError(response.status < 500 && data.error ? data.error : 'Could not link your child right now. Please try again.');
        return;
      }
      applyDone(data);
    } catch (err) {
      setError(claimRequestError(err));
    } finally {
      setLoading(false);
    }
  }

  async function checkNumber() {
    if (loading || !isValidParentPhone(form.phone)) return;
    setError(null); setLoading(true);
    try {
      const { response, data } = await fetchActionJson<ClaimCompletionResponse & { linked?: boolean; onFile?: boolean }>('/api/parent-claim/number', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, phone: form.phone }),
      });
      if (!response.ok && response.status < 500) {
        setError(data.error || 'Please check the number and try again.');
        return;
      }
      if (data.linked) applyDone(data);
      else setNumberCheck(data.onFile ? 'onfile' : 'new');
    } catch (err) { setError(claimRequestError(err)); }
    finally { setLoading(false); }
  }

  async function sendCode(): Promise<boolean> {
    const { response, data } = await fetchActionJson<{
      error: string;
      claimId: string;
      sentVia: { email: boolean; whatsapp: boolean };
    }>('/api/parent-claim/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, ...form }),
    });
    if (!response.ok) {
      setError(response.status < 500 && data.error ? data.error : 'Could not send the verification code. Please try again.');
      return false;
    }
    if (!data.claimId) {
      setError('Verification could not start. Please try again.');
      return false;
    }
    setClaimId(data.claimId); setSentVia(data.sentVia || null); setCooldown(RESEND_COOLDOWN);
    return true;
  }

  async function resend() {
    if (cooldown > 0) return;
    setError(null); setLoading(true);
    try { await sendCode(); } catch (err) { setError(claimRequestError(err)); }
    finally { setLoading(false); }
  }

  async function startOrSubmit() {
    setError(null); setLoading(true);
    try {
      if (SKIP_OTP) {
        const { response, data } = await fetchActionJson<ClaimCompletionResponse>('/api/parent-claim/intake', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, ...form }),
        });
        if (!response.ok) {
          setError(response.status < 500 && data.error ? data.error : 'Could not finish setting up access. Please try again.');
          return;
        }
        applyDone(data);
      } else {
        if (await sendCode()) setStep('otp');
      }
    } catch (err) { setError(claimRequestError(err)); }
    finally { setLoading(false); }
  }

  async function verify() {
    setError(null); setLoading(true);
    try {
      const { response, data } = await fetchActionJson<ClaimCompletionResponse>('/api/parent-claim/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimId, otp }),
      });
      if (!response.ok) {
        setError(response.status < 500 && data.error ? data.error : 'Verification could not finish. Please try again.');
        return;
      }
      applyDone(data);
    } catch (err) { setError(claimRequestError(err)); }
    finally { setLoading(false); }
  }

  /**
   * Google as an alternative to the emailed code. It proves the same thing the
   * OTP does — that this person controls the email — but cannot be intercepted,
   * forwarded or guessed. Every other field stays required; Google supplies only
   * the email (and a fallback name), never the phone or relationship.
   */
  async function continueWithGoogle() {
    setError(null); setGoogleLoading(true);
    try {
      const { createClient } = await import('@/lib/supabase/client');
      const supabase = createClient();
      // Survive the round-trip. The email is intentionally NOT stashed — the
      // server reads it from the Google session, so a tampered stash cannot
      // redirect the claim to another address.
      window.sessionStorage.setItem(GOOGLE_CLAIM_STASH, JSON.stringify({ code, form }));
      const callback = new URL('/auth/callback', window.location.origin);
      callback.searchParams.set('flow', 'claim');
      callback.searchParams.set('claim_code', code);
      const { error: oauthError } = await withTimeoutOrThrow(
        supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: callback.toString(), queryParams: { prompt: 'select_account' } },
        }),
        'Google is taking longer than expected. Please try again or use the emailed code.',
      );
      if (oauthError) throw oauthError;
    } catch (err) {
      console.warn('[parent-claim] Google sign-in failed:', err);
      setError('Google sign-in could not start. Please try again or use the emailed code.');
      setGoogleLoading(false);
    }
  }

  async function completeWithGoogle(stashed: typeof form) {
    setError(null); setLoading(true);
    try {
      const { response, data } = await fetchActionJson<ClaimCompletionResponse>('/api/parent-claim/google/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // No email field — the server takes it from the verified Google session.
        body: JSON.stringify({ code, ...stashed, email: undefined }),
      });
      if (!response.ok) {
        setError(response.status < 500 && data.error ? data.error : 'Could not finish linking with Google. Try the emailed code instead.');
        return;
      }
      applyDone(data);
    } catch (err) { setError(claimRequestError(err)); }
    finally { setLoading(false); }
  }

  const genderRequired = Boolean(recordGaps?.needsGender || previewState?.recordGaps?.needsGender);
  const ageRequired = Boolean(recordGaps?.needsAge || previewState?.recordGaps?.needsAge);
  const sessionParent = !forceManualForm ? previewState?.loggedInParent ?? null : null;
  const sessionFormValid = Boolean(sessionParent)
    && isValidParentRelationship(form.relationship)
    && (!genderRequired || Boolean(form.childGender))
    && (!ageRequired || Boolean(form.childAge && parseInt(form.childAge, 10) >= 3));
  // Google supplies the email itself, so that one field is the only difference
  // between the two paths — everything the child's record needs is still required.
  const googleFormValid = isValidParentName(form.fullName)
    && isValidParentPhone(form.phone)
    && isValidParentRelationship(form.relationship)
    && (!genderRequired || form.childGender)
    && (!ageRequired || (form.childAge && parseInt(form.childAge, 10) >= 3));
  const formValid = googleFormValid && !!form.email.trim();

  if (step === 'done' && done) {
    const creds = done.credentials;
    const deliveryNote = creds?.email || creds?.whatsapp
      ? `Login details sent${creds.email && creds.whatsapp ? ' by email and WhatsApp' : creds.email ? ' by email' : ' via WhatsApp'}.`
      : 'Use the saved links below anytime to view results or open your family portal.';
    const resultCheckUrl = absoluteUrl(`/result-check/${encodeURIComponent(code)}`);
    const parentLoginUrl = absoluteUrl(
      creds?.parentLoginUrl ?? `/login?type=parent&email=${encodeURIComponent(form.email)}`,
    );
    const studentLoginUrl = creds?.studentLoginUrl
      ? absoluteUrl(creds.studentLoginUrl)
      : creds?.studentEmail
        ? absoluteUrl(`/login?type=student&email=${encodeURIComponent(creds.studentEmail)}`)
        : null;

    return (
      <div className={box}>
        <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
          ✓ Done{done.childName ? ` — ${done.childName} is linked to your account` : ' — your child is linked to your account'}.
        </p>
        {done.accountCreated && (
          <p className="text-xs text-foreground">
            Your parent portal account is ready. Login details were sent to your email{form.phone ? ' and phone' : ''}.
          </p>
        )}
        {!done.accountCreated && (
          <p className="text-xs text-foreground">Your family parent account is now linked to this child.</p>
        )}
        {done.siblingsLinked > 0 && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            ✓ Family sync: we also linked {done.siblingsLinked} sibling{done.siblingsLinked !== 1 ? 's' : ''}
            {done.siblingNames && done.siblingNames.length > 0 ? ` (${done.siblingNames.join(', ')})` : ''} on record with your contact.
          </div>
        )}

        {(done.enrichment?.genderRecorded || done.enrichment?.ageRecorded || done.enrichment?.dobRecorded) && (
          <p className="text-xs text-muted-foreground">
            {[
              done.enrichment.genderRecorded && 'Gender',
              done.enrichment.dobRecorded && 'Date of birth',
              done.enrichment.ageRecorded && 'Age',
            ].filter(Boolean).join(', ')} saved to your child&apos;s school record — thank you.
          </p>
        )}

        {onClaimAnotherSibling && (
          <button
            type="button"
            onClick={onClaimAnotherSibling}
            className="w-full rounded-xl border-2 border-primary/40 bg-primary/10 px-4 py-3 text-xs font-black uppercase tracking-wider text-primary hover:bg-primary/15 transition-colors"
          >
            + Link Another Child / Sibling (Enter Next RC Code)
          </button>
        )}

        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">Save these links</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Bookmark or copy — use the result link anytime with RC number <span className="font-mono font-bold text-foreground">{formatAccessCardCodeDisplay(code)}</span>.
            </p>
          </div>
          <CopyLinkRow label="View results anytime" url={resultCheckUrl} accent="text-primary" />
          <CopyLinkRow label="Parent portal login" url={parentLoginUrl} accent="text-emerald-600 dark:text-emerald-400" />
          {studentLoginUrl && (
            <CopyLinkRow label="Student portal login" url={studentLoginUrl} accent="text-violet-600 dark:text-violet-400" />
          )}
        </div>

        <div className="rounded-xl border border-border bg-background p-4 space-y-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Your portal access</p>
          <p className="text-xs text-muted-foreground">{deliveryNote}</p>

          {creds?.parentEmail && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Parent portal</p>
              <p className="text-xs font-mono text-foreground mt-1">{creds.parentEmail}</p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {creds.parentPasswordSent
                  ? 'Temporary password included in your email.'
                  : 'Use your existing password or reset at login.'}
              </p>
            </div>
          )}

          {creds?.studentEmail && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">Student portal</p>
              <p className="text-xs font-mono text-foreground mt-1">{creds.studentEmail}</p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {creds.studentPasswordSent
                  ? 'Temporary password included in your email.'
                  : 'Your child should use their existing password or reset at login.'}
              </p>
            </div>
          )}

        </div>

        {(creds?.parentPasswordSent || creds?.studentPasswordSent) && (
          <p className="text-[10px] text-muted-foreground text-center">
            Temporary passwords were included in your email — open the links above or use the buttons below.
          </p>
        )}

        <PortalAccessBar
          scanCode={code}
          access={{
            parentLoginUrl,
            studentLoginUrl,
            parentEmail: creds?.parentEmail ?? form.email,
            studentEmail: creds?.studentEmail,
          }}
          parentEmailForResend={form.email}
          showResend
        />
      </div>
    );
  }

  if (step === 'cta') {
    return (
      <div className="rc-panel space-y-5 rounded-[1.5rem] p-5 sm:p-7">
        <div className="space-y-2 text-center sm:text-left">
          <p className="rc-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            One-time parent setup
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {SKIP_OTP
              ? 'Enter your details once — your child is linked automatically and login details are sent to your email. Next time you only need the student number.'
              : 'Enter your details once — we email you a quick code to verify you. Your child is linked automatically and login details are sent right after. Next time you only need the student number or log in.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setError(null); setStep('form'); }}
          className="rc-cta rc-cta-pulse flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-4 text-sm font-bold tracking-wide sm:text-base"
        >
          Set up my parent account
        </button>
        <p className="text-center text-[11px] text-muted-foreground">
          One time only · Your class teacher does not need to do this for you
        </p>
      </div>
    );
  }

  if (step === 'otp') {
    return (
      <div className={box}>
        <p className="text-sm font-black text-foreground">Enter your code</p>
        <p className="text-xs text-muted-foreground">
          {otpDeliveryHint(sentVia)} Enter it below — your child will be linked automatically and login details sent when verified.
        </p>
        {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-bold">{error}</p>}
        <input autoFocus className={`${field} tracking-[0.5em] text-center text-xl font-black`} inputMode="numeric" autoComplete="one-time-code" enterKeyHint="done" maxLength={6}
          placeholder="••••••" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <div className="flex gap-2">
          <button onClick={() => setStep('form')} className="px-4 py-2.5 border border-border rounded-xl text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground">Back</button>
          <button onClick={verify} disabled={loading || otp.length !== 6}
            className="rc-cta flex-1 rounded-xl px-6 py-3 text-sm font-bold tracking-wide disabled:opacity-50">
            {loading ? 'Verifying…' : 'Verify & link'}
          </button>
        </div>
        <button onClick={resend} disabled={loading || cooldown > 0}
          className="text-[11px] font-bold text-primary hover:text-primary/80 disabled:text-muted-foreground disabled:cursor-default transition-colors">
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Didn’t get it? Resend code'}
        </button>
      </div>
    );
  }

  // step === 'form' — fast-track when signed in as a parent
  if (sessionParent) {
    if (sessionParent.alreadyLinkedToChild) {
      return (
        <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
          <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
            ✓ Already linked to your family account ({sessionParent.email})
          </p>
          <p className="text-xs text-muted-foreground">
            {previewState?.student?.displayName ?? 'This learner'} is already connected to your parent portal.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/result-check/${encodeURIComponent(code)}`}
              className="rc-cta inline-flex min-h-11 items-center justify-center rounded-xl px-5 py-2.5 text-xs font-bold"
            >
              Open Result Card →
            </a>
            {onClaimAnotherSibling && (
              <button
                type="button"
                onClick={onClaimAnotherSibling}
                className="min-h-11 rounded-xl border border-border bg-background px-4 py-2.5 text-xs font-bold text-foreground hover:bg-muted"
              >
                + Link Another Sibling
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            Instant Family Link · {formatAccessCardCodeDisplay(code) || code}
          </p>
          <p className="text-sm font-black text-foreground">
            Link {previewState?.student?.displayName || 'this child'} to {sessionParent.fullName}
          </p>
          <p className="text-xs text-muted-foreground">
            Signed in as <span className="font-mono font-semibold text-foreground">{sessionParent.email}</span> — no verification code needed.
          </p>
        </div>

        {previewState?.alreadyLinkedToOtherParent && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            This child is already linked to another parent account. Contact your school to add you as an additional guardian.
          </div>
        )}

        {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-bold">{error}</p>}

        <select
          className={field}
          value={form.relationship}
          onChange={e => setForm(f => ({ ...f, relationship: e.target.value }))}
          aria-label="Relationship to child"
        >
          {['Guardian', 'Father', 'Mother', 'Other'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>

        {!sessionParent.phone && (
          <input
            className={field}
            type="tel"
            placeholder="Your phone / WhatsApp (optional)"
            value={form.phone}
            onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
          />
        )}

        {genderRequired && (
          <div>
            <select
              className={field}
              value={form.childGender}
              onChange={e => setForm(f => ({ ...f, childGender: e.target.value as '' | 'male' | 'female' }))}
            >
              <option value="">Child&apos;s gender (required) *</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
        )}

        {ageRequired && (
          <div className="space-y-2">
            <input
              className={field}
              type="number"
              min={3}
              max={25}
              placeholder="Child's age (required for records) *"
              value={form.childAge}
              onChange={e => setForm(f => ({ ...f, childAge: e.target.value.replace(/\D/g, '').slice(0, 2) }))}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => void linkAsLoggedInParent()}
          disabled={loading || !sessionFormValid || Boolean(previewState?.alreadyLinkedToOtherParent)}
          className="rc-cta w-full rounded-2xl px-6 py-4 text-sm sm:text-base font-bold tracking-wide shadow-lg disabled:opacity-50"
        >
          {loading ? 'Linking to your family account…' : 'Link to My Family Account →'}
        </button>

        <button
          type="button"
          onClick={() => setForceManualForm(true)}
          className="w-full text-center text-[11px] font-bold text-muted-foreground hover:text-foreground underline"
        >
          Use a different parent email instead
        </button>
      </div>
    );
  }

  // step === 'form': the phone number first. A parent we already know is asked nothing more.
  if (!numberCheck) {
    return (
      <form
        id="parent-claim-form"
        className={`${box} scroll-mt-24`}
        onSubmit={e => { e.preventDefault(); void checkNumber(); }}
      >
        <div className="space-y-1">
          <p className="text-base font-black text-foreground">Parent details, one time only</p>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Start with your phone number. If we already have your details, the result opens straight away.
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 font-bold">{error}</p>}
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-foreground">Your phone number (WhatsApp)</span>
            <input autoFocus className={field} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" placeholder="0803 123 4567" value={form.phone}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
        </label>
        <button
          type="submit"
          disabled={loading || !isValidParentPhone(form.phone)}
          className="rc-cta w-full min-h-12 rounded-2xl px-6 py-4 text-sm sm:text-base font-bold tracking-wide shadow-lg disabled:opacity-50 touch-manipulation"
        >
          {loading ? 'Checking…' : 'Continue'}
        </button>
      </form>
    );
  }

  return (
    <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
      <div className="space-y-1">
        <p className="text-base font-black text-foreground">
          {numberCheck === 'onfile' ? 'Thank you, your number is confirmed' : 'Tell us who you are'}
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Add your name and email to finish. We will not ask again.
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-2.5">
        <span className="text-sm font-bold text-foreground">{numberCheck === 'onfile' ? '✓ ' : ''}{form.phone}</span>
        <button type="button" onClick={() => { setError(null); setNumberCheck(null); }} className="min-h-9 text-xs font-bold text-primary">Change</button>
      </div>
      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 font-bold">{error}</p>}
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-foreground">Your full name</span>
        <input autoFocus className={field} autoComplete="name" enterKeyHint="next" value={form.fullName}
          onChange={e => setForm(f => ({ ...f, fullName: e.target.value }))} />
      </label>
      <div>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-foreground">Your email</span>
        <input className={field} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" value={form.email}
          onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
      </label>
        {emailFix && (
          <button type="button" onClick={() => setForm(f => ({ ...f, email: emailFix }))}
            className="mt-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 touch-manipulation">
            Did you mean <span className="underline">{emailFix}</span>? Tap to fix
          </button>
        )}
      </div>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-foreground">You are the child&apos;s</span>
        <select className={field} value={form.relationship}
          onChange={e => setForm(f => ({ ...f, relationship: e.target.value }))}>
          {['Guardian', 'Father', 'Mother', 'Other'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      {genderRequired && (
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-foreground">Your child is a</span>
        <select
          className={field}
          value={form.childGender}
          onChange={e => setForm(f => ({ ...f, childGender: e.target.value as '' | 'male' | 'female' }))}
        >
          <option value="">Choose</option>
          <option value="male">Boy</option>
          <option value="female">Girl</option>
        </select>
      </label>
      )}
      {ageRequired && (
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-foreground">Your child&apos;s age</span>
        <input
          className={field}
          type="number"
          inputMode="numeric"
          min={3}
          max={25}
          value={form.childAge}
          onChange={e => setForm(f => ({ ...f, childAge: e.target.value.replace(/\D/g, '').slice(0, 2) }))}
        />
      </label>
      )}
      <label className="flex min-h-11 items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={form.whatsappOptIn}
          onChange={e => setForm(f => ({ ...f, whatsappOptIn: e.target.checked }))}
          className="rounded border-border"
        />
        <span className="text-xs text-muted-foreground">Send me class news on WhatsApp</span>
      </label>
      <button
        onClick={startOrSubmit}
        disabled={loading || googleLoading || !formValid}
        className="rc-cta w-full min-h-12 rounded-2xl px-6 py-4 text-sm sm:text-base font-bold tracking-wide shadow-lg disabled:opacity-50 touch-manipulation"
      >
        {loading ? (SKIP_OTP ? 'Opening…' : 'Sending your code…') : (SKIP_OTP ? 'Open the result' : 'Send my code')}
      </button>

      {!SKIP_OTP && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-[9px] font-black uppercase tracking-[0.25em] text-muted-foreground">or</span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <button
            type="button"
            onClick={() => void continueWithGoogle()}
            disabled={loading || googleLoading || !googleFormValid}
            className="w-full flex items-center justify-center gap-3 rounded-2xl border-2 border-border bg-background px-6 py-3.5 text-[11px] font-black uppercase tracking-[0.18em] text-foreground transition-colors hover:border-primary/40 hover:bg-muted/40 disabled:opacity-40"
          >
            {googleLoading ? (
              <span className="text-[11px] normal-case tracking-normal">Opening Google…</span>
            ) : (
              <>
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
                  <path fill="#EA4335" d="M12 10.2v3.6h5.1c-.2 1.2-.9 2.2-1.9 2.9l3.1 2.4c1.8-1.7 2.9-4.1 2.9-7 0-.7-.1-1.3-.2-1.9H12z" />
                  <path fill="#34A853" d="M12 22c2.6 0 4.8-.9 6.4-2.3l-3.1-2.4c-.9.6-2 .9-3.3.9-2.5 0-4.6-1.7-5.4-4l-3.2 2.5C5.1 19.8 8.3 22 12 22z" />
                  <path fill="#4A90E2" d="M6.6 14.2c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9L3.4 8C2.6 9.5 2.2 11.1 2.2 12.8c0 1.7.4 3.3 1.2 4.7l3.2-2.5z" />
                  <path fill="#FBBC05" d="M12 5.8c1.4 0 2.7.5 3.7 1.4l2.8-2.8C16.8 2.8 14.6 2 12 2 8.3 2 5.1 4.2 3.4 7.5l3.2 2.5c.8-2.3 2.9-4.2 5.4-4.2z" />
                </svg>
                Verify with Google instead
              </>
            )}
          </button>
          <p className="text-[10px] text-muted-foreground text-center leading-relaxed">
            No code to wait for — Google confirms your email address instantly. Your name, phone and
            relationship above are still used exactly as entered.
          </p>
        </div>
      )}
    </div>
  );
}
