'use client';

import React from 'react';

export interface ClassSmartStudentLookupProps {
  typed: string;
  className: string;
  loadingSchoolPool: boolean;
  visibleCurrent: any[];
  visibleInactive: any[];
  schoolSearchMatches: any[];
  schoolSuggestionsPool: any[];
  destinationClasses: any[];
  checkedSchoolAdoptIds: Set<string>;
  onToggleChecked: (studentId: string) => void;
  onSetCheckedIds: (ids: Set<string>) => void;
  schoolAdoptDestClassId: string;
  onChangeDestClassId: (id: string) => void;
  schoolAdoptTargetGrade: string;
  defaultEntryGrade: string | null;
  processingStudent: string | null;
  bulkAdoptingSchool: boolean;
  savingSessionConfirm: boolean;
  onAdoptStudents: (studentIds: string[]) => Promise<void>;
  onRegisterNew: (name: string) => void;
  onRequestTransfer: (student: any) => void;
  onClearSearch: () => void;
}

/**
 * Real-time smart student lookup panel with clear Origin Identification badges
 * (Current Class, From Other Class, Sister School, Unassigned School Record,
 * Other Teacher with 1-tap Transfer Request) and a duplicate-preventing New
 * Student registration guard.
 */
export function ClassSmartStudentLookup({
  typed,
  className,
  loadingSchoolPool,
  visibleCurrent,
  visibleInactive,
  schoolSearchMatches,
  schoolSuggestionsPool,
  destinationClasses,
  checkedSchoolAdoptIds,
  onToggleChecked,
  onSetCheckedIds,
  schoolAdoptDestClassId,
  onChangeDestClassId,
  schoolAdoptTargetGrade,
  defaultEntryGrade,
  processingStudent,
  bulkAdoptingSchool,
  savingSessionConfirm,
  onAdoptStudents,
  onRegisterNew,
  onRequestTransfer,
  onClearSearch,
}: ClassSmartStudentLookupProps) {
  if (typed.length < 2 && checkedSchoolAdoptIds.size === 0) return null;

  const adoptableMatches = schoolSearchMatches.filter((s: any) => !s.requires_transfer_request);
  const allMatchesTicked =
    adoptableMatches.length > 0 && adoptableMatches.every((s: any) => checkedSchoolAdoptIds.has(s.id));
  const basketStudents = schoolSuggestionsPool.filter((s: any) => checkedSchoolAdoptIds.has(s.id));
  const explicitGrade =
    schoolAdoptTargetGrade && schoolAdoptTargetGrade !== '__retain__' ? schoolAdoptTargetGrade : '';
  const totalMatches = visibleCurrent.length + visibleInactive.length + schoolSearchMatches.length;

  return (
    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.04] p-2.5 text-left space-y-2">
      {/* Persistent Multi-Search Adopt Basket */}
      {checkedSchoolAdoptIds.size > 0 && (
        <div className="rounded-xl border border-emerald-500/40 bg-card p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-black text-emerald-800 dark:text-emerald-200">
              ✓ {checkedSchoolAdoptIds.size} Selected to Adopt
            </span>
            <button
              type="button"
              onClick={() => onSetCheckedIds(new Set())}
              className="text-[10px] font-bold text-muted-foreground hover:text-foreground underline"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
            {basketStudents.map((b: any) => (
              <span
                key={`basket-${b.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-foreground"
              >
                <span>{b.full_name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${b.full_name} from selection`}
                  onClick={() => onToggleChecked(b.id)}
                  className="text-rose-600 dark:text-rose-400 hover:opacity-80"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
            {destinationClasses.length > 0 && (
              <select
                aria-label="Target class for adoption"
                value={schoolAdoptDestClassId}
                onChange={(e) => onChangeDestClassId(e.target.value)}
                className="h-8 rounded-lg border border-border bg-background px-2 text-[11px] font-bold text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">Class: {className || 'This Class'} (Default)</option>
                {destinationClasses.map((d: any) => (
                  <option key={`adopt-dest-${d.id}`} value={d.id}>
                    Class: {d.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={bulkAdoptingSchool}
              onClick={async () => {
                await onAdoptStudents([...checkedSchoolAdoptIds]);
                onClearSearch();
              }}
              className="ml-auto h-8 shrink-0 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 text-[11px] font-black uppercase text-white shadow-xs disabled:opacity-40"
            >
              {bulkAdoptingSchool ? 'Adopting…' : `+ Adopt All (${checkedSchoolAdoptIds.size})`}
            </button>
          </div>
        </div>
      )}

      {/* Origin Check: Already in THIS class */}
      {typed.length >= 2 && visibleCurrent.length > 0 && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-900 dark:text-sky-100 flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">
            ✓ {visibleCurrent.length} match{visibleCurrent.length === 1 ? '' : 'es'}{' '}
            <strong>already in this class</strong> (
            {visibleCurrent
              .slice(0, 2)
              .map((s: any) => s.full_name)
              .join(', ')}
            {visibleCurrent.length > 2 ? '…' : ''})
          </span>
          <span className="text-[10px] font-black uppercase tracking-wider text-sky-700 dark:text-sky-300">
            Origin: Current Class
          </span>
        </div>
      )}

      {/* Loading hint */}
      {typed.length >= 2 && loadingSchoolPool && schoolSearchMatches.length === 0 && (
        <p className="text-[11px] font-semibold text-muted-foreground px-1">
          Checking school records for “{typed}”…
        </p>
      )}

      {/* School & Sister-School Matches with Clear Origin Badges & 1-Tap Transfer */}
      {schoolSearchMatches.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-200">
              Existing School Records ({schoolSearchMatches.length}) — Verify origin before adding
            </span>
            {adoptableMatches.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const next = new Set(checkedSchoolAdoptIds);
                  if (allMatchesTicked) adoptableMatches.forEach((s: any) => next.delete(s.id));
                  else adoptableMatches.forEach((s: any) => next.add(s.id));
                  onSetCheckedIds(next);
                }}
                className="rounded-md border border-emerald-500/40 bg-card px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/15"
              >
                {allMatchesTicked ? 'Untick Shown' : `Tick Shown (${adoptableMatches.length})`}
              </button>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
            {schoolSearchMatches.map((s: any) => {
              const locked = Boolean(s.requires_transfer_request);
              const isTicked = !locked && checkedSchoolAdoptIds.has(s.id);
              const targetG =
                schoolAdoptTargetGrade === '__retain__'
                  ? s.grade
                  : explicitGrade || s.suggested_grade || defaultEntryGrade;
              const originBadge = s.sister_school_name
                ? {
                    label: `Sister School · ${s.sister_school_name}`,
                    cls: 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-200 border-indigo-500/30',
                  }
                : s.current_class_name
                  ? {
                      label: `From ${s.current_class_name}`,
                      cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-500/30',
                    }
                  : {
                      label: 'Unassigned · School Record',
                      cls: 'bg-violet-500/15 text-violet-800 dark:text-violet-200 border-violet-500/30',
                    };
              return (
                <div
                  key={`sm-${s.id}`}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                    isTicked ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-border bg-card'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {!locked && (
                      <input
                        type="checkbox"
                        checked={isTicked}
                        aria-label={`Select ${s.full_name} to adopt`}
                        onChange={() => onToggleChecked(s.id)}
                        className="h-4 w-4 shrink-0 rounded accent-emerald-600 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{s.full_name}</span>
                        <span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-black ${originBadge.cls}`}>
                          {originBadge.label}
                        </span>
                        {s.grade && (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-black uppercase text-foreground">
                            {s.grade}
                            {targetG && targetG !== s.grade ? ` → ${targetG}` : ''}
                          </span>
                        )}
                        {s.is_feeder_promotion && (
                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                            ★ Feeder
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {s.current_teacher_name
                          ? `Teacher: ${s.current_teacher_name}`
                          : s.email
                            ? `Account: ${s.email}`
                            : 'Existing school student record'}
                      </p>
                    </div>
                  </div>
                  {locked ? (
                    s.pending_transfer_request_id ? (
                      <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        Transfer Pending
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRequestTransfer(s)}
                        className="shrink-0 min-h-8 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-black uppercase text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 touch-manipulation"
                      >
                        Request Transfer
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      disabled={!!processingStudent || bulkAdoptingSchool}
                      onClick={async () => {
                        await onAdoptStudents([s.id]);
                        onClearSearch();
                      }}
                      className="shrink-0 min-h-8 rounded-lg bg-emerald-700 px-3 py-1 text-[10px] font-black uppercase text-white hover:bg-emerald-800 disabled:opacity-40 touch-manipulation"
                    >
                      {processingStudent === s.id ? '…' : `+ Adopt${targetG ? ` → ${targetG}` : ''}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Smart New Student Registration Guard */}
      {typed.length >= 2 && (
        <button
          type="button"
          disabled={savingSessionConfirm}
          onClick={() => onRegisterNew(typed)}
          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:opacity-50 touch-manipulation ${
            totalMatches === 0
              ? 'border-emerald-600/40 bg-emerald-700 text-white hover:bg-emerald-800'
              : 'border-dashed border-border bg-card/80 text-muted-foreground hover:text-foreground hover:border-primary/40'
          }`}
        >
          <span className="font-black truncate">
            {savingSessionConfirm
              ? 'Registering…'
              : totalMatches === 0
                ? `+ Register “${typed}” as New Student (${explicitGrade || defaultEntryGrade || 'auto grade'})`
                : `Not listed above? Register “${typed}” as a brand-new student`}
          </span>
          <span
            className={`shrink-0 text-[10px] font-black uppercase ${
              totalMatches === 0 ? 'text-white/85' : 'text-muted-foreground'
            }`}
          >
            Auto login + ID
          </span>
        </button>
      )}
    </div>
  );
}
