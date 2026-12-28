'use client';

import { useState } from 'react';
import { partName } from '@/lib/academic/course-part';
import Link from 'next/link';
import { TrashIcon, MagnifyingGlassIcon, ExclamationTriangleIcon, ArrowPathIcon, BookOpenIcon, SparklesIcon } from '@/lib/icons';
import { toast } from 'react-hot-toast';

interface Dependent {
  kind: string;
  id: string;
  label: string;
  detail: string;
  onCleanup: string;
  safe: boolean;
  href?: string;
}

interface DebrisSummary {
  orphan_releases: number;
  delivery_schedules: number;
  adoptions: number;
  offering_directions: number;
  week_tracking_on_orphans: number;
  teaching?: {
    lesson_plans: number;
    lessons: number;
    assignments: number;
    flashcards: number;
    exams: number;
    cbt_exams: number;
    total: number;
  };
  items?: Array<{
    id: string;
    title: string | null;
    status: string | null;
    course_id: string | null;
    version_tag: string | null;
  }>;
  teaching_items?: {
    lesson_plans?: any[];
    lessons?: any[];
    assignments?: any[];
    flashcards?: any[];
  };
}

interface MasterCurriculumRosterProps {
  curricula: any[];
  isAdmin: boolean;
  onRefresh: () => void;
  onSelectCurriculum: (item: any) => void;
  onCreateCurriculum?: () => void;
}

const KIND_LABEL: Record<string, string> = {
  official_edition: 'Released copy',
  teaching_plan: 'Class plan',
  delivery_record: 'Weeks taught',
  delivery_schedule: 'Schedule',
  school_adoption: 'School using it',
  offering_direction: 'Course setting',
};

const editionsOf = (item: any): any[] =>
  Array.isArray(item.academic_curriculum_releases)
    ? item.academic_curriculum_releases
    : item.academic_curriculum_releases
      ? [item.academic_curriculum_releases]
      : [];
const liveEditionOf = (item: any) =>
  editionsOf(item)
    .filter((edition) => edition?.status === 'published')
    .sort((a, b) => String(b.academic_session ?? '').localeCompare(String(a.academic_session ?? '')))[0] ?? null;
/** Can a school read it? The shared one is released; one school's own copy is shown or hidden. */
const reaches = (item: any) => (item.school_id ? item.is_visible_to_school === true : !!liveEditionOf(item));

const WHAT_HAPPENS: Record<string, string> = { unlinked: 'stays released', detached: 'kept', deleted: 'will be deleted' };
const BUTTON = 'min-h-11 rounded-xl border border-border bg-background px-3.5 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50';

