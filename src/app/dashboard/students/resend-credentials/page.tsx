'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { PeopleTools } from '@/components/people/PeopleList';
import { useAuth } from '@/contexts/auth-context';
import { toast } from 'sonner';
import { EnvelopeIcon, KeyIcon, ArrowPathIcon, CheckCircleIcon, BoltIcon, ExclamationTriangleIcon, BanknotesIcon, DocumentTextIcon, XMarkIcon, PaperAirplaneIcon, ChatBubbleLeftRightIcon } from '@/lib/icons';
import { isSpecialEnrollment, normalizeEnrollmentType } from '@/lib/registration/enrollment-types';
import { fetchActionJson } from '@/lib/async-timeout';
import { fetchCardConfig, buildSingleCardHtml, openPrintWindow, type CardHolder } from '@/lib/cards/printCard';
import { useSearchParams } from 'next/navigation';

interface CredentialStatus {
  status: string | null; // 'created' | 'sent' | 'failed'
  created_at: string | null;
}

interface StudentRow {
  id: string;
  full_name: string | null;
  student_email: string | null;
  parent_email: string | null;
  parent_phone?: string | null;
  grade_level?: string | null;
  section_class?: string | null;
  class_id?: string | null;
  rc_code?: string | null;
  school_name: string | null;
  status: string | null;
  enrollment_type: string | null;
  user_id: string | null;
  created_at: string | null;
  credEmail?: CredentialStatus | null;
}

type FilterType = 'all' | 'not_activated' | 'activated';
type DispatchAction = 'activate' | 'resend' | 'whatsapp' | 'receipt' | 'balance';

interface DispatchModalState {
  isOpen: boolean;
  action: DispatchAction;
  student: StudentRow;
  result?: {
    success: boolean;
    message: string;
    studentEmail?: string;
    studentPassword?: string;
    parentEmail?: string;
    parentPassword?: string;
    destinationEmail?: string;
    via?: string;
    sentAt: string;
  } | null;
}

const LOGIN_BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40';
const HEALTH_LISTS: Array<[string, string, string]> = [
  ['awaitingVerification', 'Payments to check', '/dashboard/prospective-students'],
  ['unonboardedPaid', 'Paid, no login', '/dashboard/students/resend-credentials?filter=not_activated'],
  ['termPaidNotOnboarded', 'Paid this term, no login', '/dashboard/students/resend-credentials?filter=not_activated'],
  ['failedEmails', 'Emails that failed', '/dashboard/students/resend-credentials?filter=not_activated'],
  ['studentsNoClass', 'Learners with no class', '/dashboard/students'],
  ['consentPendingReview', 'Consent forms to read', '/dashboard/consent-forms?view=needs_review'],
  ['claimDeliveryFailures24h', 'Parent codes not delivered today', '/dashboard/parent-claims?tab=audit&action=code_delivery_failed'],
  ['claimCompletionFailures24h', 'Parents who could not finish joining today', '/dashboard/parent-claims?tab=audit&action=completion_failed'],
  ['parentsZeroChildren', 'Parents with no child linked', '/dashboard/parent-claims?tab=unlinked'],
  ['legacyCollisions', 'Old accounts that clash', '/dashboard/parent-claims?tab=links'],
  ['paymentsNoReceipt', 'Payments with no receipt', '/dashboard/finance?workspace=collections&ops=approvals'],
  ['duplicatePaymentInvoices', 'Double invoices', '/dashboard/finance?workspace=invoices&ops=invoices'],
];

