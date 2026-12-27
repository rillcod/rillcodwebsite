'use client';

import { createPortal } from 'react-dom';
import { ArrowPathIcon } from '@/lib/icons';

export interface BroadcastFormState {
  text: string;
  mediaUrl: string;
  use_template: boolean;
  template_name: string;
  template_variables: string;
}

interface ClassBroadcastModalProps {
  open: boolean;
  broadcasting: boolean;
  loadingReachable: boolean;
  enrollments: any[];
  reachableStudents: any[];
  broadcastAudience: { statuses?: Record<string, number> } | null;
  broadcastForm: BroadcastFormState;
  onChangeForm: (next: BroadcastFormState) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function ClassBroadcastModal({
  open,
  broadcasting,
  loadingReachable,
  enrollments,
  reachableStudents,
  broadcastAudience,
  broadcastForm,
  onChangeForm,
  onClose,
  onSubmit,
}: ClassBroadcastModalProps) {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="mobile-native-dialog fixed inset-0 z-[220] flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-md animate-fade-in"
        onClick={() => {
          if (!broadcasting) onClose();
        }}
      />
      <div className="relative w-full max-w-lg bg-card border border-[#25D366]/25 rounded-2xl shadow-2xl shadow-[#25D366]/5 overflow-hidden scale-in-center">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#25D366]/20 bg-[#25D366]/5">
          <h3 className="text-base font-black text-[#25D366] uppercase tracking-wider flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#25D366] animate-ping" />
            WhatsApp Broadcast System
          </h3>
          {loadingReachable ? (
            <div className="flex items-center gap-2 mt-2">
              <ArrowPathIcon className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
              <p className="text-xs text-muted-foreground font-semibold">Scanning student directory...</p>
            </div>
          ) : (
            <div className="mt-2 space-y-1">
              <p className="text-xs text-muted-foreground font-medium">
                {reachableStudents.length} of {enrollments.length} students have WhatsApp consent and a valid phone number.
              </p>
              {reachableStudents.length === 0 && (
                <div className="flex items-center gap-2 text-[10px] text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-1.5 rounded-lg mt-2 font-bold uppercase tracking-wide">
                  ⚠️ No contact coordinates available for broadcast.
                </div>
              )}
              {reachableStudents.length < enrollments.length && reachableStudents.length > 0 && (
                <div className="flex items-center gap-2 text-[10px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 rounded-lg mt-2 font-bold uppercase tracking-wide">
                  ⚠️ {enrollments.length - reachableStudents.length} students will skip this broadcast (no phones).
                </div>
              )}
            </div>
          )}
        </div>

        {/* Form & List */}
        <div className="p-6 space-y-4 max-h-[60dvh] overflow-y-auto custom-scrollbar">
          <div>
            <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">
              Broadcast Message
            </label>
            <textarea
              aria-label="Broadcast message"
              value={broadcastForm.text}
              onChange={(e) => onChangeForm({ ...broadcastForm, text: e.target.value })}
              rows={5}
              className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:border-[#25D366] transition-colors resize-none placeholder:text-muted-foreground/60 font-medium"
              placeholder="Type class broadcast message here (e.g. Remember to complete Assignment 3 by tomorrow!)..."
            />
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 text-xs font-bold text-foreground">
              <span>
                <span className="block">Use approved Meta template</span>
                <span className="text-[10px] font-normal text-muted-foreground">
                  Recommended when the parent has not messaged within 24 hours.
                </span>
              </span>
              <input
                type="checkbox"
                checked={broadcastForm.use_template}
                onChange={(e) => onChangeForm({ ...broadcastForm, use_template: e.target.checked })}
                className="h-4 w-4 accent-[#25D366]"
              />
            </label>
            {broadcastForm.use_template && (
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  aria-label="Approved template name"
                  value={broadcastForm.template_name}
                  onChange={(e) => onChangeForm({ ...broadcastForm, template_name: e.target.value })}
                  placeholder="Approved template name"
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-[#25D366]"
                />
                <input
                  aria-label="Template variables"
                  value={broadcastForm.template_variables}
                  onChange={(e) => onChangeForm({ ...broadcastForm, template_variables: e.target.value })}
                  placeholder="Variables, comma separated"
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-[#25D366]"
                />
              </div>
            )}
            {broadcastAudience?.statuses && Object.keys(broadcastAudience.statuses).length > 0 && (
              <p className="text-[10px] text-muted-foreground">
                Recent delivery queue:{' '}
                {Object.entries(broadcastAudience.statuses)
                  .map(([status, count]) => `${status} ${count}`)
                  .join(' · ')}
              </p>
            )}
          </div>

          {!loadingReachable && reachableStudents.length > 0 && (
            <div className="border border-border rounded-2xl p-4 bg-card">
              <p className="text-[10px] font-black text-[#25D366] uppercase tracking-widest mb-3 flex items-center justify-between">
                <span>Reachable Students ({reachableStudents.length})</span>
                <span className="text-[8px] bg-[#25D366]/10 text-[#25D366] px-2 py-0.5 rounded-full border border-[#25D366]/20">
                  Active Channel
                </span>
              </p>
              <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                {reachableStudents.map((student: any) => {
                  const hasParentPhone = student.students?.parent_phone;
                  const hasStudentPhone = student.phone || student.students?.phone;
                  return (
                    <div
                      key={student.id}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-border last:border-b-0"
                    >
                      <span className="font-semibold text-foreground">{student.full_name}</span>
                      <span className="text-[9px] font-black uppercase tracking-wider bg-muted border border-border px-2 py-0.5 rounded-full text-muted-foreground flex items-center gap-1">
                        {hasParentPhone ? '📱 Parent Phone' : hasStudentPhone ? '📱 Student Phone' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!loadingReachable && enrollments.length > reachableStudents.length && (
            <div className="border border-amber-500/10 rounded-2xl p-4 bg-amber-500/[0.01]">
              <p className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest mb-3 flex items-center justify-between">
                <span>Unreachable Students ({enrollments.length - reachableStudents.length})</span>
                <span className="text-[8px] bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full border border-amber-500/20">
                  Missing Data
                </span>
              </p>
              <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                {enrollments
                  .filter((enr: any) => !reachableStudents.some((r: any) => r.id === enr.id))
                  .map((student: any) => (
                    <div
                      key={student.id}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-border last:border-b-0 opacity-60"
                    >
                      <span className="font-semibold text-foreground">{student.full_name}</span>
                      <span className="text-[9px] font-black uppercase tracking-wider bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-full text-rose-600 dark:text-rose-400">
                        📵 No phone
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="px-6 py-4 border-t border-border bg-card flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={broadcasting}
            className="flex-1 py-3 bg-card hover:bg-muted text-muted-foreground hover:text-foreground font-black text-xs uppercase tracking-wider rounded-xl border border-border transition-all"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={
              broadcasting
              || !broadcastForm.text.trim()
              || reachableStudents.length === 0
              || (broadcastForm.use_template && !broadcastForm.template_name.trim())
            }
            className="flex-[2] py-3 bg-[#25D366] hover:bg-[#1fbc55] disabled:opacity-40 disabled:cursor-not-allowed text-black font-black text-xs uppercase tracking-wider rounded-xl shadow-xl shadow-[#25D366]/20 flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
          >
            {broadcasting ? (
              <>
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
                Queueing...
              </>
            ) : loadingReachable ? (
              <>
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
                Checking...
              </>
            ) : reachableStudents.length === 0 ? (
              'No Reachable Students'
            ) : (
              `Queue for ${reachableStudents.length} Student${reachableStudents.length !== 1 ? 's' : ''}`
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
