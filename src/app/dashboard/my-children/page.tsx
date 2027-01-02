'use client';

import { useAuth } from '@/contexts/auth-context';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import Link from 'next/link';
import {
  AcademicCapIcon, DocumentChartBarIcon, ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon, BanknotesIcon, TrophyIcon,
  BuildingOfficeIcon, UserIcon, ArrowRightIcon, HeartIcon,
  ExclamationTriangleIcon,
} from '@/lib/icons';
import { RadialRing, GaugeBar, CHART_COLORS } from '@/components/charts';
import { parentInactiveLearnerHint } from '@/lib/parents/enrollment-label';
import { accessCardCodeForStudent, formatAccessCardCodeInput, resolveResultCheckTarget } from '@/lib/access-card-code';
import ClassReplays from '@/components/live-session/ClassReplays';
import { LearnerDetails } from '@/components/people/LearnerDetails';
import { fetchActionJson } from '@/lib/async-timeout';

interface Child {
  id: string;
  full_name: string;
  school_name: string | null;
  grade_level: string | null;
  current_class: string | null;
  section: string | null;
  status: string;
  gender: string | null;
  date_of_birth: string | null;
  enrollment_type: string | null;
  parent_relationship: string | null;
  created_at: string;
  user_id?: string | null;
  enrollment_label?: string;
  is_enrollment_active?: boolean;
  lifecycle?: FamilyLifecycleState;
}

interface FamilyLifecycleState {
  identity: 'matched';
  claim: 'complete';
  consent: 'not_required' | 'complete' | 'action_available' | 'status_unavailable';
  finance: 'clear' | 'action_available';
  access: 'available';
  nextAction: {
    kind: 'complete_form' | 'review_finance' | 'contact_school' | 'view_overview' | 'retry';
    label: string;
    description: string;
    href: string;
    owner: 'parent' | 'school' | 'system';
  };
}

interface ChildStats {
  attendancePct: number | null;
  lastGrade: string | null;
  unpaidInvoices: number;
  certificates: number;
  teacherName: string | null;
  teacherPhone: string | null;
}

function calcAge(dob: string | null): string | null {
  if (!dob) return null;
  const diff = Date.now() - new Date(dob).getTime();
  const age = Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
  return `${age} yrs`;
}

