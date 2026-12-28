'use client';

import type { Dispatch, SetStateAction } from 'react';

export type MoveUpPlan = {
  schoolId: string;
  schoolName: string;
  currentSession: string;
  availableClasses: Array<{ id: string; name: string }>;
  skippedClasses: Array<{ id: string; name: string; reason: string }>;
  requireTeacherConfirmation: boolean;
  rows: Array<{
    row_key: string;
    from_class_id: string;
    from_class_name: string;
    from_grade: string;
    to_class_id: string | null;
    to_class_name: string | null;
    to_grade: string | null;
    is_terminal?: boolean;
    is_sister_school_move?: boolean;
    action: 'promote' | 'upgrade_in_place' | 'archive_graduated' | 'withdraw_terminal' | 'mark_inactive';
    student_count: number;
    enabled: boolean;
  }>;
};

/** One school's classes moving up. Nothing changes until the button at the bottom is pressed. */
export default function MoveUpDialog({ plan, setPlan, busy, run }: { plan: MoveUpPlan; setPlan: Dispatch<SetStateAction<MoveUpPlan | null>>; busy: boolean; run: () => Promise<void> }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Move classes up at ${plan.schoolName}`}
      className="fixed inset-0 z-[10050] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-border bg-primary/5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-primary">
              Move classes up, {plan.currentSession}
            </p>
            <h3 className="text-base sm:text-lg font-bold text-foreground truncate">
              {plan.schoolName}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setPlan(null)}
            disabled={busy}
            className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            Close
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {(() => {
            const active = plan.rows.filter((r) => r.enabled);
            const moving = active.filter((r) => r.action === 'promote').reduce((s, r) => s + r.student_count, 0);
            const inBand = active.filter((r) => r.action === 'upgrade_in_place').reduce((s, r) => s + r.student_count, 0);
            const graduating = active.filter((r) => r.action === 'archive_graduated').reduce((s, r) => s + r.student_count, 0);
            const inactive = active
              .filter((r) => r.action === 'mark_inactive' || r.action === 'withdraw_terminal')
              .reduce((s, r) => s + r.student_count, 0);
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-primary">{moving}</div>
                  <div className="text-xs font-bold text-muted-foreground">Move to another class</div>
                </div>
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{inBand}</div>
                  <div className="text-xs font-bold text-muted-foreground">Stay, next grade</div>
                </div>
                <div className="rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-foreground">{graduating}</div>
                  <div className="text-xs font-bold text-muted-foreground">Finished school</div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-amber-800 dark:text-amber-300">{inactive}</div>
                  <div className="text-xs font-bold text-muted-foreground">Not here now</div>
                </div>
              </div>
            );
          })()}

          <label className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={plan.requireTeacherConfirmation}
              onChange={(e) =>
                setPlan((prev) =>
                  prev ? { ...prev, requireTeacherConfirmation: e.target.checked } : prev,
                )
              }
              className="mt-0.5 rounded border-border accent-primary"
            />
            <span>
              <strong className="text-foreground">Let the teacher check each name.</strong>{' '}
              <span className="text-muted-foreground">
                Learners who move show in the new teacher&apos;s class to be checked. Learners with no higher class are marked as not here now.
              </span>
            </span>
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-muted-foreground">
                Classes, highest first ({plan.rows.filter((r) => r.enabled).length}/{plan.rows.length} selected)
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPlan((prev) =>
                      prev ? { ...prev, rows: prev.rows.map((r) => ({ ...r, enabled: true })) } : prev,
                    )
                  }
                  className="text-xs font-bold text-primary hover:underline"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPlan((prev) =>
                      prev ? { ...prev, rows: prev.rows.map((r) => ({ ...r, enabled: false })) } : prev,
                    )
                  }
                  className="text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-border divide-y divide-border">
              {plan.rows.map((row) => {
                const selectVal =
                  row.action === 'archive_graduated'
                    ? '__graduate__'
                    : row.action === 'withdraw_terminal'
                      ? '__withdraw__'
                      : row.action === 'mark_inactive'
                        ? '__inactive__'
                        : row.to_class_id || '__inactive__';
                return (
                  <div
                    key={row.row_key}
                    className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      row.enabled ? 'bg-card' : 'bg-muted/25 opacity-60'
                    }`}
                  >
                    <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) =>
                          setPlan((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  rows: prev.rows.map((r) =>
                                    r.row_key === row.row_key ? { ...r, enabled: e.target.checked } : r,
                                  ),
                                }
                              : prev,
                          )
                        }
                        aria-label={`Include ${row.from_class_name} ${row.from_grade}`}
                        className="mt-1 rounded border-border accent-primary"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-bold text-foreground truncate">
                            {row.from_class_name} · <span className="text-primary">{row.from_grade}</span>
                            {row.to_grade ? ` → ${row.to_grade}` : ''}
                          </p>
                          {row.is_terminal && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                              Last class here
                            </span>
                          )}
                          {row.is_sister_school_move && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                              Goes to the sister school
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {row.student_count} learner{row.student_count === 1 ? '' : 's'}
                        </p>
                      </div>
                    </label>

                    <select
                      aria-label={`Destination for ${row.from_class_name} ${row.from_grade}`}
                      disabled={!row.enabled}
                      value={selectVal}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlan((prev) => {
                          if (!prev) return prev;
                          return {
                            ...prev,
                            rows: prev.rows.map((r) => {
                              if (r.row_key !== row.row_key) return r;
                              if (val === '__graduate__') {
                                return { ...r, action: 'archive_graduated', to_class_id: null, to_class_name: 'Finished school' };
                              }
                              if (val === '__withdraw__') {
                                return { ...r, action: 'withdraw_terminal', to_class_id: null, to_class_name: 'Left the school' };
                              }
                              if (val === '__inactive__') {
                                return { ...r, action: 'mark_inactive', to_class_id: null, to_class_name: 'Not here now' };
                              }
                              const cls = prev.availableClasses.find((c) => c.id === val);
                              const isSame = val === r.from_class_id;
                              return {
                                ...r,
                                action: isSame ? 'upgrade_in_place' : 'promote',
                                to_class_id: val,
                                to_class_name: cls?.name || r.to_class_name,
                              };
                            }),
                          };
                        });
                      }}
                      className="min-h-9 sm:w-64 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground disabled:opacity-50"
                    >
                      <option value="__withdraw__">Left the school</option>
                      <option value="__inactive__">Not here now (no higher class)</option>
                      <option value="__graduate__">Finished school</option>
                      {plan.availableClasses.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.id === row.from_class_id ? `Stay in ${cls.name}, next grade` : `Move to ${cls.name}`}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {plan.skippedClasses.length > 0 && (
            <p className="text-xs text-muted-foreground rounded-xl border border-border bg-muted/25 px-3 py-2">
              Left as they are ({plan.skippedClasses.length} class{plan.skippedClasses.length === 1 ? '' : 'es'} with no grade):{' '}
              {plan.skippedClasses.map((s) => s.name).join(', ')}.
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted-foreground">
            {plan.rows.filter((r) => r.enabled).reduce((s, r) => s + r.student_count, 0)} learners will move or change
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlan(null)}
              disabled={busy}
              className="min-h-10 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold text-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || plan.rows.every((r) => !r.enabled)}
              onClick={() => void run()}
              className="min-h-10 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
            >
              {busy ? 'Moving…' : 'Move these classes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
