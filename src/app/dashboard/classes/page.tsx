// @refresh reset
'use client';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import {
  PlusIcon, MagnifyingGlassIcon, AcademicCapIcon,
  ClockIcon, UserGroupIcon, ChartBarIcon, DocumentTextIcon,
  EyeIcon, PencilIcon, TrashIcon, BuildingOfficeIcon,
  ArrowPathIcon, ExclamationTriangleIcon,
  ClipboardDocumentCheckIcon, ArrowsRightLeftIcon, ChevronDownIcon,
} from '@/lib/icons';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { isClosedClass as isPutAway } from '@/lib/classes/naming';
import { getSessionBoundary } from '@/lib/academic/session-scope';
import { SessionPromotionModal } from '@/components/classes/SessionPromotionModal';
import { SessionRolloverModal } from '@/components/classes/SessionRolloverModal';

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  scheduled: 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30',
  completed: 'bg-primary/20 text-primary border-primary/30',
};

const NEW_CLASS_DAYS = 14;

export default function ClassesPage() {
  const { profile, loading: authLoading } = useAuth();
  const [classes, setClasses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterTerm, setFilterTerm] = useState('all');
  const [filterSchool, setFilterSchool] = useState('all');
  /** A teacher starts with the classes they teach; the rest of the school is one tap away. */
  const [whose, setWhose] = useState<'mine' | 'others' | 'all'>('all');
  const [pastTerms, setPastTerms] = useState<Array<{ id: string; label: string }>>([]);
  const pastTerm = pastTerms.find((t) => t.id === filterTerm) ?? null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const schoolParam = params.get('school');
    if (schoolParam) setFilterSchool(schoolParam);
  }, []);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  /** Learners still in the class being put away, and the classes they could go to. */
  const [away, setAway] = useState<{ learners: string[]; to: string; likely: string | null } | null>(null);
  const [awayError, setAwayError] = useState('');
  const [tidying, setTidying] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [listMakerOpen, setListMakerOpen] = useState(false);
  const [graduationModalOpen, setGraduationModalOpen] = useState(false);
  const [rolloverModalOpen, setRolloverModalOpen] = useState(false);
  const [rolloverInitialMode, setRolloverInitialMode] = useState<'confirm' | 'promote'>('confirm');
  const [rolloverBannerDismissed, setRolloverBannerDismissed] = useState(false);
  const [promotionDue, setPromotionDue] = useState<{
    show_menu: boolean;
    total_due: number;
    schools: Array<{
      school_id: string;
      school_name: string | null;
      young_to_teen_exit_grade: 'Basic 5' | 'Basic 6';
      tracks: Array<{
        track_id: 'basic5_to_6' | 'young_to_teen' | 'jss_to_ss';
        short_label: string;
        due_count: number;
        class_count: number;
      }>;
    }>;
  } | null>(null);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(deleteTarget.id);
    setDeleteTarget(null);
    const res = await fetch(`/api/classes/${deleteTarget.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const j = await res.json();
      setError(j.error || 'Delete failed');
    } else {
      setClasses(prev => prev.filter(c => c.id !== deleteTarget.id));
    }
    setDeleting(null);
  };

  const openPutAway = async (cls: { id: string; name: string }) => {
    setDeleteTarget({ id: cls.id, name: cls.name });
    setAway(null);
    setAwayError('');
    const res = await fetch(`/api/classes/${cls.id}/term-history?next=1`, { cache: 'no-store' }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json) { setAwayError(json?.error || 'The learners in this class could not be checked. Close this and try again.'); return; }
    const open = new Set(classes.filter((c) => c.id !== cls.id && !isPutAway(c)).map((c) => c.id));
    const likely = (json.moved_on ?? []).find((m: { class_id: string }) => open.has(m.class_id))?.class_id ?? null;
    setAway({ learners: json.learners ?? [], to: likely ?? '', likely });
  };

  /** Only changes the list of the person who taps it. */
  const setHidden = async (id: string, hidden: boolean) => {
    setDeleting(id);
    const res = await fetch('/api/classes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ class_id: id, hidden }) }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    if (res?.ok) { setClasses(prev => prev.map(c => (c.id === id ? { ...c, hidden } : c))); setDeleteTarget(null); }
    else { const message = json?.error || 'Your list could not be changed. Please try again.'; if (deleteTarget) setAwayError(message); else setError(message); }
    setDeleting(null);
  };

  /** Classes nobody is in any more. Each is checked again before it is put away. */
  const putEmptyAway = async (ids: string[]) => {
    setTidying(true);
    const failed: string[] = [];
    for (const id of ids) {
      const check = await fetch(`/api/classes/${id}/term-history?next=1`, { cache: 'no-store' }).catch(() => null);
      const inside = await check?.json().catch(() => null);
      const empty = check?.ok && Array.isArray(inside?.learners) && inside.learners.length === 0;
      const res = empty ? await fetch(`/api/classes/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'completed' }) }).catch(() => null) : null;
      if (res?.ok) setClasses(prev => prev.map(c => (c.id === id ? { ...c, status: 'completed' } : c)));
      else failed.push(classes.find(c => c.id === id)?.name ?? 'A class');
    }
    if (failed.length) setError(`Not put away: ${failed.join(', ')}. Open ${failed.length === 1 ? 'it' : 'each one'} to see who is still in it.`);
    setTidying(false);
  };

  const bringBack = async (cls: { id: string; name: string }) => {
    setDeleting(cls.id);
    const res = await fetch(`/api/classes/${cls.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'active' }) }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    if (res?.ok) setClasses(prev => prev.map(c => (c.id === cls.id ? { ...c, status: 'active' } : c)));
    else setError(json?.error || 'The class could not be brought back. Please try again.');
    setDeleting(null);
  };

  const handleArchiveClass = async () => {
    if (!deleteTarget || !away) return;
    const targetId = deleteTarget.id;
    setDeleting(targetId);
    setAwayError('');
    // Nobody is left behind in a class that is put away: they join the class that replaced it first.
    if (away.learners.length > 0) {
      const res = await fetch(`/api/classes/${away.to}/enroll`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentIds: away.learners, gradeAction: 'fit' }),
      }).catch(() => null);
      const json = await res?.json().catch(() => ({}));
      const moved = new Set<string>(json?.enrolledIds ?? []);
      const left = away.learners.filter((id) => !moved.has(id));
      if (!res?.ok || left.length > 0) {
        setAway({ ...away, learners: left });
        setAwayError(`${moved.size ? `${moved.size} moved. ` : ''}${left.length} could not be moved${json?.notAdded?.[0]?.error ? `: ${String(json.notAdded[0].error).replace(/\.$/, '')}` : json?.error ? `: ${String(json.error).replace(/\.$/, '')}` : ''}. The class was not put away.`);
        setDeleting(null);
        return;
      }
    }
    setDeleteTarget(null);
    const res = await fetch(`/api/classes/${targetId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || 'The class could not be put away. Please try again.');
    } else {
      setClasses(prev => prev.map(c => (c.id === targetId ? { ...c, status: 'completed' } : c)));
      if (away.learners.length > 0) void reloadClasses();
    }
    setDeleting(null);
  };

  const hasLoadedClassesRef = useRef(false);

  useEffect(() => {
    if (authLoading || !profile) return;
    let cancelled = false;
    async function load() {
      if (!hasLoadedClassesRef.current) setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/classes?put_away=include', { cache: 'no-store' });
        if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to load classes'); }
        const { data, past_terms } = await res.json();
        if (!cancelled) {
          setPastTerms(past_terms ?? []);
          setClasses(data ?? []);
          if (!hasLoadedClassesRef.current && profile?.role === 'teacher' && !new URLSearchParams(window.location.search).get('school') && (data ?? []).some((c: any) => c.teacher_id === profile.id && !isPutAway(c) && !c.hidden)) setWhose('mine');
          hasLoadedClassesRef.current = true;
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? 'Failed to load classes');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [profile?.id, authLoading]);

  useEffect(() => {
    if (authLoading || !profile) return;
    if (profile.role !== 'admin' && profile.role !== 'school') return;
    let cancelled = false;
    fetch('/api/classes/promotion-due', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => { if (!cancelled) setPromotionDue(data); })
      .catch(() => { if (!cancelled) setPromotionDue(null); });
    return () => { cancelled = true; };
  }, [profile?.id, profile?.role, authLoading, classes.length]);

  const isMine = (c: any) => c.teacher_id === profile?.id;
  // Everything on the page counts the same classes, so a number never includes one that is out of sight.
  const listed = classes.filter(c => whose === 'all' || (whose === 'mine') === isMine(c));
  const inUse = listed.filter(c => !isPutAway(c) && !c.hidden);

  const filtered = listed.filter(c => {
    const q = searchTerm.toLowerCase();
    const matchName = (c.name ?? '').toLowerCase().includes(q)
      || (c.programs?.name ?? '').toLowerCase().includes(q)
      || (c.schools?.name ?? '').toLowerCase().includes(q);
    // A class put away stays out of the daily list, but an earlier term shows every class that ran then.
    const matchStatus = filterStatus === 'all' ? Boolean(pastTerm) || (!isPutAway(c) && !c.hidden)
      : filterStatus === 'hidden' ? Boolean(c.hidden) && !isPutAway(c)
      : filterStatus === 'completed' ? isPutAway(c)
      : (filterStatus === 'needs_clean_slate'
        ? (c.unconfirmed_students ?? 0) > 0 && !isPutAway(c)
        : c.status === filterStatus && !c.hidden);
    const classTermKey = c.academic_terms
      ? `${c.academic_terms.term_label} ${c.academic_terms.academic_year}`
      : 'No term';
    const matchTerm = pastTerm ? (c.term_counts?.[pastTerm.id] ?? 0) > 0 : filterTerm === 'all' || classTermKey === filterTerm;
    const matchSchool = filterSchool === 'all' || (c.schools?.name ?? 'Direct / Unassigned') === filterSchool;
    return matchName && matchStatus && matchTerm && matchSchool;
  });

  // Compute confirmed student count from the active filtered view so unconfirmed
  // prior-session carryovers never inflate current-session totals.
  const totalConfirmedStudents = filtered.reduce(
    (sum, c) => sum + (typeof c.confirmed_students === 'number' ? c.confirmed_students : (c.current_students ?? 0)),
    0,
  );
  const totalUnconfirmedStudents = filtered.reduce(
    (sum, c) => sum + (typeof c.unconfirmed_students === 'number' ? c.unconfirmed_students : 0),
    0,
  );
  const needsCleanSlateCount = listed.filter(c => !isPutAway(c) && (c.unconfirmed_students ?? 0) > 0).length;
  const termTotal = pastTerm ? filtered.reduce((sum, c) => sum + (c.term_counts?.[pastTerm.id] ?? 0), 0) : 0;
  const openCount = inUse.length;
  const hiddenCount = listed.filter(c => c.hidden && !isPutAway(c)).length;
  const othersCount = profile?.role === 'teacher' ? classes.filter(c => !isMine(c) && !isPutAway(c)).length : 0;
  const mineCount = classes.filter(c => isMine(c) && !isPutAway(c) && !c.hidden).length;
  const emptyIds: string[] = profile?.role === 'school' ? [] : inUse
    .filter(c => (profile?.role === 'admin' || isMine(c)) && Number(c.total_active_students ?? 1) === 0
      && c.created_at && Date.now() - new Date(c.created_at).getTime() > NEW_CLASS_DAYS * 86_400_000)
    .map(c => c.id);
  const activeCount = inUse.filter(c => c.status === 'active').length;
  const scheduledCount = inUse.filter(c => c.status === 'scheduled').length;
  const completedCount = listed.filter(isPutAway).length;
  const programCount = new Set(inUse.map(c => c.program_id).filter(Boolean)).size;
  const shown = filterStatus === 'completed' || filterStatus === 'hidden' || pastTerm ? listed : inUse;
  const termOptions = Array.from(new Set(shown.map(c =>
    c.academic_terms ? `${c.academic_terms.term_label} ${c.academic_terms.academic_year}` : 'No term'
  ))).sort();
  const schoolOptions = Array.from(new Set(shown.map(c => c.schools?.name ?? 'Direct / Unassigned'))).sort();

  const showGraduationTool = promotionDue?.show_menu === true;

  const reloadClasses = async () => {
    const res = await fetch('/api/classes?put_away=include', { cache: 'no-store' });
    if (res.ok) {
      const { data } = await res.json();
      setClasses(data ?? []);
    }
    if (profile?.role === 'admin' || profile?.role === 'school') {
      const dueRes = await fetch('/api/classes/promotion-due', { cache: 'no-store' });
      if (dueRes.ok) setPromotionDue(await dueRes.json());
    }
  };

  if (authLoading || loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className={`min-w-0 space-y-8 overflow-x-hidden ${MOBILE_PAGE_BOTTOM}`}>

      {/* Compact Header & Live Summary Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between shadow-sm">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">My Classes</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-bold text-muted-foreground">
            <span>{pastTerm ? filtered.length : openCount} {(pastTerm ? filtered.length : openCount) === 1 ? 'class' : 'classes'}</span>
            <span className="text-border">·</span>
            <span className="text-emerald-700 dark:text-emerald-400">{pastTerm ? `${termTotal} learners in ${pastTerm.label}` : `${totalConfirmedStudents} confirmed`}</span>
            {!pastTerm && totalUnconfirmedStudents > 0 && (
              <>
                <span className="text-border">·</span>
                <span className="text-amber-800 dark:text-amber-300">{totalUnconfirmedStudents} from last term</span>
              </>
            )}
            {programCount > 0 && (
              <>
                <span className="text-border hidden sm:inline">·</span>
                <span className="hidden sm:inline">{programCount} {programCount === 1 ? 'programme' : 'programmes'}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          {needsCleanSlateCount > 0 && profile?.role !== 'school' && rolloverBannerDismissed && (
            <button
              type="button"
              onClick={() => setRolloverModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-sm font-black text-white shadow-sm transition-colors"
            >
              <AcademicCapIcon className="h-4 w-4" />
              New Session Rollover ({needsCleanSlateCount})
            </button>
          )}
          {classes.length > 0 && (
            <button
              type="button"
              onClick={() => setListMakerOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/50"
            >
              <DocumentTextIcon className="h-4 w-4 text-primary" />
              Print student lists
            </button>
          )}
          {listMakerOpen && (
            <ClassListMaker
              classes={(pastTerm ? listed : inUse).map((c) => ({ id: c.id, name: c.name, schoolName: c.schools?.name || c.school_name || '' }))}
              initialIds={[]}
              session={getSessionBoundary().periodLabel}
              onClose={() => setListMakerOpen(false)}
            />
          )}
          <div className="relative">
            <button
              onClick={() => setShowMoreMenu(!showMoreMenu)}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/50"
            >
              More <ChevronDownIcon className="h-4 w-4" />
            </button>
            {showMoreMenu && (
              <>
                <div className="fixed inset-0 z-[215] bg-black/50 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none" onClick={() => setShowMoreMenu(false)} />
                <div className="fixed inset-x-3 bottom-[calc(var(--app-bottom-nav-height,64px)+0.75rem)] z-[220] max-h-[72dvh] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-2 shadow-2xl space-y-1 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-56 sm:rounded-xl sm:p-1.5 sm:space-y-0.5">
                  <div className="flex items-center justify-between border-b border-border px-3 py-2 sm:hidden">
                    <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">Class Actions</span>
                    <button type="button" onClick={() => setShowMoreMenu(false)} className="rounded-lg px-2 py-1 text-xs font-black text-muted-foreground hover:bg-muted">Close</button>
                  </div>
                  <Link
                    href="/dashboard/classes/transfer-requests"
                    onClick={() => setShowMoreMenu(false)}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm font-bold text-foreground rounded-lg hover:bg-muted/60 transition-colors"
                  >
                    <ArrowsRightLeftIcon className="h-4 w-4 text-amber-500" />
                    Transfer Requests
                  </Link>
                  <Link
                    href="/dashboard/classes/transfer"
                    onClick={() => setShowMoreMenu(false)}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm font-bold text-foreground rounded-lg hover:bg-muted/60 transition-colors"
                  >
                    <ArrowsRightLeftIcon className="h-4 w-4 text-primary" />
                    Transfer
                  </Link>
                  {profile?.role !== 'school' && (
                    <Link
                      href="/dashboard/students/bulk-enroll"
                      onClick={() => setShowMoreMenu(false)}
                      className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm font-bold text-foreground rounded-lg hover:bg-muted/60 transition-colors"
                    >
                      <UserGroupIcon className="h-4 w-4 text-emerald-500" />
                      Bulk Enrol Students
                    </Link>
                  )}
                  {(profile?.role === 'admin' || profile?.role === 'school') && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setGraduationModalOpen(true);
                      }}
                      className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm font-bold text-foreground rounded-lg hover:bg-muted/60 transition-colors"
                    >
                      <AcademicCapIcon className="h-4 w-4 text-muted-foreground" />
                      {showGraduationTool
                        ? `Session promotion (${promotionDue?.total_due ?? 0})`
                        : 'Promotion setup'}
                    </button>
                  )}
                  {profile?.role !== 'school' && (
                    <Link
                      href="/dashboard/reports/builder"
                      onClick={() => setShowMoreMenu(false)}
                      className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm font-bold text-foreground rounded-lg hover:bg-muted/60 transition-colors"
                    >
                      <ChartBarIcon className="h-4 w-4 text-primary" />
                      Reports
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>
          {profile?.role !== 'school' && (
            <Link
              href="/dashboard/classes/add"
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-primary/30 transition-colors hover:bg-primary"
            >
              <PlusIcon className="h-4 w-4" />
              Add Class
            </Link>
          )}
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-3 p-4 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm rounded-xl">
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={() => window.location.reload()} className="text-xs underline hover:text-rose-700 dark:hover:text-rose-300 transition-colors">
            Retry
          </button>
        </div>
      )}

      <SessionPromotionModal
        open={graduationModalOpen}
        onClose={() => setGraduationModalOpen(false)}
        dueSnapshot={promotionDue}
        onComplete={reloadClasses}
      />

      {/* School-Wide 1-Tap New Session Banner */}
      {needsCleanSlateCount > 0 && profile?.role !== 'school' && !rolloverBannerDismissed && (
        <div className="rounded-2xl border-2 border-amber-500/35 bg-amber-500/[0.07] p-4 shadow-sm flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">
                New Session Rollover
              </p>
              <button
                type="button"
                onClick={() => setRolloverBannerDismissed(true)}
                aria-label="Close new session rollover banner"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors lg:hidden"
              >
                Close ×
              </button>
            </div>
            <h2 className="mt-0.5 text-sm sm:text-base font-black text-foreground">
              {totalUnconfirmedStudents > 0
                ? `${totalUnconfirmedStudents} returning student${totalUnconfirmedStudents === 1 ? '' : 's'} across ${needsCleanSlateCount} ${needsCleanSlateCount === 1 ? 'class' : 'classes'} waiting for confirmation`
                : `${needsCleanSlateCount} ${needsCleanSlateCount === 1 ? 'class' : 'classes'} have returning students waiting for confirmation`}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Confirm or promote all your classes at once instead of opening them one by one. Past term reports stay locked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setRolloverInitialMode('confirm');
                setRolloverModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-black text-white shadow-sm transition-colors touch-manipulation"
            >
              Confirm All {needsCleanSlateCount} {needsCleanSlateCount === 1 ? 'Class' : 'Classes'} (Keep Grade)
            </button>
            <button
              type="button"
              onClick={() => {
                setRolloverInitialMode('promote');
                setRolloverModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 px-4 py-2 text-xs font-black text-white shadow-sm transition-colors touch-manipulation"
            >
              Promote +1 Grade &amp; Confirm All
            </button>
            <button
              type="button"
              onClick={() => setRolloverBannerDismissed(true)}
              aria-label="Close new session rollover banner"
              className="hidden lg:inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              Close ×
            </button>
          </div>
        </div>
      )}

      {emptyIds.length > 0 && filterStatus === 'all' && !pastTerm && (
        <div role="status" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-sm text-foreground">
            <span className="font-bold">{emptyIds.length === 1 ? '1 class has no learners.' : `${emptyIds.length} classes have no learners.`}</span>{' '}
            {classes.filter(c => emptyIds.includes(c.id)).map(c => c.name).join(', ')}
          </p>
          <button type="button" disabled={tidying} onClick={() => void putEmptyAway(emptyIds)} className="min-h-11 shrink-0 rounded-xl border border-border bg-background px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50">
            {tidying ? 'Putting away…' : emptyIds.length === 1 ? 'Put it away' : 'Put them away'}
          </button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="space-y-3">
        {othersCount > 0 && (
          <div role="group" aria-label="Whose classes" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/40 p-1 sm:inline-grid sm:min-w-96">
            {([['mine', 'I teach', mineCount], ['others', 'Other teachers', othersCount], ['all', 'Everyone', mineCount + othersCount]] as const).map(([key, label, count]) => (
              <button key={key} type="button" aria-pressed={whose === key} onClick={() => { setWhose(key); setFilterSchool('all'); setFilterStatus('all'); }}
                className={`min-h-10 rounded-lg px-2 text-xs font-bold ${whose === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                {label} ({count})
              </button>
            ))}
          </div>
        )}
        {schoolOptions.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setFilterSchool('all')}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${filterSchool === 'all'
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
            >
              <BuildingOfficeIcon className="h-3.5 w-3.5" />
              All Schools ({shown.length})
            </button>
            {schoolOptions.map((s) => {
              const count = shown.filter(c => (c.schools?.name ?? 'Direct / Unassigned') === s).length;
              const active = filterSchool === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilterSchool(active ? 'all' : s)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${active
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
                    }`}
                >
                  <span className="max-w-[180px] truncate">{s}</span>
                  <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${active ? 'bg-white/20' : 'bg-muted'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'all', label: pastTerm ? 'All Classes' : 'Open classes', count: pastTerm ? listed.length : openCount },
            ...(scheduledCount > 0 ? [{ key: 'active', label: 'Active', count: activeCount }] : []),
            ...(needsCleanSlateCount > 0
              ? [{ key: 'needs_clean_slate', label: 'Needs Confirmation', count: needsCleanSlateCount }]
              : []),
            ...(scheduledCount > 0 ? [{ key: 'scheduled', label: 'Scheduled', count: scheduledCount }] : []),
            ...(hiddenCount > 0 || filterStatus === 'hidden' ? [{ key: 'hidden', label: 'Hidden by me', count: hiddenCount }] : []),
            ...(completedCount > 0 || filterStatus === 'completed' ? [{ key: 'completed', label: 'Put away', count: completedCount }] : []),
          ].map(pill => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setFilterStatus(pill.key)}
              aria-pressed={filterStatus === pill.key}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-black transition-all ${filterStatus === pill.key
                ? 'border-primary bg-primary text-white shadow-sm'
                : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
                }`}
            >
              <span>{pill.label}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${filterStatus === pill.key ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                }`}>
                {pill.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Search classes"
              type="text"
              placeholder="Search classes by name, programme, or school..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-card hover:bg-muted/40 border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50 transition-all font-medium"
            />
          </div>
          <select
            aria-label="Filter classes by term"
            value={filterTerm}
            onChange={e => setFilterTerm(e.target.value)}
            className="px-4 py-2.5 bg-card hover:bg-muted/40 border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary/50 cursor-pointer transition-all font-bold"
          >
            <option value="all">All Terms</option>
            {termOptions.map(term => (
              <option key={term} value={term}>{term}</option>
            ))}
            {pastTerms.filter((t) => !termOptions.includes(t.label)).map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={reloadClasses}
            aria-label="Refresh classes"
            title="Refresh classes"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-card hover:bg-muted/40 border border-border rounded-xl text-sm font-bold text-muted-foreground hover:text-foreground transition-all"
          >
            <ArrowPathIcon className="w-4 h-4" />
            <span className="sm:hidden">Refresh</span>
          </button>
        </div>
      </div>

      {/* Classes list */}
      {filtered.length === 0 ? (
        <div className="bg-card/50 backdrop-blur-md shadow-sm border border-border rounded-2xl p-16 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4">
            <AcademicCapIcon className="w-6 h-6 text-primary" />
          </div>
          <h3 className="text-base font-bold text-foreground mb-1">No classes found</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            {filterStatus !== 'all' || filterTerm !== 'all' || searchTerm
              ? 'No classes match your search. Try adjusting the filters.'
              : 'No classes yet. Click "Add Class" to create your first one.'}
          </p>
          {profile?.role !== 'school' && !searchTerm && filterStatus === 'all' && filterTerm === 'all' && (
            <Link
              href="/dashboard/classes/add"
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white font-bold text-sm rounded-xl transition-colors"
            >
              <PlusIcon className="w-4 h-4" /> Add Class
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(cls => {
            const thenCount = pastTerm ? cls.term_counts?.[pastTerm.id] ?? 0 : null;
            const rosterHref = `/dashboard/classes/${cls.id}?operation=roster${pastTerm ? `&term=${pastTerm.id}` : ''}`;
            const activeHeadcount = typeof cls.confirmed_students === 'number'
              ? cls.confirmed_students
              : (cls.current_students ?? 0);
            const isFull = cls.max_students > 0 && activeHeadcount >= cls.max_students;
            const nearFull = !isFull && cls.max_students > 0 && activeHeadcount / cls.max_students >= 0.9;
            return (
              <div key={cls.id} className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">

                {/* Card top accent by status */}
                <div className={`h-1.5 w-full ${cls.status === 'active'
                  ? isFull
                    ? 'bg-rose-500'
                    : 'bg-emerald-500'
                  : 'bg-primary'
                  }`} />

                <div className="flex flex-1 flex-col gap-3.5 p-5">

                  {/* Title row */}
                  <div className="flex items-start justify-between gap-3">
                    <Link href={pastTerm ? rosterHref : `/dashboard/classes/${cls.id}`} className="min-w-0 flex-1 group/title">
                      <h3 className="break-words text-base font-black text-foreground group-hover/title:text-primary transition-colors">{cls.name}</h3>
                      {cls.programs?.name && (
                        <p className="mt-0.5 break-words text-xs font-medium text-muted-foreground">{cls.programs.name}</p>
                      )}
                      <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-primary">
                        {pastTerm ? pastTerm.label : cls.academic_terms
                          ? `${cls.academic_terms.term_label} ${cls.academic_terms.academic_year}`
                          : 'No term assigned'}
                      </p>
                    </Link>
                    <span className={`flex-shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider capitalize ${STATUS_BADGE[cls.status] ?? 'bg-muted text-muted-foreground border-border'
                      }`}>
                      {isPutAway(cls) ? 'Put away' : cls.status}
                    </span>
                  </div>

                  {/* Meta & School info */}
                  <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/25 px-3 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={rosterHref}
                        title="Open class student roster"
                        className="inline-flex flex-wrap items-center gap-1.5 font-bold text-foreground hover:text-primary transition-colors"
                      >
                        <UserGroupIcon className={`w-3.5 h-3.5 flex-shrink-0 ${isFull ? 'text-rose-600 dark:text-rose-400' : 'text-primary'}`} />
                        <span className={isFull ? 'text-rose-600 dark:text-rose-400' : ''}>
                          {thenCount !== null ? `${thenCount} learner${thenCount === 1 ? '' : 's'} that term` : typeof cls.confirmed_students === 'number'
                            ? `${cls.confirmed_students} confirmed`
                            : `${cls.current_students ?? 0}${cls.max_students ? ` / ${cls.max_students}` : ''} students`}
                        </span>
                        {thenCount === null && typeof cls.unconfirmed_students === 'number' && cls.unconfirmed_students > 0 && (
                          <span className="rounded-full bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 text-[9px] font-black text-amber-800 dark:text-amber-300">
                            {cls.unconfirmed_students} from last term
                          </span>
                        )}
                      </Link>
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground truncate max-w-[55%]">
                        <ClockIcon className="w-3.5 h-3.5 flex-shrink-0 text-primary/70" />
                        <span className="truncate">{cls.schedule || 'Flexible schedule'}</span>
                      </span>
                    </div>
                    {cls.schools?.name && (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                        <BuildingOfficeIcon className="h-3.5 w-3.5 flex-shrink-0 text-primary/70" />
                        <span className="truncate">{cls.schools.name}</span>
                      </div>
                    )}
                    {cls.portal_users?.full_name && profile?.role !== 'school' && (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                        <div className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded bg-primary/10 border border-primary/20 text-[9px] font-black text-primary">
                          {cls.portal_users.full_name.charAt(0).toUpperCase()}
                        </div>
                        <span className="truncate">{cls.portal_users.full_name}</span>
                      </div>
                    )}
                    {cls.max_students && (
                      <div className="pt-1">
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${isFull ? 'bg-rose-500' : nearFull ? 'bg-amber-500' : 'bg-primary'
                              }`}
                            style={{ width: `${Math.min(100, Math.round((activeHeadcount / cls.max_students) * 100))}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Primary 2x2 Action Grid — clean, spacious, high-contrast */}
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <Link
                      href={rosterHref}
                      className={`flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${Number(cls.unconfirmed_students ?? 0) > 0
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-500/15'
                        : 'border-border bg-background text-foreground hover:border-primary/50 hover:bg-primary/5'
                        }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <UserGroupIcon className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate">Students &amp; Roster</span>
                      </span>
                      {Number(cls.unconfirmed_students ?? 0) > 0 && (
                        <span className="shrink-0 rounded-full bg-amber-800 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                          {cls.unconfirmed_students}
                        </span>
                      )}
                    </Link>
                    <Link
                      href={`/dashboard/classes/${cls.id}/cards`}
                      title="ID Cards, Student Login + Password + RC PDF"
                      className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-bold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                    >
                      <ClipboardDocumentCheckIcon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span className="truncate">ID &amp; Login Cards</span>
                    </Link>
                    <Link
                      href={`/dashboard/classes/${cls.id}?operation=assessment`}
                      className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-bold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                    >
                      <AcademicCapIcon className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="truncate">Exams &amp; Tests</span>
                    </Link>
                    {profile?.role !== 'school' ? (
                      <Link
                        href={`/dashboard/reports/builder?class_id=${cls.id}${cls.current_course_id ? `&course_id=${cls.current_course_id}` : ''}${cls.school_id ? `&school_id=${cls.school_id}` : ''}${cls.academic_terms?.term_label ? `&term=${encodeURIComponent(cls.academic_terms.term_label)}` : ''}${cls.academic_terms?.academic_year ? `&period=${encodeURIComponent(cls.academic_terms.academic_year)}` : ''}&from=class`}
                        className="flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-2.5 text-xs font-black text-white shadow-sm transition-colors"
                      >
                        <DocumentTextIcon className="h-4 w-4 shrink-0 text-white" />
                        <span className="truncate">Write Reports</span>
                      </Link>
                    ) : (
                      <Link
                        href={`/dashboard/results?class_id=${cls.id}${cls.school_id ? `&school_id=${cls.school_id}` : ''}`}
                        className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-bold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                      >
                        <EyeIcon className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate">View Results</span>
                      </Link>
                    )}
                  </div>

                  {/* Compact footer links — no duplicate bloat */}
                </div>

                {/* Clean Card Footer */}
                <div className="flex items-center gap-2 border-t border-border bg-muted/20 px-4 py-2.5">
                  <Link
                    href={pastTerm ? rosterHref : `/dashboard/classes/${cls.id}`}
                    className="inline-flex flex-1 min-h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground hover:opacity-90 transition-opacity shadow-sm"
                  >
                    Open Class →
                  </Link>
                  {profile?.role !== 'school' && (
                    <>
                      <Link
                        href={`/dashboard/classes/${cls.id}/edit`}
                        title="Edit class settings"
                        aria-label={`Edit ${cls.name}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      >
                        <PencilIcon className="h-4 w-4" />
                      </Link>
                      {cls.hidden && !isPutAway(cls) && (
                        <button type="button" disabled={deleting === cls.id} onClick={() => void setHidden(cls.id, false)} className="inline-flex min-h-9 items-center rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40">
                          Show again
                        </button>
                      )}
                      {isPutAway(cls) && (
                        <button type="button" disabled={deleting === cls.id} onClick={() => void bringBack(cls)} className="inline-flex min-h-9 items-center rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40">
                          Bring back
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openPutAway(cls)}
                        disabled={deleting === cls.id}
                        title="Put away or delete"
                        aria-label={`Put away or delete ${cls.name}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 transition-colors disabled:opacity-40"
                      >
                        {deleting === cls.id
                          ? <ArrowPathIcon className="h-4 w-4 animate-spin" />
                          : <TrashIcon className="h-4 w-4" />}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Session Rollover Wizard */}
      <SessionRolloverModal
        open={rolloverModalOpen}
        initialMode={rolloverInitialMode}
        classes={listed
          .filter((c) => !isPutAway(c) && (c.unconfirmed_students ?? 0) > 0)
          .map((c) => ({
            id: c.id,
            name: c.name || 'Class',
            school_name: c.schools?.name ?? null,
            confirmed_students: typeof c.confirmed_students === 'number' ? c.confirmed_students : 0,
            unconfirmed_students: typeof c.unconfirmed_students === 'number' ? c.unconfirmed_students : 0,
          }))}
        onClose={() => setRolloverModalOpen(false)}
        onCompleted={reloadClasses}
      />

      {/* Archive or Delete Class modal — portaled to document.body so mobile overflow/stacking never hides it */}
      {deleteTarget && typeof document !== 'undefined' && createPortal(
        <div className="mobile-native-dialog fixed inset-0 z-[220] bg-foreground/45 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]" onClick={() => setDeleteTarget(null)}>
          <div role="dialog" aria-modal="true" className="bg-card border border-border rounded-2xl overflow-hidden w-full max-w-md shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain" onClick={e => e.stopPropagation()}>
            <div className="h-1 w-full bg-amber-600" />
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center flex-shrink-0">
                  <ExclamationTriangleIcon className="w-5 h-5 text-amber-700 dark:text-amber-300" />
                </div>
                <div>
                  <p className="text-sm font-black text-foreground">Put this class away</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    <span className="text-foreground font-bold">{deleteTarget.name}</span> leaves your daily list. Its earlier terms, lists and reports stay, and you can bring it back at any time.
                  </p>
                </div>
              </div>
              {awayError && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{awayError}</p>}
              {!away && !awayError && <p role="status" className="text-sm text-muted-foreground">Checking who is in it…</p>}
              {away && away.learners.length > 0 && (
                <label className="block space-y-1 text-sm font-semibold text-foreground">
                  {away.learners.length} {away.learners.length === 1 ? 'learner is' : 'learners are'} still in it. Which class replaces it?
                  <select value={away.to} onChange={(e) => setAway({ ...away, to: e.target.value })} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm">
                    <option value="">Choose a class</option>
                    {classes.filter((c) => c.id !== deleteTarget.id && !isPutAway(c) && c.school_id === classes.find((x) => x.id === deleteTarget.id)?.school_id)
                      .map((c) => <option key={c.id} value={c.id}>{c.name}{c.id === away.likely ? ' (most of its learners are here)' : ''}</option>)}
                  </select>
                </label>
              )}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleArchiveClass}
                  disabled={!away || deleting === deleteTarget.id || (away.learners.length > 0 && !away.to)}
                  className="w-full disabled:opacity-50 min-h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-xs font-black text-white shadow-sm transition-colors"
                >
                  {deleting === deleteTarget.id ? 'Working…' : away?.learners.length ? `Move ${away.learners.length} and put it away` : 'Put it away'}
                </button>
                {(() => {
                  const target = classes.find((c) => c.id === deleteTarget.id);
                  return target && !target.hidden && !isPutAway(target) ? (
                    <button type="button" disabled={deleting === target.id} onClick={() => void setHidden(target.id, true)} className="w-full min-h-11 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50">
                      Only hide it from my list
                      <span className="block font-medium text-muted-foreground">The class and its learners stay as they are. Other people still see it.</span>
                    </button>
                  ) : null;
                })()}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="flex-1 min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                  >
                    Cancel
                  </button>
                  {away?.learners.length === 0 && <button
                    type="button"
                    onClick={handleDelete}
                    className="flex-1 min-h-10 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
                  >
                    Delete Empty Class
                  </button>}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

    </div>
  );
}
