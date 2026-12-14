'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { QrCode, Award, LogIn, ClipboardCheck, Users, FileSpreadsheet, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import RcQrScannerModal from '@/components/result-check/RcQrScannerModal';
import { resolveResultCheckTarget } from '@/lib/access-card-code';

interface UniversalQrScannerButtonProps {
  /** Compact icon-only pill for inline toolbars. */
  compact?: boolean;
  /** Dynamic thumb-zone floating pill (auto-hides on scroll down, context-aware per route). */
  floating?: boolean;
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
export function UniversalQrScannerButton({ compact = false, floating = false }: UniversalQrScannerButtonProps) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [scannedStudentCode, setScannedStudentCode] = useState<string | null>(null);
  const [hiddenOnScroll, setHiddenOnScroll] = useState(false);
  const lastScrollYRef = useRef(0);

  // Auto-hide floating pill while scrolling down, glide back when scrolling up
  useEffect(() => {
    if (!floating || typeof window === 'undefined') return;
    const onScroll = () => {
      const y = window.scrollY;
      if (y > lastScrollYRef.current + 18 && y > 120) {
        setHiddenOnScroll(true);
      } else if (y < lastScrollYRef.current - 12 || y < 80) {
        setHiddenOnScroll(false);
      }
      lastScrollYRef.current = y;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [floating]);

  // Hide floating pill on pages that already have a dedicated inline QR scanner
  if (floating && (pathname.startsWith('/login') || pathname.startsWith('/result-check'))) {
    return null;
  }

  const isDashboard = pathname.startsWith('/dashboard');
  const dynamicLabel = pathname.startsWith('/dashboard/finance')
    ? 'Scan Receipt / Doc'
    : pathname.startsWith('/dashboard/results')
      ? 'Scan Result Card'
      : pathname.startsWith('/dashboard/partnerships')
        ? 'Scan Proposal'
        : pathname.startsWith('/dashboard/attendance')
          ? 'Scan Attendance'
          : 'Scan QR';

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

    // 4. Student Result / Access Card RC Code — open quick role-aware Student Action Sheet
    const rcTarget = resolveResultCheckTarget(trimmed);
    if (rcTarget) {
      setScannedStudentCode(rcTarget);
      return;
    }

    // Fallback: public result / verification lookup
    if (isStaff) {
      toast.info(`Looking up code ${trimmed}…`);
    } else {
      toast.info(`Checking verification code ${trimmed}…`);
    }
    router.push(`/result-check/${encodeURIComponent(trimmed)}?via=qr`);
  };

  return (
    <>
      {floating ? (
        <div
          className={`fixed z-40 print:hidden transition-all duration-300 ease-out ${
            isDashboard ? 'bottom-[82px] right-4 md:bottom-6 md:right-6' : 'bottom-5 right-4 md:bottom-6 md:right-6'
          } ${hiddenOnScroll ? 'translate-y-20 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'}`}
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Scan QR code for performance, proposal, or document"
            title={`${dynamicLabel} (Ctrl+Shift+Q)`}
            className="group inline-flex min-h-12 items-center gap-2 rounded-full bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:hover:bg-primary/90 text-white px-4 py-2.5 text-xs font-black shadow-xl shadow-slate-900/25 ring-2 ring-white/80 dark:ring-slate-900/80 active:scale-95 transition-all"
          >
            <QrCode className="h-4 w-4 shrink-0" />
            <span>{dynamicLabel}</span>
          </button>
        </div>
      ) : (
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
      )}

      <RcQrScannerModal
        open={open}
        onClose={() => setOpen(false)}
        onDetected={handleDetected}
        acceptAnyRillcodQr
        title="Scan Rillcod QR Code"
        subtitle="Scan any Student Card, Proposal/MOU, Certificate, or Document QR"
      />

      {/* Smart Role-Aware Student QR Action Sheet */}
      {scannedStudentCode && (
        <div
          className="fixed inset-0 z-[10065] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Student QR Card Actions"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-border bg-card text-foreground shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-300">
                  Student Card Recognized
                </p>
                <h3 className="text-base font-black text-foreground font-mono truncate">
                  {scannedStudentCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScannedStudentCode(null)}
                aria-label="Close student actions"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  const code = scannedStudentCode;
                  setScannedStudentCode(null);
                  router.push(`/result-check/${encodeURIComponent(code)}?via=qr`);
                }}
                className="w-full min-h-12 flex items-center gap-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-4 py-3 text-left text-white shadow-sm transition-colors"
              >
                <Award className="h-5 w-5 shrink-0" />
                <div>
                  <p className="text-xs font-black uppercase tracking-wider">View Performance &amp; Report Card</p>
                  <p className="text-[11px] text-emerald-100">Check grades, progress &amp; parent portal claim</p>
                </div>
              </button>

              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    const code = scannedStudentCode;
                    setScannedStudentCode(null);
                    router.push(`/login?code=${encodeURIComponent(code)}`);
                  }}
                  className="w-full min-h-12 flex items-center gap-3 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-3 text-left text-white shadow-sm transition-colors"
                >
                  <LogIn className="h-5 w-5 shrink-0" />
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider">Student Sign In with Card</p>
                    <p className="text-[11px] text-slate-300">Pre-fill this RC card code on the sign-in screen</p>
                  </div>
                </button>
              )}

              {(isStaff || role === 'school') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const code = scannedStudentCode;
                      setScannedStudentCode(null);
                      router.push(`/dashboard/results?q=${encodeURIComponent(code)}`);
                    }}
                    className="min-h-11 flex items-center gap-2 rounded-xl border border-border bg-background hover:bg-muted px-3 py-2.5 text-xs font-bold text-foreground transition-colors"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-primary shrink-0" />
                    <span>Results &amp; Scores</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const code = scannedStudentCode;
                      setScannedStudentCode(null);
                      router.push(`/dashboard/students?q=${encodeURIComponent(code)}`);
                    }}
                    className="min-h-11 flex items-center gap-2 rounded-xl border border-border bg-background hover:bg-muted px-3 py-2.5 text-xs font-bold text-foreground transition-colors"
                  >
                    <Users className="h-4 w-4 text-primary shrink-0" />
                    <span>Student Profile</span>
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        const code = scannedStudentCode;
                        setScannedStudentCode(null);
                        router.push(`/dashboard/attendance?code=${encodeURIComponent(code)}`);
                      }}
                      className="sm:col-span-2 min-h-11 flex items-center gap-2 rounded-xl border border-border bg-background hover:bg-muted px-3 py-2.5 text-xs font-bold text-foreground transition-colors"
                    >
                      <ClipboardCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>Open Attendance Check-In</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
