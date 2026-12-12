'use client';

import { useEffect, useMemo, useState } from 'react';
import { AcademicCapIcon, CheckCircleIcon, MagnifyingGlassIcon, UserGroupIcon } from '@/lib/icons';
import { SINGLE_GRADES } from '@/lib/classes/naming';

export interface SourceSchoolClassOption {
  id: string;
  name: string;
  qa_grade_key?: string | null;
  teacher_name?: string | null;
  student_count: number;
}

export interface PullableStudentOption {
  id: string;
  full_name: string;
  class_id?: string | null;
  grade?: string | null;
  suggested_grade?: string | null;
  current_class_name?: string | null;
  class_name?: string | null;
  section_class?: string | null;
  is_feeder_promotion?: boolean;
  requires_transfer_request?: boolean;
}

interface PullFromClassPanelProps {
  classId: string;
  className: string;
  currentSessionLabel: string;
  defaultGradeLabel: string;
  schoolClasses: SourceSchoolClassOption[];
  availableStudents: PullableStudentOption[];
  loading: boolean;
  onPullComplete: (summary: string, enrolledIds: string[]) => Promise<void> | void;
  onOpenRegisterNew?: () => void;
}

/**
 * Self-contained "Pull from Class" workflow for a new session.
 * Lets a teacher select an entire source class (e.g. last session's JSS 1),
 * untick anyone who didn't move up, choose how grades map for this session,
 * and batch-enrol them cleanly into the live session without touching past reports.
 */