export function MasterCurriculumRoster({
  curricula,
  isAdmin,
  onRefresh,
  onSelectCurriculum,
  onCreateCurriculum,
}: MasterCurriculumRosterProps) {
  const [search, setSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'released' | 'waiting'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [blockersById, setBlockersById] = useState<Record<string, {
    loading?: boolean;
    dependents: Dependent[];
    summary?: any;
    error?: string;
  }>>({});
  const [lastOpErrors, setLastOpErrors] = useState<Array<{ id: string; error: string }> | null>(null);
  const [debris, setDebris] = useState<DebrisSummary | null>(null);
  const [debrisLoading, setDebrisLoading] = useState(false);
  const [purgeConfirm, setPurgeConfirm] = useState('');
  const [showPurgeModal, setShowPurgeModal] = useState(false);

  const filtered = curricula.filter((item) => {
    const title = item.courses?.title || item.content?.description || 'Untitled Curriculum';
    const programName = item.courses?.programs?.name || '';
    const schoolName = item.schools?.name || 'For all schools';
    const id = String(item.id || '');
    const q = search.toLowerCase().trim();
    const matchesSearch =
      !q ||
      title.toLowerCase().includes(q) ||
      programName.toLowerCase().includes(q) ||
      schoolName.toLowerCase().includes(q) ||
      id.toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (visibilityFilter !== 'all' && reaches(item) !== (visibilityFilter === 'released')) return false;

    return true;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((item) => item.id));
    }
  };

  const loadBlockers = async (id: string) => {
    setBlockersById((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { dependents: [] }), loading: true },
    }));
    try {
      const res = await fetch(`/api/curricula/${id}/dependents`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load blockers');
      setBlockersById((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          dependents: json.dependents || [],
          summary: json.summary,
        },
      }));
    } catch (err: any) {
      setBlockersById((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          dependents: [],
          error: err.message || 'Failed to load blockers',
        },
      }));
    }
  };

  const toggleExpand = (id: string) => {
    const next = expandedId === id ? null : id;
    setExpandedId(next);
    if (next && !blockersById[next]?.dependents?.length && !blockersById[next]?.loading) {
      void loadBlockers(next);
    }
  };

  const handleDeleteItem = async (id: string, force = false) => {
    setDeletingId(id);
    setLastOpErrors(null);
    try {
      const url = force ? `/api/curricula/${id}?force=1` : `/api/curricula/${id}`;
      const res = await fetch(url, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409 && json.can_force && !force) {
          await loadBlockers(id);
          setExpandedId(id);
          const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
          const detail = [
            json.official_release_count
              ? plural(json.official_release_count, 'published edition', 'published editions')
              : null,
            json.draft_plan_count
              ? plural(json.draft_plan_count, 'class plan not yet in use', 'class plans not yet in use')
              : null,
            json.live_plan_count
              ? plural(json.live_plan_count, 'class plan in use by a class', 'class plans in use by classes')
              : null,
            json.delivery_record_count
              ? plural(json.delivery_record_count, 'week already taught', 'weeks already taught')
              : null,
          ].filter(Boolean).join('\n• ');

          // Say plainly what will be lost. "Live plans" and "weeks already taught" mean real
          // teaching history, so name that rather than hiding it behind the word "blockers".
          const warning = json.live_plan_count || json.delivery_record_count
            ? '\n\nThis includes work classes are already using. Deleting removes it for good.'
            : '';

          if (
            window.confirm(
              `This curriculum is still being used by:\n\n• ${detail || json.error}${warning}\n\nDelete it and everything above?`
            )
          ) {
            await handleDeleteItem(id, true);
            return;
          }
          return;
        }
        throw new Error(json.error || 'Failed to delete curriculum');
      }

      toast.success(force ? 'Curriculum deleted, along with everything that was using it' : 'Curriculum deleted');
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || 'Deletion failed', { duration: 9000 });
      setLastOpErrors([{ id, error: err.message || 'Deletion failed' }]);
      await loadBlockers(id);
      setExpandedId(id);
    } finally {
      setDeletingId(null);
    }
  };

  const formatBulkResult = (json: any) => {
    const errors = Array.isArray(json.errors) ? json.errors : [];
    setLastOpErrors(errors.length ? errors : null);
    if (errors.length) {
      const preview = errors
        .slice(0, 3)
        .map((e: any) => `${String(e.id).slice(0, 8)}…: ${e.error}`)
        .join('\n');
      toast.error(
        `Deleted ${json.deletedCount ?? 0}/${json.totalRequested ?? 0}. ${errors.length} failed.\n${preview}`,
        { duration: 12000, style: { maxWidth: '36rem', whiteSpace: 'pre-wrap' } }
      );
      return false;
    }
    return true;
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedIds.length === 1 ? 'the curriculum you ticked' : `the ${selectedIds.length} curricula you ticked`} and everything using ${selectedIds.length === 1 ? 'it' : 'them'}? This includes class plans and records of weeks taught. This cannot be undone.`)) return;

    setIsProcessingBulk(true);
    setLastOpErrors(null);
    try {
      const res = await fetch('/api/curricula/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const json = await res.json();
      if (!res.ok && res.status !== 207) throw new Error(json.error || 'Bulk delete failed');

      if (formatBulkResult(json)) {
        toast.success(`Deleted ${json.deletedCount} curriculum record(s)`);
        setSelectedIds([]);
      }
      onRefresh();
      void inspectDebris();
    } catch (err: any) {
      toast.error(err.message || 'Bulk delete failed');
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const handleMasterReset = async () => {
    if (resetConfirmInput.trim() !== 'RESET') {
      toast.error("Please type 'RESET' in uppercase to confirm.");
      return;
    }

    setIsProcessingBulk(true);
    setLastOpErrors(null);
    try {
      const res = await fetch('/api/curricula/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset_all: true, confirmation: 'RESET' }),
      });
      const json = await res.json();
      if (!res.ok && res.status !== 207) throw new Error(json.error || 'Master wipe failed');

      const remaining = json.debris_remaining?.orphan_releases ?? 0;
      if (formatBulkResult(json)) {
        toast.success(
          `Wipe complete. Removed ${json.deletedCount} curricula` +
            (json.debris_purged ? ` and ${json.debris_purged} orphan edition(s)` : '') +
            (remaining ? `. ${remaining} orphan edition(s) still remain — inspect debris below.` : '.'),
          { duration: 10000 }
        );
        setShowResetModal(false);
        setResetConfirmInput('');
        setSelectedIds([]);
      }
      onRefresh();
      void inspectDebris();
    } catch (err: any) {
      toast.error(err.message || 'Master wipe failed', { duration: 10000 });
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const inspectDebris = async () => {
    if (!isAdmin) return;
    setDebrisLoading(true);
    try {
      const res = await fetch('/api/curricula/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inspect_debris: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to inspect debris');
      setDebris({
        ...json.summary,
        items: json.debris?.orphan_releases || [],
        teaching_items: {
          lesson_plans: json.debris?.teaching?.orphan_lesson_plans || [],
          lessons: json.debris?.teaching?.orphan_lessons || [],
          assignments: json.debris?.teaching?.orphan_assignments || [],
          flashcards: json.debris?.teaching?.orphan_flashcards || [],
        },
      });
    } catch (err: any) {
      toast.error(err.message || 'Debris inspection failed');
    } finally {
      setDebrisLoading(false);
    }
  };

  const handlePurgeDebris = async () => {
    if (purgeConfirm.trim() !== 'PURGE') {
      toast.error("Type PURGE to confirm.");
      return;
    }
    setIsProcessingBulk(true);
    try {
      const res = await fetch('/api/curricula/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purge_debris: true, confirmation: 'PURGE' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Debris purge failed');
      toast.success(
        `Cleared ${json.purged_releases} released ${json.purged_releases === 1 ? 'copy' : 'copies'}` +
          (json.teaching_purged
            ? `, ${json.teaching_purged.lesson_plans || 0} plans, ${json.teaching_purged.lessons || 0} lessons, ${json.teaching_purged.assignments || 0} assignments, ${json.teaching_purged.flashcards || 0} flashcards`
            : '')
      );
      setShowPurgeModal(false);
      setPurgeConfirm('');
      await inspectDebris();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || 'Debris purge failed', { duration: 10000 });
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const handleToggleVisibility = async (item: any) => {
    try {
      const newStatus = !item.is_visible_to_school;
      const res = await fetch(`/api/curricula/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_visible_to_school: newStatus }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error || 'Failed to update visibility');
      }
      toast.success(newStatus ? 'The school can see it now' : 'It is hidden from the school');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update visibility');
    }
  };

  const handleUnpublish = async (id: string) => {
    if (!window.confirm('Take this back from schools?\n\nSchools and families will no longer see it, and no new class can start from it. Classes already teaching keep their plan. You can release it again.')) return;
    try {
      const res = await fetch('/api/curricula/unpublish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ curriculum_id: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'It was not taken back. Please try again.');
      toast.success('It is taken back from schools');
      onRefresh();
      void loadBlockers(id);
    } catch (err: any) {
      toast.error(err.message || 'It was not taken back. Please try again.');
    }
  };

  const debrisTotal =
    (debris?.orphan_releases || 0) +
    (debris?.delivery_schedules || 0) +
    (debris?.adoptions || 0) +
    (debris?.offering_directions || 0) +
    (debris?.week_tracking_on_orphans || 0) +
    (debris?.teaching?.total || 0);

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search the library"
              placeholder="Find a course or school"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-border bg-card pl-10 pr-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <div className="flex w-full gap-1 rounded-xl bg-muted p-1 sm:w-auto">
                {(
                  [
                    ['all', 'All', curricula.length],
                    ['released', 'With schools', curricula.filter(reaches).length],
                    ['waiting', 'Not yet', curricula.filter((item) => !reaches(item)).length],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={visibilityFilter === key}
                    onClick={() => setVisibilityFilter(key)}
                    className={`min-h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-bold ${
                      visibilityFilter === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label} ({count})
                  </button>
                ))}
              </div>
            )}

            {isAdmin && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleBulkDeleteSelected}
                disabled={isProcessingBulk}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                <TrashIcon className="w-3.5 h-3.5" />
                Delete {selectedIds.length}
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              className={`flex items-center gap-1.5 ${BUTTON}`}
            >
              <ArrowPathIcon className="w-3.5 h-3.5 text-primary" /> Refresh
            </button>

            {isAdmin && (
              <details className="relative">
                <summary className={`flex cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden ${BUTTON}`}>
                  Clean up
                </summary>
                <div className="absolute left-0 z-30 mt-2 w-64 space-y-2 rounded-2xl border border-border bg-card p-3 shadow-xl">
                  <p className="text-xs leading-5 text-muted-foreground">
                    Rarely needed.
                  </p>
                  <button
                    type="button"
                    onClick={() => void inspectDebris()}
                    disabled={debrisLoading}
                    className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-amber-500/40 px-3 py-2 text-left text-xs font-bold text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
                  >
                    <ExclamationTriangleIcon className="h-4 w-4" />
                    {debrisLoading ? 'Checking…' : 'Check for leftover records'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowResetModal(true)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-rose-500/40 px-3 py-2 text-left text-xs font-bold text-rose-700 hover:bg-rose-500/10 dark:text-rose-300"
                  >
                    <ExclamationTriangleIcon className="h-4 w-4" />
                    Delete every curriculum
                  </button>
                </div>
              </details>
            )}
          </div>
        </div>
      </div>

      {lastOpErrors && lastOpErrors.length > 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2">
          <p className="text-xs font-black uppercase tracking-wider text-rose-500">
            Not deleted ({lastOpErrors.length})
          </p>
          <ul className="space-y-2 max-h-48 overflow-y-auto">
            {lastOpErrors.map((e) => (
              <li key={`${e.id}-${e.error}`} className="text-xs text-foreground bg-card/70 border border-border rounded-xl px-3 py-2">
                <button
                  type="button"
                  className="font-mono text-primary mr-2 font-semibold"
                  onClick={() => {
                    setSearch(e.id);
                    void loadBlockers(e.id);
                    setExpandedId(e.id);
                  }}
                >
                  {e.id}
                </button>
                <span className="text-muted-foreground">{e.error}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {isAdmin && debris && (
        <div className={`rounded-2xl border p-4 space-y-3 ${
          debrisTotal > 0
            ? 'border-amber-500/40 bg-amber-500/10'
            : 'border-emerald-500/30 bg-emerald-500/10'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-foreground">
                Leftover records
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {debrisTotal === 0
                  ? 'Nothing is left over.'
                  : `Records whose curriculum was deleted: ${debris.orphan_releases} released copies, ${debris.delivery_schedules} schedules, ${debris.adoptions} school links` +
                    (debris.teaching
                      ? `, ${debris.teaching.lesson_plans} class plans, ${debris.teaching.lessons} lessons, ${debris.teaching.assignments} assignments, ${debris.teaching.flashcards} practice cards, ${debris.teaching.exams + debris.teaching.cbt_exams} tests`
                      : '')}
              </p>
            </div>
            {(debris.orphan_releases > 0 || (debris.teaching?.total || 0) > 0) && (
              <button
                type="button"
                onClick={() => setShowPurgeModal(true)}
                className="px-4 py-2 text-xs font-black uppercase tracking-wider bg-amber-700 text-white rounded-xl hover:bg-amber-700"
              >
                Clear leftovers
              </button>
            )}
          </div>
          {(debris.items?.length || 0) > 0 && (
            <ul className="space-y-2 max-h-56 overflow-y-auto">
              {debris.items!.map((item) => (
                <li key={item.id} className="text-xs bg-card border border-border rounded-xl px-3 py-2 flex flex-wrap gap-2 items-center justify-between">
                  <div className="min-w-0">
                    <p className="font-bold text-foreground truncate">{item.title || 'Untitled edition'}</p>
                    <p className="font-mono text-muted-foreground">{item.id}</p>
                  </div>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-full bg-muted text-muted-foreground">
                    {item.status || 'unknown'} {item.version_tag ? `· ${item.version_tag}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {(debris.teaching_items?.lesson_plans?.length ||
            debris.teaching_items?.assignments?.length ||
            debris.teaching_items?.flashcards?.length ||
            debris.teaching_items?.lessons?.length) ? (
            <div className="space-y-2 pt-2 border-t border-border/60">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-300">
                Lessons and class work left over
              </p>
              <ul className="space-y-1 max-h-40 overflow-y-auto text-xs">
                {(debris.teaching_items?.lesson_plans || []).slice(0, 8).map((p: any) => (
                  <li key={`plan-${p.id}`} className="font-mono text-muted-foreground">
                    plan {p.id} · {p.reason || p.status || 'orphan'}
                  </li>
                ))}
                {(debris.teaching_items?.assignments || []).slice(0, 8).map((a: any) => (
                  <li key={`asg-${a.id}`} className="text-muted-foreground">
                    assignment: {a.title || a.id} · {a.reason || 'orphan'}
                  </li>
                ))}
                {(debris.teaching_items?.flashcards || []).slice(0, 8).map((f: any) => (
                  <li key={`fc-${f.id}`} className="text-muted-foreground">
                    flashcard: {f.title || f.id} · {f.reason || 'orphan'}
                  </li>
                ))}
                {(debris.teaching_items?.lessons || []).slice(0, 8).map((l: any) => (
                  <li key={`ls-${l.id}`} className="text-muted-foreground">
                    lesson: {l.title || l.id} · {l.reason || 'orphan'}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-card border border-dashed border-border rounded-2xl space-y-4 shadow-sm px-4">
          <BookOpenIcon className="w-12 h-12 text-muted-foreground/30 mx-auto" />
          <div className="space-y-1">
            <p className="text-base font-black text-foreground">
              {search ? 'Nothing matches that search' : 'No curricula yet'}
            </p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              {search
                ? 'Try a different course or school name.'
                : 'Start with one course. Build the week-by-week plan, then make it official.'}
            </p>
          </div>
          {!search && onCreateCurriculum ? (
            <button
              type="button"
              onClick={onCreateCurriculum}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-black"
            >
              <SparklesIcon className="w-4 h-4" />
              Create first curriculum
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {isAdmin && filtered.length > 1 && (
            <label className="flex min-h-9 w-fit cursor-pointer select-none items-center gap-2.5 px-4 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={selectedIds.length === filtered.length}
                onChange={toggleSelectAll}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              Tick all {filtered.length}
            </label>
          )}

          <ul className="space-y-3">
            {filtered.map((item) => {
              const title = item.courses?.title || item.content?.course_title || 'Course without a name';
              const programName = item.courses?.programs?.name || '';
              const terms = item.content?.terms ?? [];
              const weeks = terms.reduce((sum: number, t: any) => sum + (t.weeks?.length ?? 0), 0);
              const isExpanded = expandedId === item.id;
              const isSelected = selectedIds.includes(item.id);
              const blockers = blockersById[item.id];
              const live = liveEditionOf(item);
              const reached = reaches(item);
              const takenBack = !item.school_id && !live && editionsOf(item).length > 0;
              const status = item.school_id
                ? reached
                  ? 'The school can see it'
                  : 'Hidden from the school'
                : live
                  ? `Released${live.academic_session ? ` for ${live.academic_session}` : ''}`
                  : takenBack
                    ? 'Taken back from schools'
                    : 'Not released yet';

              return (
                <li key={item.id} className={`rounded-2xl border bg-card ${isSelected ? 'border-primary' : 'border-border'}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 sm:flex-nowrap sm:p-4">
                    {isAdmin && (
                      <label className="flex h-11 w-7 shrink-0 cursor-pointer items-center">
                        <input
                          type="checkbox"
                          aria-label={`Tick ${title}`}
                          checked={isSelected}
                          onChange={() => toggleSelect(item.id)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                      </label>
                    )}
                    <div className="min-w-0 flex-1 basis-3/4 sm:basis-auto">
                      <h3 className="text-base font-bold leading-6 text-foreground">{title}</h3>
                      <p className="text-sm leading-6 text-muted-foreground">
                        {[
                          programName,
                          item.school_id ? `Only for ${item.schools?.name ?? 'one school'}` : 'For all schools',
                          `${terms.length} ${terms.length === 1 ? 'term' : 'terms'}, ${weeks} weeks`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p className={`text-sm font-bold ${reached ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}`}>{status}</p>
                    </div>
                    <div className="flex w-full gap-2 sm:w-auto">
                      <button
                        type="button"
                        onClick={() => onSelectCurriculum(item)}
                        className="min-h-11 flex-1 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-90"
                      >
                        Open
                      </button>
                      <button type="button" aria-expanded={isExpanded} onClick={() => toggleExpand(item.id)} className={`flex-1 ${BUTTON}`}>
                        {isExpanded ? 'Close' : 'Details'}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="space-y-4 border-t border-border p-4 text-sm">
                      <div className="grid gap-3 md:grid-cols-3">
                        {terms.map((t: any, termIndex: number) => (
                          <details key={`${t.year ?? 1}-${t.term}-${termIndex}`} className="rounded-xl border border-border p-3">
                            <summary className="min-h-6 cursor-pointer font-bold text-foreground">
                              {Number(t.year ?? 1) > 1 ? `Year ${t.year}, ` : ''}
                              {partName(t.term, (t as { year?: number }).year)}: {(t.weeks ?? []).length} weeks
                            </summary>
                            <ol className="mt-2 space-y-1 leading-5 text-muted-foreground">
                              {(t.weeks ?? []).map((w: any) => (
                                <li key={w.week}>
                                  {w.week}. {w.topic || w.title || 'No topic yet'}
                                </li>
                              ))}
                            </ol>
                          </details>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-bold text-foreground">Who is using it</p>
                          <button type="button" onClick={() => void loadBlockers(item.id)} className="min-h-11 font-bold text-primary hover:underline">
                            Check again
                          </button>
                        </div>
                        {blockers?.loading && <p className="text-muted-foreground">Checking…</p>}
                        {blockers?.error && <p className="text-rose-700 dark:text-rose-300">{blockers.error}</p>}
                        {!blockers?.loading && !blockers?.error && blockers?.dependents?.length === 0 && (
                          <p className="text-muted-foreground">
                            {live ? 'It is released, but no class is teaching from it yet.' : 'No class or school is using it.'}
                          </p>
                        )}
                        {(blockers?.dependents?.length || 0) > 0 && (
                          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                            {blockers!.dependents.map((d) => (
                              <li key={`${d.kind}-${d.id}`} className="flex flex-wrap items-center justify-between gap-x-4 px-3 py-2">
                                <span className="min-w-0 flex-1 basis-60">
                                  <span className="font-bold text-foreground">{d.label}</span>
                                  <span className="block leading-5 text-muted-foreground">
                                    {KIND_LABEL[d.kind] || 'Record'}: {d.detail}. If you delete the curriculum, this {WHAT_HAPPENS[d.onCleanup] ?? 'may change'}.
                                  </span>
                                </span>
                                {d.href && (
                                  <Link href={d.href} className="inline-flex min-h-11 items-center font-bold text-primary hover:underline">
                                    Open
                                  </Link>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                          {item.school_id ? (
                            <button type="button" onClick={() => void handleToggleVisibility(item)} className={BUTTON}>
                              {reached ? 'Hide it from the school' : 'Show it to the school'}
                            </button>
                          ) : (
                            live && (
                              <button type="button" onClick={() => void handleUnpublish(item.id)} className={BUTTON}>
                                Take it back from schools
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Delete ${title}?\n\nIf anything still uses it, you will see what before it goes.`)) void handleDeleteItem(item.id);
                            }}
                            disabled={deletingId === item.id}
                            className="min-h-11 rounded-xl border border-border bg-background px-3.5 text-sm font-bold text-rose-700 hover:bg-muted disabled:opacity-50 dark:text-rose-300"
                          >
                            {deletingId === item.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {showResetModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div role="dialog" aria-modal="true" className="bg-card border border-rose-500/50 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-5 text-left">
            <div className="flex items-center gap-3 text-rose-500">
              <div className="p-3 bg-rose-500/10 rounded-xl border border-rose-500/20">
                <ExclamationTriangleIcon className="w-8 h-8 flex-shrink-0 animate-pulse" />
              </div>
              <div>
                <h3 className="text-lg font-black uppercase tracking-tight text-foreground">Delete everything</h3>
                <p className="text-xs text-rose-600 dark:text-rose-400 font-bold">This cannot be undone</p>
              </div>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Deletes all <strong className="text-foreground">
                {curricula.length === 1 ? '1 curriculum' : `${curricula.length} curricula`}
              </strong> and everything built from them — class plans, lessons, assignments and
              the record of which schools were using them. Anything that fails is listed here.
            </p>

            <div className="bg-rose-500/10 border border-rose-500/30 p-4 rounded-xl space-y-2">
              <p className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase tracking-widest">
                Type RESET to confirm deletion:
              </p>
              <input
                type="text"
                placeholder="RESET"
                value={resetConfirmInput}
                onChange={(e) => setResetConfirmInput(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-background border border-border text-foreground font-mono text-sm uppercase rounded-lg focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowResetModal(false);
                  setResetConfirmInput('');
                }}
                className="flex-1 py-3 border border-border text-xs font-bold rounded-xl hover:bg-muted transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMasterReset}
                disabled={resetConfirmInput.trim() !== 'RESET' || isProcessingBulk}
                className="flex-1 py-3 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-md"
              >
                {isProcessingBulk ? 'Deleting...' : 'Yes, delete everything'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPurgeModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div role="dialog" aria-modal="true" className="bg-card border border-amber-500/50 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-5 text-left">
            <h3 className="text-lg font-black uppercase tracking-tight text-foreground">Clear leftovers</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Removes lessons, assignments, flashcards and exams whose curriculum no longer exists.
              Nothing still in use is touched. Type PURGE to confirm.
            </p>
            <input
              type="text"
              placeholder="PURGE"
              value={purgeConfirm}
              onChange={(e) => setPurgeConfirm(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-background border border-border text-foreground font-mono text-sm uppercase rounded-lg focus:outline-none focus:border-amber-500"
            />
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowPurgeModal(false);
                  setPurgeConfirm('');
                }}
                className="flex-1 py-3 border border-border text-xs font-bold rounded-xl hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePurgeDebris}
                disabled={purgeConfirm.trim() !== 'PURGE' || isProcessingBulk}
                className="flex-1 py-3 bg-amber-700 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider rounded-xl"
              >
                {isProcessingBulk ? 'Clearing…' : 'Clear them'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