const QUICK_LINKS = (id: string) => [
  { label: 'Scheme of work', href: `/dashboard/scheme-of-work?child=${id}`, icon: AcademicCapIcon, color: 'bg-primary/20 text-primary', hover: 'group-hover/link:bg-primary/30' },
  { label: 'Report Cards', href: `/dashboard/parent-results?student=${id}`, icon: DocumentChartBarIcon, color: 'bg-primary/20 text-primary', hover: 'group-hover/link:bg-primary/30' },
  { label: 'Attendance', href: `/dashboard/parent-attendance?student=${id}`, icon: ClipboardDocumentCheckIcon, color: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400', hover: 'group-hover/link:bg-emerald-500/30' },
  { label: 'Grades', href: `/dashboard/parent-grades?student=${id}`, icon: ClipboardDocumentListIcon, color: 'bg-primary/20 text-primary', hover: 'group-hover/link:bg-primary/30' },
  { label: 'Invoices', href: `/dashboard/parent-invoices?student=${id}`, icon: BanknotesIcon, color: 'bg-rose-500/20 text-rose-600 dark:text-rose-400', hover: 'group-hover/link:bg-rose-500/30' },
  { label: 'Certificates', href: '/dashboard/certificates', icon: TrophyIcon, color: 'bg-amber-500/20 text-amber-600 dark:text-amber-400', hover: 'group-hover/link:bg-amber-500/30' },
];

interface ActivityEvent {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  date: string;
  icon: string;
  color: string;
  childName?: string;
}

const COLOR_MAP: Record<string, string> = {
  emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400',
  rose: 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400',
  primary: 'bg-primary/10 border-primary/20 text-primary',
  amber: 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400',
  sky: 'bg-sky-500/10 border-sky-500/20 text-sky-600 dark:text-sky-400',
};

export default function MyChildrenPage() {
  const { profile } = useAuth();
  const profileId = profile?.id;
  const profileRole = profile?.role;
  const [children, setChildren] = useState<Child[]>([]);
  const [loading, setLoading] = useState(true);
  const [statsMap, setStatsMap] = useState<Record<string, ChildStats>>({});
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>([]);
  const [activityLimit, setActivityLimit] = useState(25);
  const [activityLoading, setActivityLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [consentError, setConsentError] = useState('');
  const [consentAccessUnaffected, setConsentAccessUnaffected] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [showLinkSibling, setShowLinkSibling] = useState(false);
  const [siblingCode, setSiblingCode] = useState('');
  const [siblingRelationship, setSiblingRelationship] = useState('Guardian');
  const [siblingGender, setSiblingGender] = useState<'' | 'male' | 'female'>('');
  const [siblingAge, setSiblingAge] = useState('');
  const [siblingBusy, setSiblingBusy] = useState(false);
  const [siblingError, setSiblingError] = useState('');
  const [siblingSuccess, setSiblingSuccess] = useState('');
  const [siblingPreview, setSiblingPreview] = useState<{
    loading: boolean;
    found?: boolean;
    error?: string;
    displayName?: string;
    schoolName?: string | null;
    classLabel?: string | null;
    alreadyLinkedToChild?: boolean;
    alreadyLinkedToOtherParent?: boolean;
    recordGaps?: { needsGender?: boolean; needsAge?: boolean };
  }>({ loading: false });
  const [siblingSuggestions, setSiblingSuggestions] = useState<Array<{
    id: string;
    full_name: string;
    section_class: string | null;
    school_name: string | null;
    matched_on: 'email' | 'phone' | 'name';
    reason: string;
    lead_id?: string;
  }>>([]);
  const [suggestionBusyId, setSuggestionBusyId] = useState<string | null>(null);
  const [pendingConsent, setPendingConsent] = useState<Array<{
    studentUserId: string;
    childName: string;
    schoolName: string | null;
    formUrl: string | null;
    formTitle: string | null;
    formId: string;
    formType: string | null;
  }>>([]);

  useEffect(() => {
    if (!profileId || profileRole !== 'parent') return;
    fetch('/api/parents/child-suggestions', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!json || !Array.isArray(json.suggestions)) return;
        setSiblingSuggestions(
          json.suggestions.filter((s: any) => s?.id && !s.already_linked && !s.linked_to_current_parent),
        );
      })
      .catch(() => {});
  }, [profileId, profileRole, refreshKey]);

  useEffect(() => {
    const resolved = resolveResultCheckTarget(siblingCode) || siblingCode.trim();
    if (!showLinkSibling || resolved.replace(/[^A-Z0-9]/gi, '').length < 6) {
      setSiblingPreview({ loading: false });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSiblingPreview({ loading: true });
      fetch(`/api/parent-claim/session-link?code=${encodeURIComponent(resolved)}`, { cache: 'no-store' })
        .then(async (res) => {
          const json = await res.json().catch(() => ({}));
          if (cancelled) return;
          if (!res.ok || !json?.found) {
            setSiblingPreview({
              loading: false,
              found: false,
              error: json?.error || 'We did not find that number. Please look at the card and type it again.',
            });
            return;
          }
          setSiblingPreview({
            loading: false,
            found: true,
            displayName: json.student?.displayName || 'Student',
            schoolName: json.student?.schoolName || null,
            classLabel: json.student?.classLabel || null,
            alreadyLinkedToChild: Boolean(json.loggedInParent?.alreadyLinkedToChild),
            alreadyLinkedToOtherParent: Boolean(json.alreadyLinkedToOtherParent),
            recordGaps: json.recordGaps ?? undefined,
          });
        })
        .catch(() => {
          if (!cancelled) setSiblingPreview({ loading: false });
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [siblingCode, showLinkSibling]);

  async function handleLinkSiblingSubmit(e: React.FormEvent) {
    e.preventDefault();
    const resolved = resolveResultCheckTarget(siblingCode) || siblingCode.trim();
    if (!resolved) {
      setSiblingError('Enter the 8-character RC student number on your child’s card.');
      return;
    }
    setSiblingBusy(true);
    setSiblingError('');
    setSiblingSuccess('');
    try {
      const { response, data } = await fetchActionJson<{
        error?: string;
        childName?: string | null;
        siblingsLinked?: number;
        siblingNames?: string[];
      }>('/api/parent-claim/session-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: resolved,
          relationship: siblingRelationship,
          childGender: siblingGender || undefined,
          childAge: siblingAge || undefined,
        }),
      });
      if (!response.ok) {
        setSiblingError(data?.error || 'Could not link this student card right now.');
        return;
      }
      const extraCount = data.siblingsLinked ?? 0;
      const extraText = extraCount > 0
        ? ` We also linked ${extraCount} matching sibling${extraCount !== 1 ? 's' : ''}${data.siblingNames?.length ? ` (${data.siblingNames.join(', ')})` : ''}!`
        : '';
      setSiblingSuccess(`✓ ${data.childName || 'Child'} is now linked to your family account.${extraText}`);
      setSiblingCode('');
      setSiblingGender('');
      setSiblingAge('');
      setSiblingPreview({ loading: false });
      setRefreshKey((k) => k + 1);
    } catch {
      setSiblingError('Could not connect right now. Check your connection and try again.');
    } finally {
      setSiblingBusy(false);
    }
  }

  async function handleConfirmSuggestedSibling(item: {
    id: string;
    full_name: string;
    matched_on: 'email' | 'phone' | 'name';
    lead_id?: string;
  }) {
    setSuggestionBusyId(item.id);
    setSiblingError('');
    setSiblingSuccess('');
    try {
      const res = await fetch('/api/parents/child-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_portal_id: item.id, lead_id: item.lead_id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSiblingError(json?.error || 'Could not confirm this sibling right now.');
        return;
      }
      setSiblingSuggestions((prev) => prev.filter((s) => s.id !== item.id));
      if (json.linked) {
        setSiblingSuccess(`✓ ${item.full_name} is now linked to your family account.`);
        setRefreshKey((k) => k + 1);
      } else {
        setSiblingSuccess(`Request sent — our team will verify and link ${item.full_name} shortly.`);
      }
    } catch {
      setSiblingError('Could not confirm right now. Please try again.');
    } finally {
      setSuggestionBusyId(null);
    }
  }

  useEffect(() => {
    if (!profileId || profileRole !== 'parent') return;
    setConsentError('');
    setConsentAccessUnaffected(false);
    fetch('/api/parents/pending-consent')
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const error = new Error(data.error || 'School forms could not be checked.') as Error & { accessUnaffected?: boolean };
          error.accessUnaffected = data.accessUnaffected === true;
          throw error;
        }
        return data;
      })
      .then(data => setPendingConsent(data.pending ?? []))
      .catch(error => {
        console.error('Failed to load optional school forms:', error);
        setConsentError(error instanceof Error ? error.message : 'School forms could not be checked.');
        setConsentAccessUnaffected(!(error instanceof Error) || (error as Error & { accessUnaffected?: boolean }).accessUnaffected !== false);
      });
  }, [profileId, profileRole, refreshKey]);

  useEffect(() => {
    if (!profileId || profileRole !== 'parent') return;
    setLoading(true);
    setSummaryError('');
    setActivityError('');
    fetch('/api/parents/portal?section=summary')
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Your linked learners could not be loaded.');
        return data;
      })
      .then(async data => {
        const list = (data.children ?? []) as (Child & { stats: ChildStats })[];
        setChildren(list);

        const stats: Record<string, ChildStats> = {};
        list.forEach(c => {
          stats[c.id] = c.stats;
        });
        setStatsMap(stats);
        setLoading(false);

        // Fetch activity feed for all children
        if (list.length > 0) {
          setActivityLoading(true);
          try {
            const activityResults = await Promise.all(
              list.map(c =>
                fetch(`/api/parents/portal?section=activity&child_id=${c.id}`)
                  .then(async r => {
                    const data = await r.json().catch(() => ({}));
                    if (!r.ok) throw new Error(data.error || `Recent activity for ${c.full_name} could not be loaded.`);
                    return data;
                  })
                  .then(d => (d.events ?? []).map((e: ActivityEvent) => ({ ...e, childName: c.full_name })))
                  .catch(error => {
                    console.error('Failed to load learner activity:', error);
                    setActivityError('Some recent activity could not be refreshed. Learner records and reports remain available.');
                    return [];
                  })
              )
            );
            const allEvents: ActivityEvent[] = activityResults.flat();
            allEvents.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            // Keep them all: the heading promises 90 days, and cutting to 25
            // here meant a parent with several children silently lost the rest.
            setActivityEvents(allEvents);
          } finally {
            setActivityLoading(false);
          }
        }
      })
      .catch(err => {
        console.error('Failed to load summary:', err);
        setSummaryError(err instanceof Error ? err.message : 'Your linked learners could not be loaded.');
        setLoading(false);
      });
  }, [profileId, profileRole, refreshKey]);

  if (profile?.role !== 'parent') {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground text-sm">Access restricted to parent accounts.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {summaryError ? (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-rose-700 dark:text-rose-300">{summaryError}</p>
          <button
            type="button"
            onClick={() => setRefreshKey(key => key + 1)}
            className="min-h-11 shrink-0 rounded-lg bg-primary px-4 py-2 text-xs font-black text-primary-foreground"
          >
            Try again
          </button>
        </div>
      ) : null}

      {consentError ? (
        <div role="status" className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {consentError}{consentAccessUnaffected ? ' Reports and portal access are unaffected.' : ''}
          </p>
          <button
            type="button"
            onClick={() => setRefreshKey(key => key + 1)}
            className="min-h-11 shrink-0 rounded-lg border border-border px-4 py-2 text-xs font-black"
          >
            Refresh forms
          </button>
        </div>
      ) : null}

      {/* Welcome hero */}
      <div className="relative bg-card border border-border overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-transparent pointer-events-none" />
        <div className="relative px-6 py-6 flex items-start gap-4">
          <div className="w-12 h-12 bg-gradient-to-br from-primary to-primary flex items-center justify-center flex-shrink-0 shadow-lg">
            <HeartIcon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground tracking-tight">
              Welcome, {profile.full_name?.split(' ')[0] ?? 'Parent'}
            </h1>
            <p className="text-sm text-muted-foreground mt-1 max-w-lg">
              You are an essential part of your child's learning journey. Your involvement, encouragement,
              and support make a real difference in their success at Rillcod Technologies.
            </p>
            <div className="flex flex-wrap gap-6 mt-5">
              {(() => {
                const attVals = Object.values(statsMap).filter(s => s.attendancePct != null);
                const avgAtt = attVals.length > 0 ? Math.round(attVals.reduce((a, s) => a + (s.attendancePct ?? 0), 0) / attVals.length) : null;
                const unpaid = Object.values(statsMap).reduce((a, s) => a + s.unpaidInvoices, 0);
                return (
                  <>
                    <RadialRing value={children.length} max={Math.max(children.length, 5)} size={64} strokeWidth={6} color={CHART_COLORS.primary} label="Enrolled" subLabel="children" />
                    {avgAtt != null && <RadialRing value={avgAtt} max={100} size={64} strokeWidth={6} color={avgAtt >= 70 ? CHART_COLORS.emerald : CHART_COLORS.rose} label={`${avgAtt}%`} subLabel="avg attendance" />}
                    {unpaid > 0 && (
                      <div className="flex flex-col items-center gap-1">
                        <div className="w-16 h-16 border-2 border-rose-500/40 bg-rose-500/10 flex items-center justify-center">
                          <span className="text-2xl font-black text-rose-600 dark:text-rose-400">{unpaid}</span>
                        </div>
                        <p className="text-[9px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">Unpaid</p>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {pendingConsent.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3 mobile-page-root">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-muted-foreground flex-shrink-0 mt-0.5" />
            <div className="space-y-2 flex-1">
              <p className="text-sm font-black text-foreground">Optional school forms</p>
              <p className="text-xs text-muted-foreground">
                Your school has forms you can fill in if you wish — they are not required for results or portal access.
              </p>
              <ul className="space-y-2">
                {pendingConsent.map(item => (
                  <li key={`${item.studentUserId}-${item.formId}`} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      {item.childName}{item.schoolName ? ` · ${item.schoolName}` : ''}
                    </span>
                    {item.formUrl ? (
                      <a
                        href={item.formUrl}
                        className="text-[10px] font-black uppercase tracking-widest text-primary hover:underline whitespace-nowrap"
                      >
                        Open {item.formTitle || 'form'} →
                      </a>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">Contact the school for the form link</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {siblingSuccess ? (
        <div role="status" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-200">{siblingSuccess}</p>
          <button
            type="button"
            onClick={() => setSiblingSuccess('')}
            className="self-start sm:self-center text-xs font-black text-emerald-700 dark:text-emerald-300 hover:underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {siblingSuggestions.length > 0 && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3 mobile-page-root">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-black text-foreground">
                Sibling{siblingSuggestions.length > 1 ? 's' : ''} found matching your details
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Link your other child{siblingSuggestions.length > 1 ? 'ren' : ''} in one tap so all siblings appear together under this login.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {siblingSuggestions.map((item) => (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-foreground">{item.full_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {[item.school_name, item.section_class, item.reason].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={suggestionBusyId === item.id}
                  onClick={() => void handleConfirmSuggestedSibling(item)}
                  className="min-h-9 shrink-0 rounded-lg bg-primary px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {suggestionBusyId === item.id
                    ? 'Linking…'
                    : item.matched_on === 'name'
                      ? 'Request Link'
                      : 'Link Sibling'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-foreground tracking-tight">My Children</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            All children linked to your parent account{children.length > 1 ? ` (${children.length} siblings)` : ''}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowLinkSibling((v) => !v);
            setSiblingError('');
          }}
          className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-black uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          {showLinkSibling ? 'Close Card Linker' : `+ Link ${children.length > 0 ? 'Another Child / Sibling' : 'Child by RC Card'}`}
        </button>
      </div>

      {showLinkSibling && (
        <form
          onSubmit={handleLinkSiblingSubmit}
          className="rounded-2xl border border-primary/30 bg-card p-5 space-y-4 shadow-sm"
        >
          <div className="space-y-1">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">
              Instant Family Card Link
            </p>
            <h3 className="text-sm font-black text-foreground">
              Enter your child or sibling&apos;s RC number
            </h3>
            <p className="text-xs text-muted-foreground">
              Because you are already signed in, entering their RC code links them straight to your family account — no extra verification code needed.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 flex items-center overflow-hidden rounded-xl border border-border bg-background focus-within:border-primary">
              <span className="pl-3.5 text-sm font-black tracking-wider text-primary">RC-</span>
              <input
                type="text"
                value={siblingCode}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw.includes('/') || raw.toLowerCase().startsWith('http')) {
                    const extracted = resolveResultCheckTarget(raw);
                    setSiblingCode(extracted ? formatAccessCardCodeInput(extracted) : formatAccessCardCodeInput(raw));
                  } else {
                    setSiblingCode(formatAccessCardCodeInput(raw));
                  }
                  setSiblingError('');
                }}
                placeholder="1234-5678"
                maxLength={64}
                className="w-full bg-transparent px-3 py-2.5 text-sm font-black tracking-[0.18em] text-foreground outline-none placeholder:tracking-normal"
              />
            </div>
            <select
              value={siblingRelationship}
              onChange={(e) => setSiblingRelationship(e.target.value)}
              aria-label="Relationship to child"
              className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
            >
              {['Guardian', 'Father', 'Mother', 'Other'].map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {siblingPreview.loading && (
            <p className="text-xs text-muted-foreground">Checking student RC code…</p>
          )}

          {siblingPreview.found && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-emerald-800 dark:text-emerald-200">
                  ✓ Matched: {siblingPreview.displayName}
                </p>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {[siblingPreview.schoolName, siblingPreview.classLabel].filter(Boolean).join(' · ') || 'Rillcod Technologies'}
                </span>
              </div>
              {siblingPreview.alreadyLinkedToChild && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  This child is already linked to your account.
                </p>
              )}
              {siblingPreview.alreadyLinkedToOtherParent && (
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  This child is already linked to another parent login. Contact your school to add you as an additional guardian.
                </p>
              )}
            </div>
          )}

          {siblingPreview.found === false && siblingPreview.error && (
            <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{siblingPreview.error}</p>
          )}

          {(siblingPreview.recordGaps?.needsGender || siblingPreview.recordGaps?.needsAge) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {siblingPreview.recordGaps?.needsGender && (
                <select
                  value={siblingGender}
                  onChange={(e) => setSiblingGender(e.target.value as '' | 'male' | 'female')}
                  className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">Child&apos;s gender (required) *</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              )}
              {siblingPreview.recordGaps?.needsAge && (
                <input
                  type="number"
                  min={3}
                  max={25}
                  value={siblingAge}
                  onChange={(e) => setSiblingAge(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="Child's age (required) *"
                  className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              )}
            </div>
          )}

          {siblingError && (
            <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-400">
              {siblingError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={siblingBusy || Boolean(siblingPreview.alreadyLinkedToChild) || Boolean(siblingPreview.alreadyLinkedToOtherParent)}
              className="min-h-11 rounded-xl bg-primary px-5 py-2.5 text-xs font-black uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {siblingBusy ? 'Linking…' : 'Link to My Family Account →'}
            </button>
            <button
              type="button"
              onClick={() => setShowLinkSibling(false)}
              className="min-h-11 rounded-xl border border-border px-4 py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="bg-card border border-border p-6 animate-pulse h-48" />
          ))}
        </div>
      )}

      {!loading && !summaryError && children.length === 0 && (
        <div className="bg-card border border-border p-8 sm:p-12 text-center">
          <AcademicCapIcon className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm font-black text-foreground uppercase tracking-wider">No children linked</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto mobile-page-root">
            Claim your child with a report QR code, or ask your school to link their enrolment to this parent account.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row gap-2 justify-center">
            <Link
              href="/parent-claim"
              className="inline-flex items-center justify-center px-4 py-2.5 bg-primary text-primary-foreground text-xs font-black rounded-xl hover:bg-primary/90 transition-colors"
            >
              Claim my child
            </Link>
            <Link
              href="/dashboard/feedback"
              className="inline-flex items-center justify-center px-4 py-2.5 bg-muted border border-border text-foreground text-xs font-black rounded-xl hover:bg-muted/80 transition-colors"
            >
              Contact support
            </Link>
          </div>
        </div>
      )}

      {!loading && children.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {children.map(child => {
            const s = statsMap[child.id];
            const age = calcAge(child.date_of_birth);

            return (
              <div key={child.id} className="bg-card border border-border overflow-hidden hover:border-primary/30 transition-all group">

                {/* Card header */}
                <div className="px-6 py-5 flex items-start gap-4">
                  <div className="w-12 h-12 bg-gradient-to-br from-primary to-primary flex items-center justify-center flex-shrink-0">
                    <AcademicCapIcon className="w-6 h-6 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-black text-foreground">{child.full_name}</h2>
                      <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 border ${child.is_enrollment_active !== false
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                        }`}>
                        {child.enrollment_label ?? 'Active'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5">
                      {child.school_name && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <BuildingOfficeIcon className="w-3 h-3" /> {child.school_name}
                        </span>
                      )}
                      {child.grade_level && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <AcademicCapIcon className="w-3 h-3" /> {child.grade_level}
                        </span>
                      )}
                      {age && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <UserIcon className="w-3 h-3" /> {age}
                        </span>
                      )}
                      {child.parent_relationship && (
                        <span className="text-xs text-primary font-bold">{child.parent_relationship}</span>
                      )}
                      {child.user_id && (
                        <Link
                          href={`/result-check/${encodeURIComponent(accessCardCodeForStudent(child.user_id))}`}
                          className="text-[11px] font-mono font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded hover:bg-primary/20 transition-colors"
                          title="Open verified result card"
                        >
                          {accessCardCodeForStudent(child.user_id)}
                        </Link>
                      )}
                      {s?.teacherName && (
                        <span className="text-xs text-primary flex items-center gap-1" title={s.teacherPhone ?? undefined}>
                          <UserIcon className="w-3 h-3" /> Teacher: {s.teacherName}
                        </span>
                      )}
                    </div>
                    {child.is_enrollment_active === false ? (
                      <p className="mt-2 text-[11px] leading-5 text-amber-800 dark:text-amber-200">
                        {parentInactiveLearnerHint()}
                      </p>
                    ) : null}
                  </div>
                </div>

                {child.user_id && (
                  <div className="px-4 pb-4">
                    <LearnerDetails
                      key={`${child.gender}:${child.date_of_birth}`}
                      learner={{ id: child.user_id, full_name: child.full_name, gender: child.gender?.trim().toLowerCase() || null, date_of_birth: /-01-01$/.test(child.date_of_birth ?? '') ? null : child.date_of_birth }}
                      onSaved={(next) => setChildren((all) => all.map((c) => (c.id === child.id ? { ...c, gender: next.gender, date_of_birth: next.date_of_birth ?? c.date_of_birth } : c)))}
                    />
                  </div>
                )}

                {child.lifecycle && child.lifecycle.nextAction.kind !== 'view_overview' && (
                  <div className={`mx-4 mb-4 rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between ${child.lifecycle.nextAction.kind === 'retry'
                    ? 'border-amber-500/30 bg-amber-500/10'
                    : 'border-primary/20 bg-primary/5'
                    }`}>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Next step</p>
                      <p className="mt-0.5 text-xs text-foreground">{child.lifecycle.nextAction.description}</p>
                    </div>
                    <a
                      href={child.lifecycle.nextAction.href}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[10px] font-black uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
                    >
                      {child.lifecycle.nextAction.label}
                      <ArrowRightIcon className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}

                {/* Stats strip — visual ring charts */}
                {s && (
                  <div className="border-t border-border p-4 space-y-4 mobile-page-root">
                    {/* Radial rings row */}
                    <div className="flex items-center justify-around">
                      {s.attendancePct == null ? (
                        <div className="flex flex-col items-center gap-1">
                          <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-[7px] border-border text-sm font-black text-muted-foreground">—</div>
                          <p className="text-xs font-black text-foreground">Attendance</p>
                          <p className="text-[10px] text-muted-foreground">Not measured</p>
                        </div>
                      ) : (
                        <RadialRing
                          value={s.attendancePct}
                          max={100}
                          size={72}
                          strokeWidth={7}
                          color={s.attendancePct >= 70 ? CHART_COLORS.emerald : CHART_COLORS.rose}
                          label="Attendance"
                        />
                      )}
                      <RadialRing
                        value={
                          s.lastGrade?.startsWith('A') ? 90 :
                            s.lastGrade?.startsWith('B') ? 75 :
                              s.lastGrade?.startsWith('C') ? 60 :
                                s.lastGrade?.startsWith('D') ? 45 : 0
                        }
                        max={100}
                        size={72}
                        strokeWidth={7}
                        color={
                          s.lastGrade?.startsWith('A') ? CHART_COLORS.emerald :
                            s.lastGrade?.startsWith('B') ? CHART_COLORS.blue :
                              s.lastGrade?.startsWith('C') ? CHART_COLORS.amber :
                                CHART_COLORS.rose
                        }
                        label={s.lastGrade ?? 'Grade'}
                        subLabel="Last result"
                      />
                      <div className="flex flex-col items-center gap-2">
                        <div className={`text-2xl font-black ${s.certificates > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                          {s.certificates}
                        </div>
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Certs</p>
                        {s.unpaidInvoices > 0 && (
                          <div className="flex items-center gap-1 bg-rose-500/10 border border-rose-500/20 px-2 py-1">
                            <ExclamationTriangleIcon className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                            <span className="text-[9px] font-black text-rose-600 dark:text-rose-400">{s.unpaidInvoices} unpaid</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Attendance gauge bar */}
                    {s.attendancePct != null && (
                      <GaugeBar
                        value={s.attendancePct}
                        label="Attendance rate"
                        color={s.attendancePct >= 75 ? CHART_COLORS.emerald : s.attendancePct >= 50 ? CHART_COLORS.amber : CHART_COLORS.rose}
                        height={4}
                      />
                    )}
                  </div>
                )}

                {/* Quick links — 3 cols on phones, 5 on larger screens */}
                <div className="grid grid-cols-3 sm:grid-cols-5 border-t border-border">
                  {QUICK_LINKS(child.id).map(({ label, href, icon: Icon, color, hover }) => (
                    <Link key={label} href={href}
                      className="flex flex-col items-center gap-2 py-3 px-1.5 hover:bg-white/5 transition-all border-r border-border last:border-r-0 group/link">
                      <span className={`w-8 h-8 rounded-sm flex items-center justify-center ${color} ${hover} transition-colors`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-[9px] sm:text-[8px] font-black uppercase tracking-wider text-center leading-tight text-muted-foreground group-hover/link:text-foreground transition-colors">{label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Activity Feed ──────────────────────────────────────────── */}
      {!loading && children.length > 0 && (
        <div className="bg-card border border-border overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-base">📡</span>
              <div>
                <h3 className="text-sm font-black text-foreground tracking-tight">Recent Activity</h3>
                <p className="text-[10px] text-muted-foreground">What your child{children.length > 1 ? 'ren have' : ' has'} been doing in the last 90 days</p>
              </div>
            </div>
            {activityLoading && <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />}
          </div>

          {activityError ? (
            <p role="status" className="border-b border-amber-500/20 bg-amber-500/10 px-5 py-3 text-xs text-muted-foreground">
              {activityError}
            </p>
          ) : null}

          {!activityLoading && activityEvents.length === 0 && (
            <div className="p-10 text-center">
              <p className="text-2xl mb-2">📚</p>
              <p className="text-sm text-muted-foreground">No recent activity in the last 90 days.</p>
              <p className="text-xs text-muted-foreground mt-1">Activity appears here as your child attends classes, submits work, and earns certificates.</p>
            </div>
          )}

          {activityEvents.length > 0 && (
            <ul className="divide-y divide-border">
              {activityEvents.slice(0, activityLimit).map((evt, i) => {
                const clsMap = COLOR_MAP[evt.color] ?? COLOR_MAP.primary;
                return (
                  <li key={`${evt.id}-${i}`} className="flex items-start gap-3 px-5 py-3 hover:bg-muted/20 transition-colors">
                    <div className={`w-8 h-8 rounded-lg border flex items-center justify-center text-sm shrink-0 mt-0.5 ${clsMap}`}>
                      {evt.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-foreground">{evt.title}</p>
                        {evt.detail && (
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${clsMap}`}>
                            {evt.detail}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-[10px] text-muted-foreground">
                          {new Date(evt.date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}
                        </p>
                        {children.length > 1 && evt.childName && (
                          <span className="text-[10px] font-black text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full">
                            {evt.childName.split(' ')[0]}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {activityEvents.length > activityLimit && (
            <button
              type="button"
              onClick={() => setActivityLimit((current) => current + 25)}
              className="w-full border-t border-border px-5 py-3 text-[10px] font-black uppercase tracking-widest text-primary hover:bg-muted/30 transition-colors"
            >
              Show more — {activityLimit} of {activityEvents.length} shown
            </button>
          )}

          {activityEvents.length > 0 && (
            <div className="px-5 py-3 border-t border-border flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-4">
              <Link href="/dashboard/parent-attendance" className="text-[10px] font-black uppercase tracking-widest text-primary hover:underline">View Attendance →</Link>
              <Link href="/dashboard/parent-grades" className="text-[10px] font-black uppercase tracking-widest text-primary hover:underline">View Grades →</Link>
              <Link href="/dashboard/certificates" className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 hover:underline">View Certificates →</Link>
            </div>
          )}
        </div>
      )}

      {/* Info note */}
      {!loading && children.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Not seeing a child?</span>
          <Link href="/dashboard/inbox" className="text-primary hover:text-primary font-bold">
            Message the admin
          </Link>
          <span>to link their account to yours.</span>
        </div>
      )}
      <ClassReplays heading="Lessons to watch again" />
    </div>
  );
}
