'use client';

import { useState, useEffect } from 'react';
import { suggestEmailFix } from '@/lib/email-typo';
import { PortalAccessBar } from './PortalAccessBar';
import type { ParentClaimLinkedResult } from '@/lib/parent-claim/linked-result';
import { isValidParentPhone, isValidParentName, isValidParentRelationship } from '@/lib/parents/contact';
import { fetchActionJson, withTimeoutOrThrow } from '@/lib/async-timeout';

const RESEND_COOLDOWN = 30; // seconds before a code can be resent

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
  if (!sentVia) return 'Look in your email for the 6 numbers.';
  if (sentVia.email && sentVia.whatsapp) return 'We sent 6 numbers to your email and WhatsApp.';
  if (sentVia.email) return 'We sent 6 numbers to your email. Look in Spam if you do not see it.';
  return 'We sent 6 numbers to your WhatsApp.';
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
    childGender: '' as '' | 'male' | 'female', childAge: '', childDob: '', whatsappOptIn: true, sameName: false,
  });
  const [nameIsChilds, setNameIsChilds] = useState(false);
  const [previewState, setPreviewState] = useState<ClaimPreviewState | null>(null);
  const [forceManualForm, setForceManualForm] = useState(false);
  /** null until the number has been checked against what we already hold. */
  const [numberCheck, setNumberCheck] = useState<null | 'onfile' | 'new'>(null);
  const [claimId, setClaimId] = useState('');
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

  const emailFix = suggestEmailFix(form.email);
  const field = 'w-full min-h-12 px-4 py-3 bg-background border border-border rounded-xl text-base sm:text-sm text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition-colors touch-manipulation';
  const box = 'bg-card border border-border rounded-2xl p-4 sm:p-5 space-y-4';
  const main = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60';
  const plain = 'inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground disabled:opacity-60';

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
      nameIsChilds?: boolean;
    }>('/api/parent-claim/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, ...form }),
    });
    if (!response.ok) {
      setNameIsChilds(Boolean(data.nameIsChilds));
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
        const { response, data } = await fetchActionJson<ClaimCompletionResponse & { nameIsChilds?: boolean }>('/api/parent-claim/intake', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, ...form }),
        });
        if (!response.ok) {
          setNameIsChilds(Boolean(data.nameIsChilds));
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

  const genderRequired = Boolean(recordGaps?.needsGender || previewState?.recordGaps?.needsGender);
  const ageRequired = Boolean(recordGaps?.needsAge || previewState?.recordGaps?.needsAge);
  const sessionParent = !forceManualForm ? previewState?.loggedInParent ?? null : null;
  const sessionFormValid = Boolean(sessionParent)
    && isValidParentRelationship(form.relationship)
    && (!genderRequired || Boolean(form.childGender))
    && (!ageRequired || Boolean(form.childAge && parseInt(form.childAge, 10) >= 3));
  const formValid = isValidParentName(form.fullName)
    && isValidParentPhone(form.phone)
    && isValidParentRelationship(form.relationship)
    && (!genderRequired || form.childGender)
    && (!ageRequired || (form.childAge && parseInt(form.childAge, 10) >= 3))
    && !!form.email.trim();

  if (step === 'done' && done) {
    const creds = done.credentials;
    const sentTo = [creds?.email && (creds.parentEmail || form.email), creds?.whatsapp && `WhatsApp ${form.phone}`].filter(Boolean).join(' and ');
    return (
      <div className={box} role="status">
        <div>
          <p className="text-lg font-bold text-foreground">{done.childName || 'Your child'} is now on your account.</p>
          {done.siblingsLinked > 0 && <p className="mt-1 text-sm text-foreground">We also added {done.siblingNames?.length ? done.siblingNames.join(', ') : `${done.siblingsLinked} more of your children`}.</p>}
          <p className="mt-1 text-sm text-muted-foreground">{sentTo ? `We sent the login to ${sentTo}.` : 'Use the login you already have.'}</p>
        </div>
        <a href={`/result-check/${encodeURIComponent(code)}`} className={main}>See the result</a>
        {onClaimAnotherSibling && <button type="button" onClick={onClaimAnotherSibling} className={plain}>Add another child</button>}
        <PortalAccessBar
          scanCode={code}
          access={{
            parentLoginUrl: creds?.parentLoginUrl ?? `/login?type=parent&email=${encodeURIComponent(form.email)}`,
            studentLoginUrl: creds?.studentLoginUrl ?? (creds?.studentEmail ? `/login?type=student&email=${encodeURIComponent(creds.studentEmail)}` : null),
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
      <div className={box}>
        <div>
          <p className="text-lg font-bold text-foreground">Are you the parent?</p>
          <p className="mt-1 text-sm text-muted-foreground">Tell us who you are once. After that you only log in.</p>
        </div>
        <button type="button" onClick={() => { setError(null); setStep('form'); }} className={main}>Yes, start</button>
      </div>
    );
  }

  if (step === 'otp') {
    return (
      <div className={box}>
        <div>
          <p className="text-lg font-bold text-foreground">Type the 6 numbers</p>
          <p className="mt-1 text-sm text-muted-foreground">{otpDeliveryHint(sentVia)}</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <input autoFocus aria-label="The 6 numbers" className={`${field} tracking-[0.5em] text-center text-xl font-black`} inputMode="numeric" autoComplete="one-time-code" enterKeyHint="done" maxLength={6}
          placeholder="••••••" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <div className="flex gap-2">
          <button type="button" onClick={() => { setOtp(''); setStep('form'); }} className={`${plain} !w-auto shrink-0`}>Back</button>
          <button type="button" onClick={verify} disabled={loading || otp.length !== 6} className={main}>{loading ? 'Checking…' : 'Continue'}</button>
        </div>
        <button onClick={resend} disabled={loading || cooldown > 0}
          className="min-h-11 text-sm font-semibold text-primary disabled:text-muted-foreground disabled:no-underline">
          {cooldown > 0 ? `You can ask for new numbers in ${cooldown} seconds` : 'Nothing came? Send again'}
        </button>
      </div>
    );
  }

  // step === 'form' — fast-track when signed in as a parent
  if (sessionParent) {
    if (sessionParent.alreadyLinkedToChild) {
      return (
        <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
          <p className="text-lg font-bold text-foreground">{previewState?.student?.displayName ?? 'This child'} is already on your account.</p>
          <a href={`/result-check/${encodeURIComponent(code)}`} className={main}>See the result</a>
          {onClaimAnotherSibling && <button type="button" onClick={onClaimAnotherSibling} className={plain}>Add another child</button>}
        </div>
      );
    }

    return (
      <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
        <div>
          <p className="text-lg font-bold text-foreground">Add {previewState?.student?.displayName || 'this child'} to your account?</p>
          <p className="mt-1 break-words text-sm text-muted-foreground">You are signed in as {sessionParent.fullName}, {sessionParent.email}.</p>
        </div>

        {previewState?.alreadyLinkedToOtherParent && (
          <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">Another parent already has this child. Please ask the school or message us, and we will help you.</p>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <label className="block text-sm font-medium text-foreground">You are the child&apos;s
        <select
          className={field}
          value={form.relationship}
          onChange={e => setForm(f => ({ ...f, relationship: e.target.value }))}
        >
          {['Guardian', 'Father', 'Mother', 'Other'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        </label>

        {!sessionParent.phone && (
          <label className="block text-sm font-medium text-foreground">Your WhatsApp number
          <input
            className={field}
            type="tel"
            placeholder="Example: 0803 123 4567"
            value={form.phone}
            onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
          />
          </label>
        )}

        {genderRequired && (
          <label className="block text-sm font-medium text-foreground">Your child is a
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
          <label className="block text-sm font-medium text-foreground">Your child&apos;s age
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

        <button
          type="button"
          onClick={() => void linkAsLoggedInParent()}
          disabled={loading || !sessionFormValid || Boolean(previewState?.alreadyLinkedToOtherParent)}
          className={main}
        >
          {loading ? 'Adding…' : 'Add this child'}
        </button>

        <button
          type="button"
          onClick={() => setForceManualForm(true)}
          className="min-h-11 w-full text-center text-sm font-semibold text-muted-foreground"
        >
          This is not me. Use another email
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
          <p className="text-lg font-bold text-foreground">Your number first</p>
          <p className="text-sm text-muted-foreground leading-relaxed">
            If we know your number, we ask nothing more.
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-foreground">Your phone number (WhatsApp)</span>
            <input autoFocus className={field} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" placeholder="Example: 0803 123 4567" value={form.phone}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
        </label>
        <button
          type="submit"
          disabled={loading || !isValidParentPhone(form.phone)}
          className={main}
        >
          {loading ? 'Checking…' : 'Continue'}
        </button>
      </form>
    );
  }

  return (
    <div id="parent-claim-form" className={`${box} scroll-mt-24`}>
      <div className="space-y-1">
        <p className="text-lg font-bold text-foreground">
          {numberCheck === 'onfile' ? 'Thank you, your number is confirmed' : 'Tell us who you are'}
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Add your name and email to finish. We will not ask again.
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-2.5">
        <span className="text-sm font-bold text-foreground">{numberCheck === 'onfile' ? '✓ ' : ''}{form.phone}</span>
        <button type="button" onClick={() => { setError(null); setNumberCheck(null); }} className="min-h-11 text-sm font-semibold text-primary">Change</button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-foreground">Your full name</span>
        <input autoFocus className={field} autoComplete="name" enterKeyHint="next" value={form.fullName}
          onChange={e => { setNameIsChilds(false); setForm(f => ({ ...f, fullName: e.target.value, sameName: false })); }} />
        <span className="block text-sm text-muted-foreground">Your own name, not the child&apos;s.</span>
      </label>
      {nameIsChilds && (
        <label className="flex min-h-11 items-center gap-3 cursor-pointer">
          <input type="checkbox" checked={form.sameName} onChange={e => setForm(f => ({ ...f, sameName: e.target.checked }))} className="h-6 w-6 shrink-0 accent-primary" />
          <span className="text-sm text-foreground">My child and I have the same name</span>
        </label>
      )}
      <div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-foreground">Your email</span>
        <input className={field} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" value={form.email}
          onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
      </label>
        {emailFix && (
          <button type="button" onClick={() => setForm(f => ({ ...f, email: emailFix }))}
            className="min-h-11 text-left text-sm font-semibold text-primary">
            Did you mean <span className="underline">{emailFix}</span>?
          </button>
        )}
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-foreground">You are the child&apos;s</span>
        <select className={field} value={form.relationship}
          onChange={e => setForm(f => ({ ...f, relationship: e.target.value }))}>
          {['Guardian', 'Father', 'Mother', 'Other'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      {genderRequired && (
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-foreground">Your child is a</span>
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
        <span className="text-sm font-medium text-foreground">Your child&apos;s age</span>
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
          className="h-6 w-6 shrink-0 accent-primary"
        />
        <span className="text-sm text-muted-foreground">Send me class news on WhatsApp</span>
      </label>
      <button
        onClick={startOrSubmit}
        disabled={loading || !formValid}
        className={main}
      >
        {loading ? (SKIP_OTP ? 'Opening…' : 'Sending your code…') : (SKIP_OTP ? 'Open the result' : 'Send my code')}
      </button>

    </div>
  );
}
