'use client';

import { apiFetch } from '@/lib/api-fetch';

import { useState } from 'react';

export type PortalAccessProps = {
  parentLoginUrl: string;
  studentLoginUrl?: string | null;
  parentEmail?: string | null;
  studentEmail?: string | null;
};

export function PortalAccessBar({
  scanCode,
  access,
  parentEmailForResend,
  showResend = true,
  compact = false,
  onCredentialsUpdated,
}: {
  scanCode: string;
  access: PortalAccessProps;
  /** Parent email to verify on resend (claim form email or linked parent email). */
  parentEmailForResend?: string;
  showResend?: boolean;
  compact?: boolean;
  onCredentialsUpdated?: (creds: PortalAccessProps & { parentPasswordSent?: boolean; studentPasswordSent?: boolean }) => void;
}) {
  const [resending, setResending] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [localAccess, setLocalAccess] = useState(access);

  async function resendLogins() {
    const email = parentEmailForResend ?? localAccess.parentEmail;
    if (!email) {
      setResendError('Please type your email first.');
      return;
    }
    setResending(true);
    setResendError(null);
    setResendNote(null);
    try {
      const res = await apiFetch(
        `/api/public/student/${encodeURIComponent(scanCode)}/reports?accessCode=${encodeURIComponent(scanCode)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'resend_logins', email }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'The login was not sent. Please try again.');
      const creds = json.credentials;
      if (creds?.parentLoginUrl || creds?.studentLoginUrl) {
        const next = {
          parentLoginUrl: creds.parentLoginUrl ?? localAccess.parentLoginUrl,
          studentLoginUrl: creds.studentLoginUrl ?? localAccess.studentLoginUrl,
          parentEmail: creds.parentEmail ?? localAccess.parentEmail,
          studentEmail: creds.studentEmail ?? localAccess.studentEmail,
        };
        setLocalAccess(next);
        onCredentialsUpdated?.({ ...next, parentPasswordSent: creds.parentPasswordSent, studentPasswordSent: creds.studentPasswordSent });
      }
      const via = [
        json.credentials?.email && 'email',
        json.credentials?.whatsapp && 'WhatsApp',
      ].filter(Boolean).join(' and ');
      setResendNote(via ? `Sent by ${via}.` : 'Sent. Please look in your email or WhatsApp.');
    } catch (e) {
      setResendError(e instanceof Error ? e.message : 'Could not resend logins');
    } finally {
      setResending(false);
    }
  }

  return (
    <div className={`rounded-2xl border border-border bg-card ${compact ? 'p-4 space-y-3' : 'p-5 space-y-4'}`}>
      <div className="flex flex-col sm:flex-row gap-2">
        <a
          href={localAccess.parentLoginUrl}
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted"
        >
          Parent login
        </a>
        {localAccess.studentLoginUrl && (
          <a
            href={localAccess.studentLoginUrl}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted"
          >
            Child login
          </a>
        )}
      </div>
      {showResend && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <button
            type="button"
            onClick={() => void resendLogins()}
            disabled={resending}
            className="min-h-11 text-left text-sm font-semibold text-primary underline disabled:opacity-50"
          >
            {resending ? 'Sending…' : 'Login did not come? Send it again'}
          </button>
          {resendNote && <p className="text-sm text-foreground">{resendNote}</p>}
          {resendError && <p className="text-sm text-destructive">{resendError}</p>}
        </div>
      )}
    </div>
  );
}
