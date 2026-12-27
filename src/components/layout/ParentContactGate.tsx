'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import ParentClaim from '@/components/verify/ParentClaim';
import { Sheet } from '@/components/people/Sheet';

const SESSION_DONE_KEY = 'rillcod:parent-contact-gate:done';

/**
 * Mirrors the existing RC Result-Check ParentClaim gateway inside the authenticated
 * Student Portal. Reuses <ParentClaim /> directly so parent account creation,
 * sibling linking, OTP/Google verification, and CRM contact capture stay 100% unified.
 * Never activates for non-students and never interrupts live exam (/take) pages.
 */
export default function ParentContactGate() {
  const { profile, loading: authLoading } = useAuth();
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [rcCode, setRcCode] = useState('');
  const [prefillPhone, setPrefillPhone] = useState('');
  const [recordGaps, setRecordGaps] = useState<{ needsGender?: boolean; needsAge?: boolean }>({});

  const isOnReportCardRoute = Boolean(
    pathname && /^\/dashboard\/(results|reports|grades|certificates)(\/|$)/.test(pathname),
  );

  useEffect(() => {
    if (authLoading || !profile || profile.role !== 'student' || !isOnReportCardRoute) {
      setOpen(false);
      return;
    }
    if (typeof window !== 'undefined' && window.sessionStorage.getItem(`${SESSION_DONE_KEY}:${profile.id}`) === '1') {
      return;
    }

    let cancelled = false;
    fetch('/api/students/parent-contact', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.needsParentContact && data.rcCode) {
          setStudentName(data.studentName || profile.full_name || 'Student');
          setRcCode(data.rcCode);
          setPrefillPhone(String(data.prefillPhone || ''));
          setRecordGaps(data.recordGaps || {});
          setOpen(true);
        } else if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(`${SESSION_DONE_KEY}:${profile.id}`, '1');
        }
      })
      .catch(() => {
        // Non-blocking on transient network errors
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, profile, isOnReportCardRoute]);

  const dismissForSession = useCallback(() => {
    if (typeof window !== 'undefined' && profile?.id) {
      window.sessionStorage.setItem(`${SESSION_DONE_KEY}:${profile.id}`, '1');
    }
    setOpen(false);
  }, [profile?.id]);

  if (!open || !rcCode || !isOnReportCardRoute) return null;

  return (
    <Sheet
      title="Please call your parent"
      note={`We need a parent for ${studentName}, so they can see the results too.`}
      onClose={dismissForSession}
      foot={<button type="button" onClick={dismissForSession} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground">Do this later</button>}
    >
      <ParentClaim code={rcCode} recordGaps={recordGaps} initialPhone={prefillPhone} autoOpen onLinked={dismissForSession} />
    </Sheet>
  );
}