export function PullFromClassPanel({
  classId,
  className,
  currentSessionLabel,
  defaultGradeLabel,
  schoolClasses,
  availableStudents,
  loading,
  onPullComplete,
  onOpenRegisterNew,
}: PullFromClassPanelProps) {
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [filterText, setFilterText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [gradeMode, setGradeMode] = useState<'auto' | 'retain' | string>('auto');
  const [pulling, setPulling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const unassignedCount = useMemo(
    () => availableStudents.filter((s) => !s.class_id).length,
    [availableStudents],
  );

  // Auto-select the first class (prioritizing classes with feeder promotions) when loaded
  useEffect(() => {
    if (selectedSourceId) return;
    if (schoolClasses.length > 0) {
      const feederClassId = availableStudents.find((s) => s.is_feeder_promotion && s.class_id)?.class_id;
      setSelectedSourceId(feederClassId || schoolClasses[0].id);
    } else if (unassignedCount > 0) {
      setSelectedSourceId('__unassigned__');
    }
  }, [schoolClasses, availableStudents, unassignedCount, selectedSourceId]);

  const sourceStudents = useMemo(() => {
    if (!selectedSourceId) return [];
    const base =
      selectedSourceId === '__all__'
        ? availableStudents
        : selectedSourceId === '__unassigned__'
          ? availableStudents.filter((s) => !s.class_id)
          : availableStudents.filter((s) => s.class_id === selectedSourceId);
    const q = filterText.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        (s.full_name || '').toLowerCase().includes(q)
        || (s.grade || '').toLowerCase().includes(q)
        || (s.current_class_name || s.class_name || s.section_class || '').toLowerCase().includes(q),
    );
  }, [availableStudents, selectedSourceId, filterText]);

  // Pre-tick all eligible students whenever the teacher switches source class
  useEffect(() => {
    const eligible = sourceStudents
      .filter((s) => !s.requires_transfer_request)
      .map((s) => s.id);
    setSelectedIds(new Set(eligible));
    setErrorMsg(null);
  }, [selectedSourceId, sourceStudents.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const eligibleInView = useMemo(
    () => sourceStudents.filter((s) => !s.requires_transfer_request),
    [sourceStudents],
  );

  const allSelected =
    eligibleInView.length > 0 && eligibleInView.every((s) => selectedIds.has(s.id));

  const toggleStudent = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleInView.map((s) => s.id)));
    }
  };

  const resolvePreviewGrade = (stu: PullableStudentOption): string => {
    if (gradeMode === 'retain') return stu.grade || 'Keep';
    if (gradeMode !== 'auto') return gradeMode;
    return defaultGradeLabel || stu.suggested_grade || stu.grade || '';
  };

  const handlePull = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || pulling) return;
    setPulling(true);
    setErrorMsg(null);
    try {
      const isRetain = gradeMode === 'retain';
      const explicitTarget = gradeMode !== 'auto' && gradeMode !== 'retain' ? gradeMode : (defaultGradeLabel || undefined);
      const res = await fetch(`/api/classes/${classId}/enroll`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentIds: ids,
          gradeAction: isRetain ? 'retain' : 'promote',
          promoteToClassGrade: !isRetain,
          targetGrade: isRetain ? undefined : explicitTarget,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Could not pull students from this class.');
      }
      const enrolledIds: string[] = Array.isArray(json.enrolledIds) ? json.enrolledIds : ids;
      const enrolledCount = enrolledIds.length;
      const sourceLabel =
        selectedSourceId === '__all__'
          ? 'School Directory'
          : selectedSourceId === '__unassigned__'
            ? 'Unassigned Directory'
            : schoolClasses.find((c) => c.id === selectedSourceId)?.name || 'selected class';
      const skippedText =
        typeof json.skipped === 'number' && json.skipped > 0
          ? ` (${json.skipped} skipped)`
          : '';
      await onPullComplete(
        `Pulled ${enrolledCount} student${enrolledCount === 1 ? '' : 's'} from ${sourceLabel} into ${className} for ${currentSessionLabel}${skippedText}. Past session reports stayed locked.`,
        enrolledIds,
      );
    } catch (e: any) {
      setErrorMsg(e?.message || 'Could not pull students.');
    } finally {
      setPulling(false);
    }
  };

  if (loading) {
    return (
      <p className="py-5 text-center text-xs font-semibold text-muted-foreground">
        Loading classes in your school…
      </p>
    );
  }

  if (schoolClasses.length === 0 && unassignedCount === 0) {
    return (
      <div className="rounded-xl border border-border bg-background p-4 text-center text-xs text-muted-foreground">
        No other classes with available students in this school right now. Use <strong>Add / Paste Names</strong> to onboard new students.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Step A: Pick Source Class */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-black text-foreground">
          Pick a class to pull students from into {className} ({currentSessionLabel}):
        </p>
        <div className="flex flex-wrap gap-1.5">
          {schoolClasses.map((sc) => {
            const active = selectedSourceId === sc.id;
            return (
              <button
                key={`pull-src-${sc.id}`}
                type="button"
                onClick={() => setSelectedSourceId(sc.id)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors touch-manipulation ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-background text-foreground hover:border-primary/40'
                }`}
              >
                <UserGroupIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{sc.name}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'}`}>
                  {sc.student_count}
                </span>
              </button>
            );
          })}
          {unassignedCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedSourceId('__unassigned__')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors touch-manipulation ${
                selectedSourceId === '__unassigned__'
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-background text-foreground hover:border-primary/40'
              }`}
            >
              <span>Unassigned</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${selectedSourceId === '__unassigned__' ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'}`}>
                {unassignedCount}
              </span>
            </button>
          )}
          {availableStudents.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedSourceId('__all__')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors touch-manipulation ${
                selectedSourceId === '__all__'
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-background text-foreground hover:border-primary/40'
              }`}
            >
              <span>All School</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${selectedSourceId === '__all__' ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'}`}>
                {availableStudents.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Step B: Grade mapping & quick filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Filter students in selected source class"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter students in this class…"
            className="min-h-10 w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>
        <select
          aria-label="New session grade for pulled students"
          value={gradeMode}
          onChange={(e) => setGradeMode(e.target.value)}
          className="min-h-10 shrink-0 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground outline-none focus:border-primary"
        >
          <option value="auto">
            {currentSessionLabel} Grade: Auto ({defaultGradeLabel || 'Class grade / +1'})
          </option>
          <option value="retain">Keep Each Student&apos;s Current Grade</option>
          {SINGLE_GRADES.map((g) => (
            <option key={`pull-g-${g}`} value={g}>Set All to: {g}</option>
          ))}
        </select>
      </div>

      {/* Step C: Tick-list preview */}
      <div className="rounded-xl border border-border bg-background overflow-hidden">
        <div className="flex items-center justify-between gap-2 bg-muted/40 px-3 py-2 text-[11px] font-black text-muted-foreground border-b border-border">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              className="h-4 w-4 accent-emerald-700"
            />
            <span>
              Selected ({selectedIds.size} of {eligibleInView.length})
            </span>
          </label>
          <span className="text-[10px] uppercase tracking-wider">New Session Grade</span>
        </div>
        {sourceStudents.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No students match your filter.</p>
        ) : (
          <div className="max-h-56 overflow-y-auto divide-y divide-border">
            {sourceStudents.map((stu) => {
              const locked = Boolean(stu.requires_transfer_request);
              const checked = !locked && selectedIds.has(stu.id);
              const nextGrade = resolvePreviewGrade(stu);
              return (
                <label
                  key={`pull-stu-${stu.id}`}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2 text-xs transition-colors ${
                    locked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-muted/30'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={checked}
                      onChange={() => toggleStudent(stu.id)}
                      className="h-4 w-4 shrink-0 accent-emerald-700"
                    />
                    <span className="min-w-0">
                      <span className="block font-bold text-foreground truncate">{stu.full_name}</span>
                      <span className="block text-[10px] text-muted-foreground truncate">
                        {stu.grade || 'No grade'}{stu.is_feeder_promotion ? ' · Feeder class' : ''}
                      </span>
                    </span>
                  </span>
                  {locked ? (
                    <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                      Other Teacher
                    </span>
                  ) : (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                      <AcademicCapIcon className="h-3 w-3" />
                      {nextGrade || 'Auto'}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>

      {errorMsg && (
        <p className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </p>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span>
            Unique to <strong>{currentSessionLabel}</strong> — past term reports stay locked.
          </span>
          {onOpenRegisterNew && (
            <button
              type="button"
              onClick={onOpenRegisterNew}
              className="font-bold text-primary hover:underline"
            >
              + Full Registration Form
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={pulling || selectedIds.size === 0}
          onClick={() => void handlePull()}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-45 touch-manipulation"
        >
          <CheckCircleIcon className="h-4 w-4 shrink-0" />
          <span>
            {pulling
              ? 'Pulling Students…'
              : `Pull ${selectedIds.size} Student${selectedIds.size === 1 ? '' : 's'} into ${className}`}
          </span>
        </button>
      </div>
    </div>
  );
}