export default function ResendCredentialsPage() {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [filter, setFilter] = useState<FilterType>(
    searchParams.get('filter') === 'not_activated' || searchParams.get('filter') === 'activated'
      ? searchParams.get('filter') as FilterType
      : 'all',
  );
  const [enrollType, setEnrollType] = useState<string>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkResending, setBulkResending] = useState(false);
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [bulkRunning, setBulkRunning] = useState(false);
  const [sendingReceipt, setSendingReceipt] = useState<Record<string, boolean>>({});
  const [sendingBalance, setSendingBalance] = useState<Record<string, boolean>>({});
  const [sendingWa, setSendingWa] = useState<Record<string, boolean>>({});
  const [dispatchModal, setDispatchModal] = useState<DispatchModalState | null>(null);
  const [dispatching, setDispatching] = useState(false);

  // Ask the server to deliver existing credentials. Passwords never cross the
  // listing API or enter the page DOM; the server resolves the authorised student.
  const handleWhatsApp = async (s: StudentRow) => {
    setSendingWa(p => ({ ...p, [s.id]: true }));
    try {
      const res = await fetch('/api/students/send-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: s.id }),
      });
      const j = await res.json();
      if (!res.ok) { toast.error(j.error || 'Failed to send credentials'); return; }
      const via = [j.whatsapp ? 'WhatsApp' : null, j.email ? 'Email' : null].filter(Boolean).join(' + ');
      toast.success(via ? `Login sent via ${via}.` : 'Login sent.');
      setDone(p => ({ ...p, [s.id]: true }));
    } catch { toast.error('Failed to send credentials'); } finally {
      setSendingWa(p => ({ ...p, [s.id]: false }));
    }
  };

  const handlePrintCard = async (s: StudentRow) => {
    if (!s.user_id) {
      toast.error('Activate this student first before printing their access card.');
      return;
    }
    const win = window.open('', '_blank');
    if (!win) {
      toast.error('Pop-up blocked — allow pop-ups to print access cards.');
      return;
    }
    try {
      const cfg = await fetchCardConfig('student');
      const holder: CardHolder = {
        id: s.user_id,
        full_name: s.full_name || 'Student',
        email: s.student_email || null,
        school_name: s.school_name || null,
        grade: s.grade_level || null,
        section_class: s.section_class || null,
        card_code: s.rc_code || null,
      };
      openPrintWindow(await buildSingleCardHtml(holder, cfg, window.location.origin), win);
    } catch {
      win.close();
      toast.error('Could not build access card.');
    }
  };

  const handleCopyQuick = (s: StudentRow) => {
    const lines = [
      `Rillcod Login — ${s.full_name || 'Student'}`,
      s.rc_code ? `RC Code: ${s.rc_code}` : null,
      s.student_email ? `Student Email: ${s.student_email}` : null,
      s.parent_email ? `Parent Email: ${s.parent_email}` : null,
      `Portal: ${typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com'}/login`,
    ].filter(Boolean).join('\n');
    navigator.clipboard.writeText(lines);
    toast.success(`Copied login info for ${s.full_name || 'student'}`);
  };

  const handleBulkResendSelected = async () => {
    const targets = students.filter(s => selectedIds.has(s.id));
    if (targets.length === 0) return;
    setBulkResending(true);
    let ok = 0;
    let fail = 0;
    for (const s of targets) {
      try {
        const res = await fetch('/api/students/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: s.id, forceResend: !!s.user_id }),
        });
        if (res.ok) {
          ok++;
          setDone(p => ({ ...p, [s.id]: true }));
        } else {
          fail++;
        }
      } catch {
        fail++;
      }
    }
    setBulkResending(false);
    setSelectedIds(new Set());
    if (ok > 0) toast.success(`Sent credentials to ${ok} student${ok === 1 ? '' : 's'}${fail > 0 ? ` (${fail} failed)` : ''}.`);
    else toast.error('Could not send credentials to selected students.');
    await load();
  };
  const [lastCreatedCredentials, setLastCreatedCredentials] = useState<{
    studentId?: string;
    studentName: string;
    studentEmail: string;
    studentPassword?: string;
    parentEmail?: string;
    parentPassword?: string;
  } | null>(null);

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';
  const isAdmin = profile?.role === 'admin';
  const [repairing, setRepairing] = useState(false);
  const [migratingParents, setMigratingParents] = useState(false);
  const [mergingDupes, setMergingDupes] = useState(false);
  const [health, setHealth] = useState<Record<string, number> | null>(null);
  const [healthError, setHealthError] = useState('');

  useEffect(() => {
    const requested = searchParams.get('filter');
    if (requested === 'not_activated' || requested === 'activated') setFilter(requested);
  }, [searchParams]);

  const loadHealth = useCallback(async () => {
    setHealthError('');
    try {
      const { response, data } = await fetchActionJson<{ health: Record<string, number>; error: string }>('/api/admin/onboarding-health');
      if (!response.ok || !data.health) throw new Error('Onboarding health is temporarily unavailable.');
      setHealth(data.health);
    } catch (error) {
      console.warn('[onboarding-health] dashboard load failed:', error);
      setHealthError('Onboarding health is temporarily unavailable. Retry to confirm there are no blocked families.');
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Scoped server API (service role, role-aware) — never depends on client-side RLS, and
      // it enriches + chunks server-side so the page can't hang on an oversized query.
      const res = await fetch('/api/students/credentials-list', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        toast.error('Failed to load students: ' + (json.error || res.statusText));
        return;
      }
      setStudents((json.students ?? []) as StudentRow[]);
    } catch (e: any) {
      toast.error('Failed to load students: ' + (e?.message || 'unexpected error'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isStaff) load();
    if (!authLoading && isAdmin) loadHealth();
  }, [authLoading, isStaff, isAdmin, load, loadHealth]);

  const distinctSchools = Array.from(
    new Set(students.map(s => (s.school_name ?? '').trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const visibleStudents = students.filter(s => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (s.full_name ?? '').toLowerCase().includes(q) ||
      (s.student_email ?? '').toLowerCase().includes(q) ||
      (s.parent_email ?? '').toLowerCase().includes(q) ||
      (s.parent_phone ?? '').toLowerCase().includes(q) ||
      (s.rc_code ?? '').toLowerCase().includes(q) ||
      (s.grade_level ?? '').toLowerCase().includes(q) ||
      (s.section_class ?? '').toLowerCase().includes(q) ||
      (s.school_name ?? '').toLowerCase().includes(q);
    const matchesFilter =
      filter === 'all' ||
      (filter === 'not_activated' && !s.user_id) ||
      (filter === 'activated' && !!s.user_id);
    const matchesEnroll =
      enrollType === 'all' ||
      normalizeEnrollmentType(s.enrollment_type) === enrollType;
    const matchesSchool =
      schoolFilter === 'all' ||
      (s.school_name ?? '').trim() === schoolFilter;
    return matchesSearch && matchesFilter && matchesEnroll && matchesSchool;
  });

  const allVisibleSelected = visibleStudents.length > 0 && visibleStudents.every(s => selectedIds.has(s.id));
  const healthIssueCount = health ? Object.values(health).reduce((a, b) => a + b, 0) : 0;

  const notActivatedCount = students.filter(s => !s.user_id).length;
  const activatedCount = students.filter(s => !!s.user_id).length;

  async function executeDispatch(modalState: DispatchModalState) {
    const { action, student } = modalState;
    setDispatching(true);
    try {
      const destEmail = student.parent_email || student.student_email || 'recipient';
      if (action === 'activate' || action === 'resend') {
        const forceResend = action === 'resend';
        const res = await fetch('/api/students/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: student.id, forceResend }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to dispatch credentials');
        
        const successMsg = data.message || (forceResend ? 'Credentials reset and delivered' : 'Account activated and credentials sent');
        toast.success(successMsg);
        setDone(p => ({ ...p, [student.id]: true }));
        
        setDispatchModal({
          ...modalState,
          result: {
            success: true,
            message: successMsg,
            studentEmail: data.email,
            studentPassword: data.tempPassword,
            parentEmail: data.parentLogin?.email,
            parentPassword: data.parentLogin?.password,
            destinationEmail: destEmail,
            sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        });
        await load();
      } else if (action === 'whatsapp') {
        const res = await fetch('/api/students/send-credentials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: student.id }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || 'Failed to dispatch credentials');
        const via = [j.whatsapp ? 'WhatsApp' : null, j.email ? 'Email' : null].filter(Boolean).join(' + ') || 'Email';
        const successMsg = `Login sent securely via ${via}.`;
        toast.success(successMsg);
        setDone(p => ({ ...p, [student.id]: true }));
        setDispatchModal({
          ...modalState,
          result: {
            success: true,
            message: successMsg,
            destinationEmail: destEmail,
            via,
            sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        });
        await load();
      } else if (action === 'receipt') {
        const res = await fetch('/api/students/send-receipt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: student.id }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send receipt');
        const successMsg = data.message || 'Payment receipt sent successfully';
        toast.success(successMsg);
        setDispatchModal({
          ...modalState,
          result: {
            success: true,
            message: successMsg,
            destinationEmail: destEmail,
            sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        });
      } else if (action === 'balance') {
        const res = await fetch('/api/students/send-balance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: student.id }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send balance reminder');
        const successMsg = data.message || 'Outstanding balance reminder sent successfully';
        toast.success(successMsg);
        setDispatchModal({
          ...modalState,
          result: {
            success: true,
            message: successMsg,
            destinationEmail: destEmail,
            sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Something went wrong');
    } finally {
      setDispatching(false);
    }
  }

  async function handleSend(studentId: string, forceResend: boolean) {
    setSending(p => ({ ...p, [studentId]: true }));
    try {
      const sObj = students.find(s => s.id === studentId);
      const res = await fetch('/api/students/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, forceResend }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      
      setLastCreatedCredentials({
        studentId,
        studentName: sObj?.full_name || 'Student',
        studentEmail: data.email,
        studentPassword: data.tempPassword,
        parentEmail: data.parentLogin?.email,
        parentPassword: data.parentLogin?.password,
      });

      toast.success(data.message || (forceResend ? 'Credentials resent' : 'Account activated and credentials sent'));
      setDone(p => ({ ...p, [studentId]: true }));
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Something went wrong');
    } finally {
      setSending(p => ({ ...p, [studentId]: false }));
    }
  }

  async function handleSendReceipt(studentId: string) {
    setSendingReceipt(p => ({ ...p, [studentId]: true }));
    try {
      const res = await fetch('/api/students/send-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send receipt');
      toast.success(data.message || 'Payment receipt sent successfully');
    } catch (err: any) {
      toast.error(err.message || 'Something went wrong');
    } finally {
      setSendingReceipt(p => ({ ...p, [studentId]: false }));
    }
  }

  async function handleSendBalance(studentId: string) {
    setSendingBalance(p => ({ ...p, [studentId]: true }));
    try {
      const res = await fetch('/api/students/send-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send balance reminder');
      toast.success(data.message || 'Outstanding balance reminder sent successfully');
    } catch (err: any) {
      toast.error(err.message || 'Something went wrong');
    } finally {
      setSendingBalance(p => ({ ...p, [studentId]: false }));
    }
  }

  async function handleBulkActivate() {
    const targets = visibleStudents.filter(s => !s.user_id);
    if (targets.length === 0) {
      toast.info('No unactivated students in current view');
      return;
    }
    if (!confirm(`Activate ${targets.length} student(s) and send login credentials?`)) return;
    setBulkRunning(true);
    let ok = 0;
    let fail = 0;
    for (const s of targets) {
      try {
        const res = await fetch('/api/students/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: s.id, forceResend: false }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed');
        ok++;
        setDone(p => ({ ...p, [s.id]: true }));
      } catch {
        fail++;
      }
    }
    setBulkRunning(false);
    toast.success(`Done — ${ok} activated${fail > 0 ? `, ${fail} failed (check individually)` : ''}`);
    await load();
  }

  async function handleRepair() {
    setRepairing(true);
    try {
      // 1. Dry run to preview the impact.
      const previewRes = await fetch('/api/admin/backfill-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      const preview = await previewRes.json();
      if (!previewRes.ok) throw new Error(preview.error || 'Preview failed');

      const r = preview.report;
      const dupMoved = (r.duplicateSchoolsMerged ?? []).reduce(
        (acc: number, d: any) => acc + (d.studentsMoved || 0) + (d.usersMoved || 0), 0,
      );
      const confirmMsg =
        `Repair onboarding for existing records?\n\n` +
        `• Canonical school: ${preview.canonicalSchoolName}\n` +
        `• Duplicate online schools to merge: ${(r.duplicateSchoolsMerged ?? []).length} (${dupMoved} records repointed)\n` +
        `• School-less students to fix: ${r.schoollessStudentsFixed}\n` +
        `• Students to enrol into a learning path: ${r.studentsEnrolled}\n` +
        `• Summer students to assign a class: ${r.summerClassesAssigned}\n` +
        `• Parent accounts to create: ${r.parentAccountsCreated} · parent↔child links: ${r.parentLinksCreated}\n` +
        `${r.legacyCollisionsSkipped ? `• Legacy shared-email students skipped (need full re-onboard): ${r.legacyCollisionsSkipped}\n` : ''}` +
        `\nProceed?`;
      if (!confirm(confirmMsg)) { setRepairing(false); return; }

      // 2. Apply for real.
      const res = await fetch('/api/admin/backfill-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Repair failed');
      const dr = data.report;
      if (data.partial) {
        toast.error(
          `Repair partially completed. ${dr.errors?.length ?? 0} item(s) still need attention.`,
          { duration: 10000 },
        );
        await load();
        return;
      }
      toast.success(
        `Repair done — ${(dr.duplicateSchoolsMerged ?? []).length} school(s) merged, ` +
        `${dr.schoollessStudentsFixed} school-less fixed, ${dr.studentsEnrolled} enrolled, ` +
        `${dr.summerClassesAssigned} class(es) assigned, ${dr.parentLinksCreated} parent link(s).`,
        { duration: 7000 },
      );
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Repair failed');
    } finally {
      setRepairing(false);
    }
  }

  async function handleMigrateParents() {
    setMigratingParents(true);
    try {
      const previewRes = await fetch('/api/admin/migrate-legacy-parents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      const preview = await previewRes.json();
      if (!previewRes.ok) throw new Error(preview.error || 'Preview failed');
      const n = preview.report?.candidates ?? 0;
      if (n === 0) { toast.info('No legacy single-account parents found.'); setMigratingParents(false); return; }
      if (!confirm(`Split ${n} legacy single-account record(s) into separate parent + student accounts?\n\nEach student keeps a new @rillcod.com login and a parent account is created on the original email, then linked. Proceed?`)) {
        setMigratingParents(false); return;
      }
      const res = await fetch('/api/admin/migrate-legacy-parents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Migration failed');
      if (data.partial) {
        toast.error(
          `Migrated ${data.report?.migrated ?? 0} pair(s), but ${data.report?.skipped ?? 0} record(s) still need attention.`,
          { duration: 10000 },
        );
        await load();
        await loadHealth();
        return;
      }
      toast.success(`Migrated ${data.report?.migrated ?? 0} parent/student pair(s)${data.report?.skipped ? `, ${data.report.skipped} skipped` : ''}.`, { duration: 7000 });
      await load();
      await loadHealth();
    } catch (err: any) {
      toast.error(err.message || 'Migration failed');
    } finally {
      setMigratingParents(false);
    }
  }

  async function handleMergeDuplicates() {
    setMergingDupes(true);
    try {
      const previewRes = await fetch('/api/admin/merge-duplicate-students', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      const preview = await previewRes.json();
      if (!previewRes.ok) throw new Error(preview.error || 'Preview failed');
      if ((preview.duplicateGroups ?? 0) === 0) { toast.info('No duplicate students found — all clean.'); setMergingDupes(false); return; }
      if (!confirm(`Merge ${preview.duplicateRows} duplicate student record(s) across ${preview.duplicateGroups} child(ren)?\n\nThe oldest account is kept; submissions, attendance, grades and parent links are repointed onto it; extra logins are deactivated; duplicate rows are removed. Proceed?`)) {
        setMergingDupes(false); return;
      }
      const res = await fetch('/api/admin/merge-duplicate-students', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Merge failed');
      if (data.partial) {
        toast.error(
          `Merged ${data.merged ?? 0} duplicate(s), but ${data.errors?.length ?? 0} item(s) still need attention.`,
          { duration: 10000 },
        );
        await load();
        return;
      }
      toast.success(`Merged ${data.merged} duplicate(s) across ${data.duplicateGroups} child(ren); ${data.loginsDeactivated} extra login(s) deactivated.`, { duration: 7000 });
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Merge failed');
    } finally {
      setMergingDupes(false);
    }
  }

  if (authLoading || !profile) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] mobile-page-root">
        <div className="w-10 h-10 border-4 border-violet-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isStaff) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 mobile-page-root">
        <ExclamationTriangleIcon className="w-12 h-12 text-rose-600 dark:text-rose-400" />
        <p className="text-foreground font-semibold text-lg">Admin or teacher access required</p>
        <Link href="/dashboard" className="text-violet-600 dark:text-violet-400 hover:underline text-sm">Back to dashboard</Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-2 sm:py-6 space-y-6 mobile-page-root">
      <PeopleTabs />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Logins</h1>
          <p className="text-sm text-muted-foreground">{activatedCount} of {students.length} approved learners can log in.</p>
        </div>
        {notActivatedCount > 0 && (
          <button type="button" onClick={handleBulkActivate} disabled={bulkRunning} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {bulkRunning ? 'Making logins…' : `Make logins for all ${notActivatedCount}`}
          </button>
        )}
      </div>

      <PeopleTools
        search={search} onSearch={setSearch}
        labels={{ 'Can log in': 'Can log in', 'No login yet': 'No login yet' }}
        kinds={{ 'Can log in': activatedCount, 'No login yet': notActivatedCount }}
        kind={filter === 'activated' ? 'Can log in' : filter === 'not_activated' ? 'No login yet' : 'all'} total={students.length}
        onKind={(kind) => setFilter(kind === 'Can log in' ? 'activated' : kind === 'No login yet' ? 'not_activated' : 'all')}
        filters={[
          { key: 'school', label: 'School', value: schoolFilter, choices: distinctSchools.map((value) => ({ value, label: value })), onChange: setSchoolFilter },
          { key: 'type', label: 'Kind of enrolment', value: enrollType, onChange: setEnrollType, choices: [
            { value: 'school', label: 'Partner school' }, { value: 'in_person', label: 'In person' }, { value: 'online', label: 'Online' }, { value: 'special', label: 'Special programme' },
          ] },
        ]}
        onClear={() => { setSearch(''); setFilter('all'); setSchoolFilter('all'); setEnrollType('all'); }}
        count={visibleStudents.length} onRefresh={() => void load()} busy={loading}
      />

      {selectedIds.size > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-semibold text-foreground">
          <span className="mr-auto">{selectedIds.size} picked</span>
          <button type="button" onClick={() => setSelectedIds(new Set())} className={LOGIN_BUTTON}>Clear</button>
          <button type="button" disabled={bulkResending} onClick={() => void handleBulkResendSelected()} className="min-h-11 rounded-xl bg-primary px-4 text-primary-foreground disabled:opacity-50">{bulkResending ? 'Sending…' : 'Send logins'}</button>
        </div>
      )}

      <section aria-label="Logins" className="overflow-hidden rounded-2xl border border-border bg-card">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-border bg-muted/40 px-3 text-sm font-semibold text-foreground sm:px-4">
          <input type="checkbox" className="h-5 w-5 accent-primary" checked={allVisibleSelected} disabled={!visibleStudents.length}
            onChange={() => setSelectedIds((prev) => { const next = new Set(prev); visibleStudents.forEach((s) => { if (allVisibleSelected) next.delete(s.id); else next.add(s.id); }); return next; })} />
          Pick all {visibleStudents.length}
        </label>
        {!visibleStudents.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : 'Nobody matches. Try fewer letters, or clear the filters.'}</p> : (
          <ul className="divide-y divide-border">
            {visibleStudents.map((s) => {
              const active = !!s.user_id;
              const ask = (action: DispatchModalState['action']) => setDispatchModal({ isOpen: true, action, student: s, result: null });
              const mail = done[s.id] || s.credEmail?.status === 'sent' ? 'Email sent' : s.credEmail?.status === 'failed' ? 'Email failed' : s.credEmail ? 'Email waiting' : '';
              return (
                <li key={s.id} className="flex items-start gap-3 px-3 py-3 text-sm sm:px-4">
                  <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-primary" aria-label={`Pick ${s.full_name || 'learner'}`} checked={selectedIds.has(s.id)}
                    onChange={() => setSelectedIds((prev) => { const next = new Set(prev); if (next.has(s.id)) next.delete(s.id); else next.add(s.id); return next; })} />
                  <div className="min-w-0 flex-1 sm:flex sm:items-start sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-base font-bold text-foreground">{s.full_name || 'Learner'}</p>
                      <p className="break-words text-muted-foreground">{[s.section_class || s.grade_level, s.school_name].filter(Boolean).join(' · ') || 'No school'}</p>
                      <p className="break-all text-muted-foreground">{[s.student_email, s.parent_email && `Parent: ${s.parent_email}`, s.rc_code].filter(Boolean).join(' · ')}</p>
                      <p className="flex flex-wrap gap-x-3 font-semibold">
                        <span className={active ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}>{active ? 'Can log in' : 'No login yet'}</span>
                        {mail && <span className={mail === 'Email failed' ? 'text-rose-700 dark:text-rose-300' : 'text-muted-foreground'}>{mail}</span>}
                        {(s.status === 'paid' || s.status === 'partially_paid') && <span className="text-muted-foreground">{s.status === 'paid' ? 'Paid' : 'Part paid'}</span>}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-start gap-2 sm:mt-0 sm:max-w-md sm:justify-end">
                      <button type="button" disabled={sending[s.id]} onClick={() => ask(active ? 'resend' : 'activate')} className={active ? LOGIN_BUTTON : 'min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50'}>{active ? 'New password and send' : 'Make login and send'}</button>
                      <details>
                        <summary className={`${LOGIN_BUTTON} cursor-pointer list-none`}>More</summary>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" disabled={sendingWa[s.id]} onClick={() => ask('whatsapp')} className={LOGIN_BUTTON}>WhatsApp</button>
                          <button type="button" onClick={() => handleCopyQuick(s)} className={LOGIN_BUTTON}>Copy login</button>
                          {active && <button type="button" onClick={() => setLastCreatedCredentials({ studentId: s.id, studentName: s.full_name || 'Student', studentEmail: s.student_email || '', parentEmail: s.parent_email || undefined })} className={LOGIN_BUTTON}>See login</button>}
                          {active && <button type="button" onClick={() => void handlePrintCard(s)} className={LOGIN_BUTTON}>Print card</button>}
                          {isSpecialEnrollment(s.enrollment_type) && <button type="button" onClick={() => ask('receipt')} className={LOGIN_BUTTON}>Send receipt</button>}
                          {isSpecialEnrollment(s.enrollment_type) && <button type="button" onClick={() => ask('balance')} className={LOGIN_BUTTON}>Send balance</button>}
                        </div>
                      </details>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isAdmin && (
        <details className="rounded-2xl border border-border bg-card">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-sm font-semibold text-foreground">Things to put right{healthError ? ' (could not check)' : healthIssueCount > 0 ? ` (${healthIssueCount})` : ''}</summary>
          <div className="space-y-3 border-t border-border p-4">
            {healthError && <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-foreground">{healthError}<button type="button" onClick={() => void loadHealth()} className={LOGIN_BUTTON}>Try again</button></p>}
            {health && healthIssueCount === 0 && <p className="text-sm text-muted-foreground">Nothing needs you now.</p>}
            {health && <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {HEALTH_LISTS.filter(([key]) => (health[key] ?? 0) > 0).map(([key, label, href]) => (
                <li key={key}><Link href={href} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted">{label}<span className="text-amber-800 dark:text-amber-300">{health[key]}</span></Link></li>
              ))}
            </ul>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleRepair} disabled={repairing} className={LOGIN_BUTTON}>{repairing ? 'Working…' : 'Finish half-done registrations'}</button>
              <button type="button" onClick={handleMigrateParents} disabled={migratingParents} className={LOGIN_BUTTON}>{migratingParents ? 'Working…' : 'Join old parent accounts'}</button>
              <button type="button" onClick={handleMergeDuplicates} disabled={mergingDupes} className={LOGIN_BUTTON}>{mergingDupes ? 'Working…' : 'Join double learners'}</button>
            </div>
          </div>
        </details>
      )}

      {/* Copyable Credentials Modal */}
      {lastCreatedCredentials && (
        <div className="fixed inset-0 bg-foreground/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 z-50 animate-fade-in">
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-2xl max-w-md w-full p-4 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto mobile-page-root">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-lg font-black text-foreground">Login Details — {lastCreatedCredentials.studentName}</h3>
              <button
                onClick={() => setLastCreatedCredentials(null)}
                className="text-muted-foreground hover:text-foreground text-sm font-semibold transition-colors"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Parent and student account details. Existing passwords are never displayed. Use "Resend" to issue and email a fresh temporary password.
            </p>

            <div className="space-y-3">
              <div className="bg-muted/30 border border-border rounded-xl p-4 space-y-2 mobile-page-root">
                <p className="text-[10px] font-black uppercase tracking-widest text-violet-600 dark:text-violet-400">🎓 Student Account Details</p>
                <div className="text-xs space-y-1">
                  <p className="text-muted-foreground"><strong>Username / Email:</strong></p>
                  <p className="font-mono text-foreground select-all bg-background border border-border p-1.5 rounded break-all">{lastCreatedCredentials.studentEmail}</p>
                  <p className="text-muted-foreground mt-1"><strong>Temporary Password:</strong></p>
                  {lastCreatedCredentials.studentPassword ? (
                    <p className="font-mono text-amber-600 dark:text-amber-400 select-all bg-background border border-border p-1.5 rounded break-all">{lastCreatedCredentials.studentPassword}</p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic">Protected — use "Resend" to issue a fresh temporary password.</p>
                  )}
                </div>
              </div>

              {lastCreatedCredentials.parentEmail && (
                <div className="bg-muted/30 border border-border rounded-xl p-4 space-y-2 mobile-page-root">
                  <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">👨‍👩‍👧 Parent Account Details</p>
                  <div className="text-xs space-y-1">
                    <p className="text-muted-foreground"><strong>Username / Email:</strong></p>
                    <p className="font-mono text-foreground select-all bg-background border border-border p-1.5 rounded break-all">{lastCreatedCredentials.parentEmail}</p>
                    <p className="text-muted-foreground mt-1"><strong>Temporary Password:</strong></p>
                    {lastCreatedCredentials.parentPassword ? (
                      <p className="font-mono text-amber-600 dark:text-amber-400 select-all bg-background border border-border p-1.5 rounded break-all">{lastCreatedCredentials.parentPassword}</p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground italic">Protected — use "Resend" to issue a fresh temporary password.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {(() => {
              const lc = lastCreatedCredentials;
              const buildText = () => {
                let txt = `Rillcod Technologies login details for ${lc.studentName}\n\n`;
                txt += `🎓 Student Portal:\nEmail: ${lc.studentEmail}${lc.studentPassword ? `\nPassword: ${lc.studentPassword}` : ''}\n\n`;
                if (lc.parentEmail) {
                  txt += `👨‍👩‍👧 Parent Portal:\nEmail: ${lc.parentEmail}${lc.parentPassword ? `\nPassword: ${lc.parentPassword}` : ''}\n`;
                }
                txt += `\nLog in: ${typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com'}/login`;
                return txt;
              };
              return (
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(buildText())}`}
                    target="_blank" rel="noopener noreferrer"
                    className="px-4 py-2 bg-[#25D366] hover:brightness-110 text-foreground rounded-xl text-xs font-semibold transition-all"
                  >
                    Share on WhatsApp
                  </a>
                  <button
                    onClick={() => { navigator.clipboard.writeText(buildText()); toast.success('Login details copied'); }}
                    className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground border border-border rounded-xl text-xs font-semibold transition-colors"
                  >
                    Copy All
                  </button>
                  <button
                    onClick={() => { setLastCreatedCredentials(null); handleSend(lc.studentId ?? '', true); }}
                    disabled={!lc.studentId}
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    Resend (reset & email)
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Interactive Dispatch & Preview Bottom Sheet / Modal ── */}
      {dispatchModal && dispatchModal.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-[70] animate-fade-in">
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-border pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-xl border ${
                  dispatchModal.action === 'activate' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' :
                  dispatchModal.action === 'resend' ? 'bg-violet-500/10 border-violet-500/30 text-violet-600 dark:text-violet-400' :
                  dispatchModal.action === 'whatsapp' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' :
                  dispatchModal.action === 'receipt' ? 'bg-sky-500/10 border-sky-500/30 text-sky-600 dark:text-sky-400' :
                  'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                }`}>
                  {dispatchModal.action === 'activate' ? <KeyIcon className="w-5 h-5" /> :
                   dispatchModal.action === 'resend' ? <ArrowPathIcon className="w-5 h-5" /> :
                   dispatchModal.action === 'whatsapp' ? <ChatBubbleLeftRightIcon className="w-5 h-5" /> :
                   dispatchModal.action === 'receipt' ? <DocumentTextIcon className="w-5 h-5" /> :
                   <BanknotesIcon className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-foreground">
                    {dispatchModal.action === 'activate' ? 'Activate Student & Send Login' :
                     dispatchModal.action === 'resend' ? 'Reset Password & Resend Login' :
                     dispatchModal.action === 'whatsapp' ? 'Dispatch Login via WhatsApp & Email' :
                     dispatchModal.action === 'receipt' ? 'Send Official Payment Receipt' :
                     'Send Tuition Balance Reminder'}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {dispatchModal.student.full_name} · {dispatchModal.student.school_name || 'Rillcod Academy'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDispatchModal(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                title="Close"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Success state if already sent */}
            {dispatchModal.result ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 space-y-2">
                  <div className="flex items-center gap-2">
                    <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-sm font-bold">{dispatchModal.result.message}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Delivered to <strong className="text-foreground">{dispatchModal.result.destinationEmail}</strong> at {dispatchModal.result.sentAt}.
                  </p>
                </div>

                {/* If credentials were generated, show copyable credentials */}
                {dispatchModal.result.studentEmail && (
                  <div className="bg-muted/30 border border-border rounded-xl p-3.5 space-y-2 text-xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-violet-600 dark:text-violet-400">Issued Login Credentials</p>
                    <div className="space-y-1">
                      <p className="text-muted-foreground">Student Login: <span className="font-mono font-bold text-foreground select-all">{dispatchModal.result.studentEmail}</span></p>
                      {dispatchModal.result.studentPassword && (
                        <p className="text-muted-foreground">Temporary Password: <span className="font-mono font-bold text-amber-600 dark:text-amber-400 select-all">{dispatchModal.result.studentPassword}</span></p>
                      )}
                      {dispatchModal.result.parentEmail && (
                        <p className="text-muted-foreground">Parent Login: <span className="font-mono font-bold text-foreground select-all">{dispatchModal.result.parentEmail}</span></p>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  {dispatchModal.result.studentEmail && (
                    <button
                      type="button"
                      onClick={() => {
                        const r = dispatchModal.result!;
                        let txt = `Rillcod Technologies login details for ${dispatchModal.student.full_name}\n\n`;
                        txt += `🎓 Student Portal:\nEmail: ${r.studentEmail}${r.studentPassword ? `\nPassword: ${r.studentPassword}` : ''}\n\n`;
                        if (r.parentEmail) {
                          txt += `👨‍👩‍👧 Parent Portal:\nEmail: ${r.parentEmail}${r.parentPassword ? `\nPassword: ${r.parentPassword}` : ''}\n`;
                        }
                        txt += `\nLog in: ${typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com'}/login`;
                        navigator.clipboard.writeText(txt);
                        toast.success('Login details copied to clipboard');
                      }}
                      className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-bold text-foreground transition-colors"
                    >
                      Copy All Details
                    </button>
                  )}
                  {dispatchModal.result.studentEmail && (
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Rillcod Technologies login details for ${dispatchModal.student.full_name}\n\n🎓 Student Portal:\nEmail: ${dispatchModal.result.studentEmail}${dispatchModal.result.studentPassword ? `\nPassword: ${dispatchModal.result.studentPassword}` : ''}\n\nLog in: https://www.rillcod.com/login`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl bg-[#25D366] hover:brightness-110 text-foreground text-xs font-bold transition-all inline-flex items-center gap-1.5"
                    >
                      Share on WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDispatchModal(null)}
                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              /* Pre-send confirmation & live preview */
              <div className="space-y-3.5">
                {/* Routing info */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl border border-border bg-muted/20">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Recipient</p>
                    <p className="font-bold text-foreground truncate">{dispatchModal.student.full_name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{dispatchModal.student.school_name || 'School not set'}</p>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border bg-muted/20">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Destination Email</p>
                    <p className="font-bold text-foreground truncate font-mono text-[11px]">
                      {dispatchModal.student.parent_email || dispatchModal.student.student_email || 'No email on file'}
                    </p>
                    <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-primary/10 text-primary">
                      {dispatchModal.student.parent_email ? 'Parent Inbox' : 'Student Inbox'}
                    </span>
                  </div>
                </div>

                {/* Impact Notice */}
                {dispatchModal.action === 'resend' && (
                  <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <ExclamationTriangleIcon className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>Password Reset Confirmation</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Confirming will generate a <strong>fresh temporary password</strong>, update the database record, and deliver the new login details to the parent. Any previous password will be invalidated.
                    </p>
                  </div>
                )}
                {dispatchModal.action === 'activate' && (
                  <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <BoltIcon className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>New Account Creation</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      This will create a new <code className="text-foreground">@rillcod.com</code> portal account, link it to the parent profile, issue a digital student ID card, and email initial login credentials.
                    </p>
                  </div>
                )}

                {/* Email Live Preview Container */}
                <div className="border border-border rounded-xl overflow-hidden bg-background">
                  <div className="px-3.5 py-2 border-b border-border bg-muted/30 flex items-center justify-between text-[11px]">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <EnvelopeIcon className="w-3.5 h-3.5 text-primary" />
                      <span>Live Message Preview</span>
                    </div>
                    <span className="text-[10px] font-bold text-muted-foreground/60 uppercase">support@rillcod.com</span>
                  </div>
                  <div className="p-3.5 space-y-2 text-xs">
                    <div className="border-b border-border/40 pb-2">
                      <p className="text-[11px] text-muted-foreground">
                        <strong className="text-foreground">Subject: </strong>
                        {dispatchModal.action === 'activate'
                          ? 'Your Rillcod Technologies Parent & Student Login Details'
                          : dispatchModal.action === 'resend'
                          ? 'Your Rillcod Technologies Parent & Student Login Details (Password Reset)'
                          : dispatchModal.action === 'whatsapp'
                          ? 'Your Rillcod Technologies Login Credentials'
                          : dispatchModal.action === 'receipt'
                          ? 'Payment Receipt — Rillcod Technologies'
                          : 'Outstanding Tuition Balance Reminder — Rillcod Technologies'}
                      </p>
                    </div>

                    <div className="space-y-1.5 text-muted-foreground text-[11px]">
                      <p>Dear Parent / Guardian of <strong className="text-foreground">{dispatchModal.student.full_name}</strong>,</p>
                      {dispatchModal.action === 'receipt' ? (
                        <p>Thank you for your confirmed payment. An official receipt has been issued and linked to your student's profile.</p>
                      ) : dispatchModal.action === 'balance' ? (
                        <p>This is a friendly reminder regarding the outstanding tuition balance for {dispatchModal.student.full_name}. Please check your parent portal to complete payment.</p>
                      ) : (
                        <>
                          <p>Below are the portal login details to access lessons, class materials, and track academic progress:</p>
                          <div className="p-2 rounded-lg bg-muted/40 border border-border space-y-1 font-mono text-[10px]">
                            <p>🎓 Student: <span className="text-foreground font-bold">{dispatchModal.student.student_email || 'student@rillcod.com'}</span></p>
                            <p>🔑 Password: <span className="text-amber-600 dark:text-amber-400 font-bold">[Generated temporary password]</span></p>
                            {dispatchModal.student.parent_email && (
                              <p>👨‍👩‍👧 Parent: <span className="text-foreground font-bold">{dispatchModal.student.parent_email}</span></p>
                            )}
                            <p>🌐 Login: <span className="text-primary font-bold">https://www.rillcod.com/login</span></p>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer Controls */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                  <button
                    type="button"
                    disabled={dispatching}
                    onClick={() => setDispatchModal(null)}
                    className="px-4 py-2 rounded-xl border border-border bg-muted/30 hover:bg-muted text-xs font-bold text-foreground transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={dispatching}
                    onClick={() => executeDispatch(dispatchModal)}
                    className={`px-4 py-2 rounded-xl text-xs font-black transition-colors shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 ${
                      dispatchModal.action === 'activate'
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : dispatchModal.action === 'resend'
                        ? 'bg-violet-600 hover:bg-violet-500 text-white'
                        : dispatchModal.action === 'whatsapp'
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-primary hover:bg-primary/90 text-primary-foreground'
                    }`}
                  >
                    {dispatching ? (
                      <>
                        <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending...</span>
                      </>
                    ) : (
                      <>
                        <PaperAirplaneIcon className="w-3.5 h-3.5" />
                        <span>
                          {dispatchModal.action === 'activate' ? 'Confirm & Activate' :
                           dispatchModal.action === 'resend' ? 'Confirm & Resend' :
                           dispatchModal.action === 'whatsapp' ? 'Confirm & Send' :
                           'Confirm & Send Email'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
