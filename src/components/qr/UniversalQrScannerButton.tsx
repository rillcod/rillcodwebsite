'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import RcQrScannerModal from '@/components/result-check/RcQrScannerModal';
import { resolveResultCheckTarget } from '@/lib/access-card-code';

interface UniversalQrScannerButtonProps {
  /** Compact icon-only pill for mobile top header. */
  compact?: boolean;
}

const PUBLIC_SAFE_PREFIXES = ['/result-check', '/verify', '/certificate', '/certificates', '/proposal', '/proposals', '/mou', '/programs', '/schools'];

function isPublicSafePath(path: string): boolean {
  return PUBLIC_SAFE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`));
}

/**
 * Universal Rillcod QR Scanner button for both the public website (`rillcod.com`)
 * and the authenticated dashboard (desktop + mobile).
 *
 * Routes according to the caller's role & app permissions:
 * - Public visitors can open Result Cards, Certificates, Proposals & Verification links directly;
 *   internal `/dashboard/*` or staff-only refs prompt sign-in with `?next=` redirect.
 * - Authenticated users route directly to what their role is permitted to access.
 */
export function UniversalQrScannerButton({ compact = false }: UniversalQrScannerButtonProps) {
  const router = useRouter();
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);

  const role = profile?.role ?? null;
  const isStaff = role === 'admin' || role === 'teacher';
  const canAccessFinance = role === 'admin' || role === 'school';
  const canAccessPartnerships = role === 'admin' || role === 'school';

  const navigateWithPermission = (dest: string, allowed: boolean, label: string) => {
    if (!user && !isPublicSafePath(dest)) {
      toast.info(`Sign in to open ${label}.`);
      router.push(`/login?next=${encodeURIComponent(dest)}`);
      return;
    }
    if (user && !allowed && !isPublicSafePath(dest)) {
      toast.error(`Your current account role does not have permission to open ${label}.`);
      return;
    }
    toast.success(`Opening ${label}…`);
    router.push(dest);
  };

  const handleDetected = (raw: string) => {
    const trimmed = raw.trim();
    setOpen(false);
    if (!trimmed) return;

    // 1. Direct internal URL or same-origin / rillcod.com URL
    try {
      const parsed = new URL(trimmed);
      const isRillcodHost =
        parsed.hostname.includes('rillcod') ||
        parsed.hostname === 'localhost' ||
        (typeof window !== 'undefined' && parsed.origin === window.location.origin);
      if (isRillcodHost) {
        const dest = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        const allowed =
          isPublicSafePath(dest) ||
          (dest.startsWith('/dashboard/finance') ? canAccessFinance :
            dest.startsWith('/dashboard/partnerships') ? canAccessPartnerships :
              dest.startsWith('/dashboard') ? Boolean(user) : true);
        navigateWithPermission(dest, allowed, parsed.pathname);
        return;
      }
    } catch {
      // Not a full URL — inspect path or code prefix below
    }

    if (trimmed.startsWith('/')) {
      const allowed =
        isPublicSafePath(trimmed) ||
        (trimmed.startsWith('/dashboard/finance') ? canAccessFinance :
          trimmed.startsWith('/dashboard/partnerships') ? canAccessPartnerships :
            trimmed.startsWith('/dashboard') ? Boolean(user) : true);
      navigateWithPermission(trimmed, allowed, trimmed);
      return;
    }

    // 2. Proposal / MOU / Partnership references
    if (/^(PROP|MOU|PART|AGR)[-_]/i.test(trimmed)) {
      navigateWithPermission(
        `/dashboard/partnerships?q=${encodeURIComponent(trimmed)}`,
        canAccessPartnerships,
        `partnership document ${trimmed}`,
      );
      return;
    }

    // 3. Finance / Billing / Settlement / Invoice references
    if (/^(INV|SBS|PR|AR|SFS|CS|WOF|SET)[-_]/i.test(trimmed)) {
      navigateWithPermission(
        `/dashboard/finance?ref=${encodeURIComponent(trimmed)}`,
        canAccessFinance,
        `finance document ${trimmed}`,
      );
      return;
    }

    // 4. Student Result / Access Card RC Code (publicly verifiable via /result-check)
    const rcTarget = resolveResultCheckTarget(trimmed);
    if (rcTarget) {
      toast.success(`Opening performance & result for ${rcTarget}…`);
      router.push(`/result-check?code=${encodeURIComponent(rcTarget)}`);
      return;
    }

    // Fallback: public result / verification lookup
    if (isStaff) {
      toast.info(`Looking up code ${trimmed}…`);
    } else {
      toast.info(`Checking verification code ${trimmed}…`);
    }
    router.push(`/result-check?code=${encodeURIComponent(trimmed)}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Scan QR code for performance, proposal, or document"
        title="Scan QR (Performance, Proposal, MOU, Certificate, or Billing Document)"
        className={
          compact
            ? 'flex min-h-10 min-w-10 items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted active:scale-95 transition-all'
            : 'inline-flex items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3 py-1.5 text-xs font-black text-foreground transition-colors'
        }
      >
        <QrCode className={compact ? 'h-4 w-4 text-primary' : 'h-3.5 w-3.5 text-primary'} />
        {!compact && <span>Scan QR</span>}
      </button>

      <RcQrScannerModal
        open={open}
        onClose={() => setOpen(false)}
        onDetected={handleDetected}
        acceptAnyRillcodQr
        title="Scan Rillcod QR Code"
        subtitle="Scan any Result Card, Proposal/MOU, Certificate, or Document QR"
      />
    </>
  );
}
