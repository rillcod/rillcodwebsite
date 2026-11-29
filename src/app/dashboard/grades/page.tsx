// @refresh reset
'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { fetchSubmissionsForGrading, fetchStudentGrades } from '@/services/dashboard.service';
import {
    ClipboardDocumentCheckIcon, CheckCircleIcon, ClockIcon, ChartBarIcon,
    ExclamationTriangleIcon, MagnifyingGlassIcon, PencilSquareIcon,
    ArrowPathIcon, CheckIcon, XMarkIcon, CalendarIcon,
    DocumentTextIcon, StarIcon, ArrowDownTrayIcon, AcademicCapIcon,
    TrophyIcon, BoltIcon, FireIcon, ChevronDownIcon, ChevronUpIcon,
    ArrowsUpDownIcon, SparklesIcon,
    TrashIcon, ClipboardDocumentListIcon, CommandLineIcon, RocketLaunchIcon,
    UserGroupIcon, ArrowRightIcon,
} from '@/lib/icons';
import { toast } from 'sonner';
import { withTimeoutOrThrow } from '@/lib/async-timeout';
import BodyPortal, { useOverlayScrollLock } from '@/components/ui/BodyPortal';
import { liveAcademicSession, priorAcademicSession } from '@/lib/reports/academic-period';
import { AcademicSessionScopeStrip, formatClassRowOptionLabel } from '@/components/reports/ReportSessionContextBanner';
import {
  calendarSessionLabel,
  classSessionFromTerms,
  liveSessionLike,
  sessionLabel,
} from '@/lib/reports/session-scope';
import { getWAECGrade } from '@/lib/grading';
import { brandContact } from '@/config/brand';
import { SubmissionAttachmentCard } from '@/components/submissions/SubmissionAttachmentCard';

function pctInfo(grade: number, max: number) {
    const pct = Math.round((grade / max) * 100);
    const waec = getWAECGrade(pct);
    const letter = waec.code;
    const label = waec.label;
    const color = pct >= 65 ? 'emerald' : pct >= 50 ? 'amber' : pct >= 40 ? 'orange' : 'rose';
    return { pct, letter, color, label, waec };
}

// WAEC-aligned quick grades (A1 → F9)
const QUICK_GRADES = [
    { label: 'A1', pct: 85, color: 'emerald' },
    { label: 'B2', pct: 72, color: 'emerald' },
    { label: 'C4', pct: 62, color: 'blue' },
    { label: 'C6', pct: 52, color: 'amber' },
    { label: 'D7', pct: 47, color: 'orange' },
    { label: 'F9', pct: 25, color: 'rose' },
];

function colorClass(color: string, variant: 'text' | 'bg' | 'border' | 'ring') {
    const map: Record<string, Record<string, string>> = {
        emerald: { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500', border: 'border-emerald-500', ring: 'ring-emerald-500' },
        blue: { text: 'text-primary', bg: 'bg-primary', border: 'border-primary', ring: 'ring-primary' },
        amber: { text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500', border: 'border-amber-500', ring: 'ring-amber-500' },
        orange: { text: 'text-primary', bg: 'bg-primary', border: 'border-primary', ring: 'ring-primary' },
        rose: { text: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500', border: 'border-rose-500', ring: 'ring-rose-500' },
    };
    return map[color]?.[variant] ?? '';
}

// ─── Status badge ─────────────────────────────────────────────
function Badge({ status }: { status: string }) {
    const map: Record<string, string> = {
        graded: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
        submitted: 'bg-primary/20    text-primary    border-primary/30',
        late: 'bg-amber-500/20   text-amber-600 dark:text-amber-400   border-amber-500/30',
        missing: 'bg-rose-500/20    text-rose-600 dark:text-rose-400    border-rose-500/30',
    };
    return (
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border capitalize whitespace-nowrap ${map[status] ?? 'bg-muted text-muted-foreground border-border'}`}>
            {status}
        </span>
    );
}

// ─── Grade Ring ───────────────────────────────────────────────
function GradeRing({ pct, letter, color, size = 'md' }: { pct: number; letter: string; color: string; size?: 'sm' | 'md' | 'lg' }) {
    const r = size === 'lg' ? 44 : size === 'md' ? 32 : 22;
    const strokeW = size === 'lg' ? 5 : 4;
    const circ = 2 * Math.PI * r;
    const dash = (pct / 100) * circ;
    const textSize = size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-base' : 'text-xs';
    const boxSize = size === 'lg' ? 'w-28 h-28' : size === 'md' ? 'w-20 h-20' : 'w-14 h-14';

    return (
        <div className={`relative ${boxSize} flex items-center justify-center flex-shrink-0`}>
            <svg className="absolute inset-0 -rotate-90" viewBox={`0 0 ${(r + strokeW) * 2} ${(r + strokeW) * 2}`}>
                <circle cx={r + strokeW} cy={r + strokeW} r={r} fill="none" strokeWidth={strokeW} stroke="rgba(255,255,255,0.06)" />
                <circle cx={r + strokeW} cy={r + strokeW} r={r} fill="none" strokeWidth={strokeW}
                    stroke={color === 'emerald' ? '#10b981' : color === 'amber' ? '#f59e0b' : color === 'blue' ? '#3b82f6' : color === 'orange' ? '#f97316' : '#f43f5e'}
                    strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" />
            </svg>
            <span className={`${textSize} font-black ${colorClass(color, 'text')}`}>{letter}</span>
        </div>
    );
}

// ─── Grade Modal ──────────────────────────────────────────────
function GradeModal({ sub, onClose, onSaved, onSaveAndNext, nextUngradedCount = 0 }: {
    sub: any;
    onClose: () => void;
    onSaved: () => void;
    onSaveAndNext?: () => void;
    nextUngradedCount?: number;
}) {
    useOverlayScrollLock(true);
    const { profile } = useAuth();
    const max = sub.assignments?.max_points ?? 100;
    const [grade, setGrade] = useState<string>(sub.grade?.toString() ?? '');
    const [feedback, setFb] = useState<string>(sub.feedback ?? '');
    const [status, setStatus] = useState(sub.status === 'submitted' || sub.status === 'late' ? 'graded' : sub.status);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [err, setErr] = useState('');
    const [showContent, setShowContent] = useState(true);
    const [isAIThinking, setIsAIThinking] = useState(false);

    useEffect(() => {
        setGrade(sub.grade?.toString() ?? '');
        setFb(sub.feedback ?? '');
        setStatus(sub.status === 'submitted' || sub.status === 'late' ? 'graded' : sub.status);
        setErr('');
        setConfirmDelete(false);
        setShowContent(true);
    }, [sub.id]);

    const generateAIFeedback = async () => {
        if (isAIThinking) return;
        setIsAIThinking(true);
        setErr('');
        try {
            const res = await fetch('/api/ai/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'report-feedback',
                    studentName: sub.portal_users?.full_name,
                    topic: sub.assignments?.title,
                    gradeLevel: sub.assignments?.grade_level || 'the unit',
                    subject: sub.assignments?.courses?.title || 'Coding',
                    attendance: '100%', // Placeholder or from sub
                    assignments: `${grade}/${max} score achieved`,
                    currentContent: sub.submission_text || 'Standard submission'
                })
            });
            const d = await res.json();
            if (res.ok && d.data) {
                const combined = `${d.data.key_strengths}\n\n${d.data.areas_for_growth}`;
                setFb(combined);
                toast.success('AI Feedback Generated');
            } else {
                throw new Error(d.error || 'Failed to generate AI feedback');
            }
        } catch (e: any) {
            setErr(e.message);
            toast.error('AI Feedback Failed');
        } finally {
            setIsAIThinking(false);
        }
    };

    const info = grade !== '' && !isNaN(Number(grade)) ? pctInfo(Number(grade), max) : null;

    const applyQuick = (pct: number) => {
        setGrade(Math.round((pct / 100) * max).toString());
        setErr('');
    };

    const save = async (advanceToNext = false) => {
        const g = Number(grade);
        if (grade !== '' && (isNaN(g) || g < 0 || g > max)) { setErr(`Enter a score between 0 and ${max}`); return; }
        setSaving(true); setErr('');
        try {
            const nextStatus = grade !== '' && (status === 'submitted' || status === 'late') ? 'graded' : status;
            const payload: any = {
                grade: grade === '' ? null : g,
                feedback,
                status: nextStatus,
                expected_version: sub.version,
            };
            if (nextStatus === 'graded') payload.graded_at = new Date().toISOString();

            const res = await fetch(`/api/assignment-submissions/${sub.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error ?? 'Failed to save grade');
            onSaved();
            if (advanceToNext && onSaveAndNext) {
                onSaveAndNext();
            } else {
                onClose();
            }
        } catch (e: any) {
            setErr(e.message ?? 'Failed to save grade');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        setDeleting(true); setErr('');
        try {
            const res = await fetch(`/api/assignment-submissions/${sub.id}`, { method: 'DELETE' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error ?? 'Failed to delete submission');
            onSaved();
            onClose();
        } catch (e: any) {
            setErr(e.message ?? 'Failed to delete submission');
            setConfirmDelete(false);
        } finally {
            setDeleting(false);
        }
    };

    return (
        <BodyPortal>
        <div className="fixed inset-0 z-[250] bg-foreground/35 dark:bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" className="bg-card text-card-foreground border border-border rounded-t-[32px] sm:rounded-xl w-full sm:max-w-lg shadow-2xl max-h-[92dvh] flex flex-col"
                onClick={e => e.stopPropagation()}>

                {/* Drag handle (mobile) */}
                <div className="flex justify-center pt-3 pb-1 sm:hidden">
                    <div className="w-10 h-1.5 bg-muted rounded-full" />
                </div>

                {/* Header */}
                <div className="p-5 border-b border-border flex items-start justify-between flex-shrink-0">
                    <div className="flex-1 min-w-0 pr-4">
                        <span className="text-[10px] font-black uppercase tracking-widest text-primary mb-1 block">Edit Saved Grade in Master Gradebook</span>
                        <h3 className="font-bold text-foreground text-base leading-tight">{sub.assignments?.title ?? 'Grade Submission'}</h3>
                        <div className="flex items-center gap-2 mt-2">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary from-primary to-primary flex items-center justify-center text-xs font-black text-foreground flex-shrink-0">
                                {(sub.portal_users?.full_name ?? '?')[0]}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground truncate">{sub.portal_users?.full_name ?? 'Student'}</p>
                                <div className="flex items-center gap-2 mt-1">
                                    <select aria-label="Submission status" value={status} onChange={e => setStatus(e.target.value)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border appearance-none cursor-pointer ${
                                            status === 'graded' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' :
                                            status === 'submitted' ? 'bg-primary/20 text-primary border-primary/30' :
                                            status === 'late' ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30' :
                                            'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                        }`}>
                                        <option value="submitted">Submitted</option>
                                        <option value="graded">Graded</option>
                                        <option value="late">Late</option>
                                        <option value="missing">Missing</option>
                                    </select>
                                    <p className="text-[10px] text-muted-foreground truncate">{sub.portal_users?.email}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                    <button aria-label="Close grading modal" onClick={onClose} className="p-2 hover:bg-muted rounded-xl transition-colors flex-shrink-0">
                        <XMarkIcon className="w-5 h-5 text-muted-foreground" />
                    </button>
                </div>

                <div className="overflow-y-auto flex-1">
                    <div className="p-5 space-y-5">
                        {/* Quick grade buttons */}
                        <div>
                            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Quick Grade</p>
                            <div className="grid grid-cols-6 gap-1.5">
                                {QUICK_GRADES.map(q => (
                                    <button key={q.label}
                                        onClick={() => applyQuick(q.pct)}
                                        className={`py-2.5 rounded-xl text-xs font-black transition-all border ${info?.letter === q.label
                                                ? `${colorClass(q.color, 'bg')} text-foreground border-transparent`
                                                : 'bg-card shadow-sm border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                                            }`}>
                                        {q.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Score input + ring */}
                        <div className="flex items-center gap-5 bg-card shadow-sm border border-border rounded-xl p-4">
                            {info ? (
                                <GradeRing pct={info.pct} letter={info.letter} color={info.color} size="md" />
                            ) : (
                                <div className="w-20 h-20 rounded-full border-4 border-border flex items-center justify-center flex-shrink-0">
                                    <span className="text-muted-foreground text-xs font-bold">—</span>
                                </div>
                            )}
                            <div className="flex-1">
                                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">
                                    Score (max {max} pts)
                                </label>
                                <div className="flex items-center gap-3">
                                    <input aria-label={`Score out of ${max}`} type="number" min={0} max={max} value={grade}
                                        onChange={e => { setGrade(e.target.value); setErr(''); }}
                                        className="w-24 px-3 py-2.5 bg-muted border border-border rounded-xl text-foreground text-xl font-black text-center focus:outline-none focus:border-primary transition-colors"
                                        placeholder="0"
                                    />
                                    <span className="text-muted-foreground text-sm font-bold">/ {max}</span>
                                </div>
                                {info && (
                                    <div className="mt-2 flex items-center gap-2">
                                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                                            <div className={`h-full rounded-full transition-all duration-500 ${colorClass(info.color, 'bg')}`} style={{ width: `${info.pct}%` }} />
                                        </div>
                                        <span className={`text-xs font-bold ${colorClass(info.color, 'text')}`}>{info.pct}% · {info.label}</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Submission content toggle */}
                        {(sub.submission_text || sub.file_url) && (
                            <div>
                                <button
                                    onClick={() => setShowContent(v => !v)}
                                    className="w-full flex items-center justify-between px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    <span className="font-semibold">View Student Work</span>
                                    {showContent ? <ChevronUpIcon className="w-4 h-4" /> : <ChevronDownIcon className="w-4 h-4" />}
                                </button>
                                {showContent && (
                                    <div className="mt-2 space-y-3">
                                        <div className="bg-card shadow-sm border border-border rounded-xl p-3">
                                            <p className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-2">Student text · read-only evidence</p>
                                            <div className="max-h-48 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                                                {sub.submission_text}
                                            </div>
                                        </div>
                                        {sub.file_url && (
                                            <SubmissionAttachmentCard url={sub.file_url} compact />
                                        )}
                                        {confirmDelete ? (
                                            <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-rose-500/10 border border-rose-500/30">
                                                <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">Delete submission?</span>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        onClick={handleDelete}
                                                        disabled={deleting}
                                                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-foreground text-[10px] font-black uppercase tracking-widest transition-all">
                                                        {deleting ? 'Deleting…' : 'Yes, delete'}
                                                    </button>
                                                    <button
                                                        onClick={() => setConfirmDelete(false)}
                                                        disabled={deleting}
                                                        className="text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors px-2">
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <button onClick={() => setConfirmDelete(true)}
                                                className="w-full py-2 text-[10px] font-black uppercase tracking-widest text-rose-600/40 dark:text-rose-400/40 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-400/10 rounded-xl transition-all flex items-center justify-center gap-2 border border-transparent hover:border-rose-400/20">
                                                <TrashIcon className="w-3 h-3" />
                                                Delete Submission
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {!sub.submission_text && !sub.file_url && sub.status !== 'missing' && (
                            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-sm text-amber-600 dark:text-amber-400 flex items-center gap-2">
                                <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />
                                No text or file — grade based on verbal/in-person work if applicable.
                            </div>
                        )}

                        {/* Feedback */}
                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider">
                                    Feedback <span className="text-muted-foreground font-normal normal-case">(shown to student)</span>
                                </label>
                                <button
                                    onClick={generateAIFeedback}
                                    disabled={isAIThinking}
                                    className="flex items-center gap-1.5 px-3 py-1 bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-xl text-[10px] font-black uppercase tracking-widest text-brand-red-600 transition-all disabled:opacity-50"
                                >
                                    {isAIThinking ? <ArrowPathIcon className="w-3 h-3 animate-spin" /> : <SparklesIcon className="w-3 h-3" />}
                                    {isAIThinking ? 'Analyzing...' : 'AI Assistant'}
                                </button>
                            </div>
                            <textarea aria-label="Teacher feedback for student" value={feedback} rows={3}
                                onChange={e => setFb(e.target.value)}
                                placeholder="Write specific, constructive feedback for the student…"
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors resize-none min-h-[100px]"
                            />
                        </div>

                        {err && <p className="text-sm text-rose-600 dark:text-rose-400 flex items-center gap-1.5"><ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />{err}</p>}
                    </div>
                </div>

                {/* Footer */}
                <div className="p-5 border-t border-border flex flex-wrap gap-2.5 flex-shrink-0 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    <button onClick={onClose}
                        className="px-4 py-3 text-sm font-semibold text-muted-foreground bg-card shadow-sm hover:bg-muted border border-border rounded-xl transition-colors">
                        Cancel
                    </button>
                    <button onClick={() => save(false)} disabled={saving}
                        className="flex-1 flex items-center justify-center gap-2 py-3 px-4 text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl transition-all disabled:opacity-60">
                        {saving ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckIcon className="w-4 h-4" />}
                        {saving ? 'Saving…' : 'Submit Grade'}
                    </button>
                    {nextUngradedCount > 0 && onSaveAndNext && (
                        <button onClick={() => save(true)} disabled={saving}
                            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 text-sm font-black bg-primary hover:bg-primary/90 text-white rounded-xl transition-all disabled:opacity-60">
                            {saving ? 'Saving…' : `Save & Next (${nextUngradedCount})`}
                            <ArrowRightIcon className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>
        </div>
        </BodyPortal>
    );
}

// ─── Distribution Bar ─────────────────────────────────────────
function DistBar({ items }: { items: any[] }) {
    const graded = items.filter(s => s.grade != null && s.assignments?.max_points);
    if (!graded.length) return null;
    const counts = { 'A+': 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
    graded.forEach(s => {
        const { letter } = pctInfo(s.grade, s.assignments.max_points);
        counts[letter as keyof typeof counts]++;
    });
    const total = graded.length;
    const bars: Array<{ label: string; count: number; color: string }> = [
        { label: 'A+', count: counts['A+'], color: 'bg-emerald-500' },
        { label: 'A', count: counts.A, color: 'bg-emerald-400' },
        { label: 'B', count: counts.B, color: 'bg-primary' },
        { label: 'C', count: counts.C, color: 'bg-amber-500' },
        { label: 'D', count: counts.D, color: 'bg-primary' },
        { label: 'F', count: counts.F, color: 'bg-rose-500' },
    ].filter(b => b.count > 0);

    return (
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4">Grade Distribution · {total} graded</p>
            <div className="flex h-8 rounded-xl overflow-hidden gap-0.5">
                {bars.map(b => (
                    <div key={b.label} title={`${b.label}: ${b.count}`}
                        className={`${b.color} flex items-center justify-center transition-all duration-500`}
                        style={{ width: `${(b.count / total) * 100}%` }}>
                        {b.count / total > 0.1 && <span className="text-foreground text-[10px] font-black">{b.label}</span>}
                    </div>
                ))}
            </div>
            <div className="flex flex-wrap gap-3 mt-3">
                {bars.map(b => (
                    <span key={b.label} className="text-xs text-muted-foreground">
                        <span className="font-bold text-muted-foreground">{b.label}</span> {b.count} ({Math.round((b.count / total) * 100)}%)
                    </span>
                ))}
            </div>
        </div>
    );
}

// ─── Student Achievement Badges ───────────────────────────────
function AchievementBadges({ items }: { items: any[] }) {
    const graded = items.filter(s => s.grade != null && s.assignments?.max_points);
    if (!graded.length) return null;

    const badges: Array<{ icon: typeof TrophyIcon; label: string; desc: string; color: string; earned: boolean }> = [
        {
            icon: TrophyIcon, label: 'Top Scorer',
            desc: 'Scored 90%+ on an assignment',
            color: 'amber',
            earned: graded.some(s => pctInfo(s.grade, s.assignments.max_points).pct >= 90),
        },
        {
            icon: FireIcon, label: 'On a Roll',
            desc: '3+ assignments graded',
            color: 'orange',
            earned: graded.length >= 3,
        },
        {
            icon: StarIcon, label: 'Excellent Work',
            desc: 'Average grade above 80%',
            color: 'emerald',
            earned: graded.reduce((a, s) => a + pctInfo(s.grade, s.assignments.max_points).pct, 0) / graded.length >= 80,
        },
        {
            icon: BoltIcon, label: 'All Submitted',
            desc: 'No missing assignments',
            color: 'blue',
            earned: items.every(s => s.status !== 'missing'),
        },
    ];

    return (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {badges.map(b => (
                <div key={b.label} className={`rounded-xl p-4 border transition-all ${b.earned ? (
                        b.color === 'amber' ? 'bg-amber-500/10 border-amber-500/20' :
                            b.color === 'orange' ? 'bg-primary/10 border-primary/20' :
                                b.color === 'emerald' ? 'bg-emerald-500/10 border-emerald-500/20' :
                                    'bg-primary/10 border-primary/20'
                    ) : 'bg-card shadow-sm border-border opacity-40 grayscale'
                    }`}>
                    <b.icon className={`w-5 h-5 mb-2 ${b.earned ? colorClass(b.color, 'text') : 'text-muted-foreground'}`} />
                    <p className={`text-xs font-black ${b.earned ? 'text-foreground' : 'text-muted-foreground'}`}>{b.label}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">{b.desc}</p>
                </div>
            ))}
        </div>
    );
}

// ─── Course Breakdown (student) ────────────────────────────────
function CourseBreakdown({ items }: { items: any[] }) {
    const courses: Record<string, { name: string; grades: number[]; total: number[] }> = {};
    items.forEach(s => {
        const key = s.assignments?.courses?.title ?? 'Unknown Course';
        if (!courses[key]) courses[key] = { name: key, grades: [], total: [] };
        if (s.grade != null && s.assignments?.max_points) {
            courses[key].grades.push(s.grade);
            courses[key].total.push(s.assignments.max_points);
        }
    });

    const list = Object.values(courses).filter(c => c.grades.length > 0).map(c => {
        const avg = Math.round(c.grades.reduce((a, g, i) => a + (g / c.total[i]) * 100, 0) / c.grades.length);
        return { ...c, avg, info: pctInfo(avg, 100) };
    }).sort((a, b) => b.avg - a.avg);

    if (!list.length) return null;
    return (
        <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Course Breakdown</p>
            {list.map(c => (
                <div key={c.name}>
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm text-muted-foreground font-medium truncate pr-4">{c.name}</span>
                        <span className={`text-sm font-black flex-shrink-0 ${colorClass(c.info.color, 'text')}`}>
                            {c.info.letter} · {c.avg}%
                        </span>
                    </div>
                    <div className="h-2 bg-card shadow-sm rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-700 ${colorClass(c.info.color, 'bg')}`} style={{ width: `${c.avg}%` }} />
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">{c.grades.length} graded assignment{c.grades.length !== 1 ? 's' : ''}</p>
                </div>
            ))}
        </div>
    );
}

// ─── Export CSV helper ────────────────────────────────────────
function exportCSV(items: any[], isStaff: boolean) {
    const headers = isStaff
        ? ['Student', 'Email', 'Assignment', 'Course', 'Status', 'Score', 'Max Points', 'Grade %', 'Letter', 'Submitted', 'Graded']
        : ['Assignment', 'Course', 'Status', 'Score', 'Max Points', 'Grade %', 'Letter', 'Submitted', 'Graded'];

    const rows = items.map(s => {
        const max = s.assignments?.max_points ?? 100;
        const info = s.grade != null ? pctInfo(s.grade, max) : null;
        const base = [
            s.assignments?.title ?? '',
            s.assignments?.courses?.title ?? '',
            s.status,
            s.grade ?? '',
            max,
            info?.pct ?? '',
            info?.letter ?? '',
            s.submitted_at ? new Date(s.submitted_at).toLocaleDateString() : '',
            s.graded_at ? new Date(s.graded_at).toLocaleDateString() : '',
        ];
        return isStaff
            ? [s.portal_users?.full_name ?? '', s.portal_users?.email ?? '', ...base]
            : base;
    });

    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'grades.csv'; a.click();
    URL.revokeObjectURL(url);
}

function exportPDF(items: any[], isStaff: boolean, profile: any) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    
    const rowsHtml = items.map(s => {
        const max = s.assignments?.max_points ?? 100;
        const info = s.grade != null ? pctInfo(s.grade, max) : null;
        const statusColor = s.status === 'graded' ? '#10b981' : s.status === 'submitted' ? '#3b82f6' : '#f43f5e';
        
        return `
            <tr>
                ${isStaff ? `<td><div style="font-weight: 800; color: #111;">${s.portal_users?.full_name || '—'}</div><div style="font-size: 10px; color: #666;">${s.portal_users?.email || ''}</div></td>` : ''}
                <td><div style="font-weight: 700;">${s.assignments?.title || '—'}</div><div style="font-size: 10px; color: #666;">${s.assignments?.courses?.title || ''}</div></td>
                <td><span style="display: inline-block; padding: 2px 8px; border-radius: 99px; font-size: 10px; font-weight: 800; text-transform: uppercase; background: ${statusColor}15; color: ${statusColor}; border: 1px solid ${statusColor}30;">${s.status}</span></td>
                <td style="text-align: center;"><div style="font-size: 14px; font-weight: 900;">${s.grade ?? '—'} <span style="font-size: 10px; color: #999; font-weight: 400;">/ ${max}</span></div></td>
                <td style="text-align: center;"><div style="font-weight: 900; color: ${info?.color === 'emerald' ? '#10b981' : info?.color === 'amber' ? '#f59e0b' : '#f43f5e'}">${info?.pct ? info.pct + '%' : '—'}</div></td>
                <td style="text-align: center;"><div style="font-weight: 900; font-size: 16px;">${info?.letter || '—'}</div></td>
            </tr>
        `;
    }).join('');

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>Grade Report - ${profile?.full_name || 'Rillcod'}</title>
            <style>
                @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&display=swap');
                body { font-family: 'Inter', sans-serif; padding: 40px; color: #111; max-width: 1000px; margin: 0 auto; background: #fff; }
                .header-container { display: flex; justify-content: space-between; align-items: center; border-bottom: 4px solid #1a1a2e; padding-bottom: 20px; margin-bottom: 30px; }
                .logo-section { display: flex; align-items: center; gap: 15px; }
                .logo { width: 60px; height: 60px; object-contain: contain; }
                .brand-title { font-size: 24px; font-weight: 900; color: #000; text-transform: uppercase; letter-spacing: -0.02em; }
                .brand-subtitle { font-size: 11px; color: #6366f1; font-weight: 800; text-transform: uppercase; letter-spacing: 0.2em; }
                .doc-title { text-align: right; }
                .doc-title h1 { margin: 0; font-size: 28px; font-weight: 900; text-transform: uppercase; color: #111; letter-spacing: -0.03em; }
                .doc-title p { margin: 5px 0 0; font-size: 12px; font-weight: 700; color: #666; text-transform: uppercase; letter-spacing: 0.1em; }
                
                .meta-summary { display: grid; grid-template-cols: repeat(4, 1fr); gap: 20px; margin-bottom: 40px; background: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #e2e8f0; }
                .meta-item { border-left: 2px solid #e2e8f0; padding-left: 15px; }
                .meta-label { font-size: 9px; font-weight: 900; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 4px; }
                .meta-value { font-size: 14px; font-weight: 800; color: #1e293b; }
                
                table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 13px; }
                th { background: #f1f5f9; padding: 12px 15px; text-align: left; font-weight: 900; color: #475569; text-transform: uppercase; font-size: 10px; letter-spacing: 0.1em; border-bottom: 2px solid #e2e8f0; }
                td { padding: 15px; border-bottom: 1px solid #f1f5f9; color: #334155; vertical-align: middle; }
                
                .footer { margin-top: 60px; border-top: 1px solid #eee; padding-top: 20px; text-align: center; }
                .footer-text { font-size: 10px; color: #94a3b8; display: flex; justify-content: center; align-items: center; gap: 20px; }
                
                .print-btn { position: fixed; bottom: 30px; right: 30px; padding: 12px 24px; background: #1a1a2e; color: white; border: none; border-radius: 12px; cursor: pointer; font-weight: 900; text-transform: uppercase; font-size: 12px; letter-spacing: 0.1em; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1); transition: all 0.2s; }
                .print-btn:hover { transform: translateY(-2px); box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1); background: #000; }
                
                @media print {
                    body { padding: 0; }
                    .print-btn { display: none; }
                }
            </style>
        </head>
        <body>
            <div class="header-container">
                <div class="logo-section">
                    <img src="/logo.png" alt="Rillcod Logo" class="logo" />
                    <div>
                        <div class="brand-title">Rillcod Technologies</div>
                        <div class="brand-subtitle">Technical Excellence</div>
                    </div>
                </div>
                <div class="doc-title">
                    <h1>Academic Report</h1>
                    <p>Official Performance Record</p>
                </div>
            </div>

            <div class="meta-summary">
                <div class="meta-item">
                    <div class="meta-label">Issued To</div>
                    <div class="meta-value">${profile?.full_name || 'Standard Report'}</div>
                </div>
                <div class="meta-item">
                    <div class="meta-label">System Role</div>
                    <div class="meta-value" style="text-transform: capitalize;">${isStaff ? 'Administrator View' : 'Student Record'}</div>
                </div>
                <div class="meta-item">
                    <div class="meta-label">Record Date</div>
                    <div class="meta-value">${today}</div>
                </div>
                <div class="meta-item">
                    <div class="meta-label">Verification</div>
                    <div class="meta-value">rillcod.com/verify</div>
                </div>
            </div>

            <table>
                <thead>
                    <tr>
                        ${isStaff ? '<th>Student Participant</th>' : ''}
                        <th>Assignment / Programme</th>
                        <th style="width: 100px;">Status</th>
                        <th style="text-align: center; width: 100px;">Score</th>
                        <th style="text-align: center; width: 80px;">%</th>
                        <th style="text-align: center; width: 80px;">Grade</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                    ${items.length === 0 ? '<tr><td colspan="6" style="text-align: center; padding: 60px; color: #94a3b8; font-weight: 700;">No academic records found for this period.</td></tr>' : ''}
                </tbody>
            </table>

            <div class="footer">
                <div class="footer-text">
                    <span>© Rillcod Technologies Limited</span>
                    <span>•</span>
                    <span>26 Ogiesoba Avenue, GRA, Benin City</span>
                    <span>•</span>
                    <span>${brandContact.phoneShort}</span>
                </div>
            </div>

            <button class="print-btn" onclick="window.print()">Print PDF Report</button>
        </body>
        </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
}

// ─── Main Page ────────────────────────────────────────────────
export default function GradesPage() {
    const { profile, loading: authLoading } = useAuth();
    const searchParams = useSearchParams();
    const linkedClassId = searchParams.get('class_id') ?? '';
    const linkedCourseId = searchParams.get('course_id') ?? '';

    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('all');
    const [filterProgram, setFilterProgram] = useState('');
    const [filterCourse, setFilterCourse] = useState(linkedCourseId);
    const [programs, setPrograms] = useState<any[]>([]);
    const [allCourses, setAllCourses] = useState<any[]>([]);
    const [teacherClasses, setTeacherClasses] = useState<any[]>([]);
    const [sortBy, setSortBy] = useState<'date' | 'name' | 'grade'>('date');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
    const [grading, setGrading] = useState<any | null>(null);
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const [refreshKey, setRefreshKey] = useState(0);
    const [academicTerms, setAcademicTerms] = useState<Array<{
      id: string; academic_year: string; term_label: string; is_current?: boolean;
    }>>([]);
    const [sessionTermId, setSessionTermId] = useState<string>('');
    const [liveTermId, setLiveTermId] = useState<string>('');
    const [filterClass, setFilterClass] = useState<string>(linkedClassId);

    useEffect(() => {
      if (linkedClassId) setFilterClass(linkedClassId);
    }, [linkedClassId]);
    useEffect(() => {
      if (linkedCourseId) setFilterCourse(linkedCourseId);
    }, [linkedCourseId]);

    const role = profile?.role ?? '';
    const isStaff = role === 'admin' || role === 'teacher' || role === 'school';
    const isAdmin = role === 'admin';
    const canGrade = role === 'admin' || role === 'teacher';
    const activeSessionLabel = useMemo(() => {
      if (sessionTermId === 'ALL') return 'All terms (including past & untagged)';
      const t = academicTerms.find((row) => row.id === sessionTermId);
      return t
        ? sessionLabel({ term: t.term_label, period: t.academic_year })
        : calendarSessionLabel();
    }, [academicTerms, sessionTermId]);

    const prevTermId = useMemo(() => {
      const prev = priorAcademicSession(liveAcademicSession());
      return academicTerms.find((t) => t.academic_year === prev.periodLabel && t.term_label === prev.termLabel)?.id ?? '';
    }, [academicTerms]);

    const filteredClassSession = useMemo(
      () => classSessionFromTerms(teacherClasses.find((c: any) => c.id === filterClass)?.academic_terms),
      [filterClass, teacherClasses],
    );

    const workingGradeSession = useMemo(() => {
      if (sessionTermId === 'ALL') return liveSessionLike();
      const t = academicTerms.find((row) => row.id === sessionTermId);
      if (!t) return liveSessionLike();
      return { term: t.term_label, period: t.academic_year };
    }, [academicTerms, sessionTermId]);

    // ── Fetch ──────────────────────────────────────────────────
    useEffect(() => {
        if (authLoading || !profile) return;
        let cancelled = false;
        async function load() {
            setLoading(true); setError(null);
            try {
                const db = createClient();
                const [termsResult, live] = await Promise.all([
                    db.from('academic_terms')
                      .select('id, academic_year, term_label, is_current')
                      .order('academic_year', { ascending: false })
                      .order('term_number', { ascending: false }),
                    Promise.resolve(liveAcademicSession()),
                ]);
                if (termsResult.error) throw new Error(`Academic terms could not be loaded: ${termsResult.error.message}`);
                const termsRows = termsResult.data;
                const terms = (termsRows ?? []) as Array<{ id: string; academic_year: string; term_label: string; is_current?: boolean }>;
                const liveRow = terms.find((t) => t.academic_year === live.periodLabel && t.term_label === live.termLabel)
                  ?? terms.find((t) => t.is_current)
                  ?? terms[0];
                const isAllTerms = sessionTermId === 'ALL';
                const selectedId = isAllTerms ? '' : (sessionTermId || liveRow?.id || '');
                if (!cancelled) {
                    setAcademicTerms(terms);
                    if (liveRow?.id) setLiveTermId(liveRow.id);
                    if (!sessionTermId && liveRow?.id) setSessionTermId(liveRow.id);
                }

                const includeUntagged = isAllTerms || !selectedId;
                const [subData, progData, courseData, classesRes] = await withTimeoutOrThrow(Promise.all([
                    isStaff
                        ? fetchSubmissionsForGrading({
                            teacherId: role === 'teacher' ? profile?.id : undefined,
                            schoolId: role === 'school' ? profile?.school_id ?? undefined : undefined,
                            schoolName: role === 'school' ? profile?.school_name ?? undefined : undefined,
                            termId: selectedId || null,
                            includeUntagged,
                        })
                        : fetchStudentGrades(profile?.id || '', {
                            termId: selectedId || null,
                            includeUntagged,
                        }),
                    db.from('programs').select('id, name').eq('is_active', true).order('name'),
                    db.from('courses').select('id, title, program_id').eq('is_active', true).order('title'),
                    fetch(profile?.role === 'teacher' ? '/api/classes?mine=true' : '/api/classes', { cache: 'no-store' })
                        .then(async (response) => {
                            const body = await response.json().catch(() => ({}));
                            if (!response.ok) throw new Error(body.error || 'Classes could not be loaded.');
                            return body;
                        }),
                ]), 'Gradebook data is taking longer than expected. Please try again.');
                if (progData.error) throw new Error(`Programmes could not be loaded: ${progData.error.message}`);
                if (courseData.error) throw new Error(`Courses could not be loaded: ${courseData.error.message}`);
                if (!cancelled) {
                    setItems(subData);
                    setPrograms(progData.data ?? []);
                    setAllCourses(courseData.data ?? []);
                    setTeacherClasses(classesRes.data ?? []);
                }
            } catch (e: any) {
                if (!cancelled) {
                    setItems([]);
                    setError(e.message ?? 'Failed to load');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        load();
        return () => { cancelled = true; };
    }, [profile?.id, isStaff, authLoading, refreshKey, sessionTermId]); // eslint-disable-line

    // ── Optimistic update ──────────────────────────────────────
    const handleGraded = () => {
        setRefreshKey(prev => prev + 1);
    };

    // ── Toggle expand ──────────────────────────────────────────
    const toggleExpand = (id: string) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    // Courses for the selected program filter
    const filteredCourseOptions = filterProgram
        ? allCourses.filter(c => c.program_id === filterProgram)
        : allCourses;

    // ── Sort + Filter ──────────────────────────────────────────
    const filtered = useMemo(() => {
        let list = items.filter((s: any) => {
            const title = s.assignments?.title ?? '';
            const student = s.portal_users?.full_name ?? '';
            const matches = (title + student).toLowerCase().includes(search.toLowerCase());
            if (!matches) return false;
            if (filter !== 'all' && s.status !== filter) return false;
            // Programme filter: match via course's program_id
            if (filterProgram) {
                const courseId = s.assignments?.course_id;
                const course = allCourses.find(c => c.id === courseId);
                if (course?.program_id !== filterProgram) return false;
            }
            // Course filter
            if (filterCourse && s.assignments?.course_id !== filterCourse) return false;
            // Class filter
            if (filterClass && s.assignments?.class_id !== filterClass) return false;
            return true;
        });

        list = [...list].sort((a, b) => {
            let va = 0; let vb = 0;
            if (sortBy === 'date') {
                va = new Date(a.submitted_at ?? a.graded_at ?? 0).getTime();
                vb = new Date(b.submitted_at ?? b.graded_at ?? 0).getTime();
            } else if (sortBy === 'grade') {
                const maxA = a.assignments?.max_points ?? 100;
                const maxB = b.assignments?.max_points ?? 100;
                va = a.grade != null ? (a.grade / maxA) * 100 : -1;
                vb = b.grade != null ? (b.grade / maxB) * 100 : -1;
            } else if (sortBy === 'name') {
                const na = isStaff ? (a.portal_users?.full_name ?? '') : (a.assignments?.title ?? '');
                const nb = isStaff ? (b.portal_users?.full_name ?? '') : (b.assignments?.title ?? '');
                return sortDir === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na);
            }
            return sortDir === 'asc' ? va - vb : vb - va;
        });

        return list;
    }, [items, search, filter, filterProgram, filterCourse, filterClass, sortBy, sortDir, isStaff, allCourses]);

    const classById = useMemo(() => {
        const m = new Map<string, any>();
        for (const c of teacherClasses) {
            if (c?.id) m.set(c.id, c);
        }
        return m;
    }, [teacherClasses]);

    // ── Stats ──────────────────────────────────────────────────
    const totalItems = items.length;
    const graded = items.filter(s => s.status === 'graded').length;
    const pending = items.filter(s => s.status === 'submitted').length;
    const lateCount = items.filter(s => s.status === 'late').length;
    const missing = items.filter(s => s.status === 'missing').length;
    const avgPct = (() => {
        const gs = items.filter(s => s.grade != null && s.assignments?.max_points);
        if (!gs.length) return null;
        return Math.round(gs.reduce((a, s) => a + (s.grade / s.assignments.max_points) * 100, 0) / gs.length);
    })();

    const toggleSort = (col: typeof sortBy) => {
        if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        else { setSortBy(col); setSortDir('desc'); }
    };

    const ungradedInFiltered = useMemo(
        () => filtered.filter((s: any) => s.status === 'submitted' || s.status === 'late'),
        [filtered],
    );
    const nextUngradedSubmission = useMemo(() => {
        if (!grading) return null;
        const others = ungradedInFiltered.filter((s: any) => s.id !== grading.id);
        return others[0] ?? null;
    }, [grading, ungradedInFiltered]);

    // ── Loading skeleton ───────────────────────────────────────
    if (authLoading || loading) return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
                <div className="animate-pulse space-y-2">
                    <div className="h-4 bg-muted rounded w-32" />
                    <div className="h-8 bg-muted rounded w-64" />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-28 animate-pulse" />)}
                </div>
                <div className="space-y-3">
                    {[1, 2, 3, 4, 5].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-20 animate-pulse" />)}
                </div>
            </div>
        </div>
    );

    if (!profile) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <div className="text-center">
                <ClipboardDocumentCheckIcon className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                <p className="text-muted-foreground mb-4">Sign in to view grades</p>
                <Link href="/login" className="px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold shadow-lg shadow-primary/20">Sign In</Link>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            {grading && (
                <GradeModal
                    sub={grading}
                    onClose={() => setGrading(null)}
                    onSaved={handleGraded}
                    nextUngradedCount={ungradedInFiltered.filter((s: any) => s.id !== grading.id).length}
                    onSaveAndNext={nextUngradedSubmission ? () => setGrading(nextUngradedSubmission) : undefined}
                />
            )}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

                {/* ── Assessment Tab Bar ── */}
                {isStaff && (
                    <div className="flex items-center gap-1 bg-card border border-border rounded-xl p-1 w-fit flex-wrap">
                        <Link href={filterClass ? `/dashboard/assignments?class_id=${filterClass}` : '/dashboard/assignments'}
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <ClipboardDocumentListIcon className="w-4 h-4 text-primary" /> Assignments
                        </Link>
                        <Link href="/dashboard/projects"
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <RocketLaunchIcon className="w-4 h-4 text-indigo-500" /> Projects
                        </Link>
                        <Link href="/dashboard/cbt"
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <CommandLineIcon className="w-4 h-4 text-amber-500" /> CBT Exams
                        </Link>
                        <Link href="/dashboard/exams"
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <DocumentTextIcon className="w-4 h-4 text-sky-500" /> Written Exams
                        </Link>
                        {isAdmin && (
                        <Link href="/dashboard/grading"
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <ClipboardDocumentCheckIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" /> Grading Queue
                        </Link>
                        )}
                        <span className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs sm:text-sm font-black shadow-sm">
                            <ChartBarIcon className="w-4 h-4" /> Mark Work &amp; Gradebook
                        </span>
                        <Link href="/dashboard/grades/waec"
                            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all">
                            <DocumentTextIcon className="w-4 h-4" /> Grading Guide
                        </Link>
                    </div>
                )}

                {/* ── Header ────────────────────────────────────── */}
                <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                    <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                            <ClipboardDocumentCheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                                {isStaff ? 'Master Gradebook & Result Center' : 'My Results'}
                            </span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-extrabold">
                            {isStaff ? 'Master Gradebook' : 'My Academic Results'}
                        </h1>
                        <p className="text-muted-foreground text-sm mt-1">
                            {isStaff ? 'Official record of all graded student work, term totals, WAEC letter grades, and report card exports.' : 'Your official scores, feedback and term progress.'}
                            {!isStaff && (
                              <>
                                {' '}
                                <Link href="/dashboard/grades/waec" className="font-bold text-primary hover:underline">
                                  How these grades are calculated
                                </Link>
                              </>
                            )}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                        {items.length > 0 && (
                            <>
                                <button onClick={() => exportPDF(items, isStaff, profile)}
                                    className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 rounded-xl text-sm font-bold text-primary-foreground transition-all shadow-lg shadow-primary/20">
                                    <DocumentTextIcon className="w-4 h-4" />
                                    <span className="hidden sm:inline">Print / Save PDF</span>
                                </button>
                                {isStaff && (
                                    <Link
                                        href={{
                                            pathname: '/dashboard/academic/results',
                                            query: {
                                                ...(filterClass ? { class_id: filterClass } : {}),
                                                ...(filterCourse ? { course_id: filterCourse } : {}),
                                            },
                                        }}
                                        className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-sm font-bold text-white transition-all shadow-lg shadow-indigo-900/20 group"
                                    >
                                        <SparklesIcon className="w-4 h-4 group-hover:scale-110 transition-transform" />
                                        <span className="hidden sm:inline">Prepare results</span>
                                        <span className="sm:hidden">Results</span>
                                    </Link>
                                )}
                                <button onClick={() => exportPDF(filtered, isStaff, profile)}
                                    className="flex items-center gap-2 px-4 py-2.5 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-sm font-bold text-muted-foreground hover:text-foreground transition-all">
                                    <ArrowDownTrayIcon className="w-4 h-4" />
                                    <span className="hidden sm:inline">Filtered PDF</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* ── Error ─────────────────────────────────────── */}
                {error && (
                    <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
                        <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                        <p className="text-rose-600 dark:text-rose-400 text-sm">{error}</p>
                    </div>
                )}

                {/* ── KPI Cards ──────────────────────────────────── */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {[
                        {
                            label: 'Total',
                            value: totalItems,
                            sub: 'assignments',
                            icon: DocumentTextIcon,
                            color: 'orange',
                        },
                        {
                            label: isStaff ? 'Needs Grading' : 'Submitted',
                            value: pending,
                            sub: pending > 0 ? (isStaff ? 'awaiting review' : 'awaiting grade') : 'all clear',
                            icon: ClockIcon,
                            color: pending > 0 ? 'amber' : 'emerald',
                        },
                        {
                            label: 'Graded',
                            value: graded,
                            sub: totalItems > 0 ? `${Math.round((graded / totalItems) * 100)}% complete` : 'none yet',
                            icon: CheckCircleIcon,
                            color: 'emerald',
                        },
                        {
                            label: 'Average',
                            value: avgPct != null ? `${avgPct}%` : '—',
                            sub: avgPct != null ? (avgPct >= 70 ? 'Good standing' : avgPct >= 50 ? 'Needs effort' : 'At risk') : 'no grades yet',
                            icon: ChartBarIcon,
                            color: avgPct == null ? 'orange' : avgPct >= 70 ? 'emerald' : avgPct >= 50 ? 'amber' : 'rose',
                        },
                    ].map(s => (
                        <div key={s.label} className="bg-card shadow-sm border border-border rounded-xl p-4 sm:p-5">
                            <div className="flex items-start justify-between mb-3">
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${s.color === 'orange' ? 'bg-primary/10' :
                                        s.color === 'amber' ? 'bg-amber-500/10' :
                                            s.color === 'emerald' ? 'bg-emerald-500/10' :
                                                'bg-rose-500/10'
                                    }`}>
                                    <s.icon className={`w-4 h-4 ${colorClass(s.color, 'text')}`} />
                                </div>
                                {s.label === 'Graded' && totalItems > 0 && (
                                    <div className="text-xs text-muted-foreground">{Math.round((graded / totalItems) * 100)}%</div>
                                )}
                            </div>
                            <p className={`text-2xl font-extrabold ${colorClass(s.color, 'text')}`}>{s.value}</p>
                            <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
                            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{s.sub}</p>
                        </div>
                    ))}
                </div>

                {/* ── Pending alert (staff) — DRY link to dedicated Grading Queue ── */}
                {isStaff && pending > 0 && (
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl p-5 shadow-lg shadow-amber-500/5">
                        <div className="flex items-center gap-3.5">
                            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black shrink-0">
                                <ClockIcon className="w-5 h-5" />
                            </div>
                            <div>
                                <p className="font-black text-amber-600 dark:text-amber-400 text-sm sm:text-base">
                                    {pending} submission{pending !== 1 ? 's' : ''} waiting in your marking tray
                                </p>
                                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                                    {isAdmin
                                      ? <>Mark them in your dedicated <strong className="text-foreground font-bold">Grading Queue</strong>. Once evaluated, scores automatically update this Master Gradebook.</>
                                      : <>Mark them in this gradebook. Scores stay on the same record you publish from.</>}
                                </p>
                            </div>
                        </div>
                        {isAdmin ? (
                        <Link
                            href="/dashboard/grading"
                            className="shrink-0 px-5 py-3 bg-amber-500 hover:bg-amber-400 text-slate-900 dark:text-slate-200 font-black text-xs uppercase tracking-widest rounded-xl transition-all shadow-md shadow-amber-500/20"
                        >
                            Open Grading Queue →
                        </Link>
                        ) : (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => setFilter(filter === 'submitted' ? 'all' : 'submitted')}
                                className="px-4 py-2.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-black text-xs uppercase tracking-wider rounded-xl transition-all"
                            >
                                {filter === 'submitted' ? 'Show All Submissions' : `Filter Needs Grading (${pending})`}
                            </button>
                            {ungradedInFiltered.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setGrading(ungradedInFiltered[0])}
                                    className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-sm"
                                >
                                    Start Marking Now →
                                </button>
                            )}
                        </div>
                        )}
                    </div>
                )}

                {/* ── Top / Bottom performers (staff) ──────────────── */}
                {isStaff && (() => {
                    const graded = items.filter((s: any) => s.grade != null && s.assignments?.max_points);
                    if (graded.length < 2) return null;
                    const withPct = graded.map((s: any) => ({ ...s, _pct: Math.round((s.grade / s.assignments.max_points) * 100) }));
                    const top = withPct.reduce((a: any, b: any) => b._pct > a._pct ? b : a);
                    const bot = withPct.reduce((a: any, b: any) => b._pct < a._pct ? b : a);
                    const passRate = Math.round((withPct.filter((s: any) => s._pct >= 70).length / withPct.length) * 100);
                    return (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="bg-emerald-500/5 border border-emerald-500/20 p-4 flex items-center gap-3">
                                <TrophyIcon className="w-7 h-7 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 mb-0.5">Top Performer</p>
                                    <p className="text-sm font-black text-foreground truncate">{top.portal_users?.full_name ?? '—'}</p>
                                    <p className="text-xs text-emerald-600 dark:text-emerald-400 font-bold">{top._pct}% · {pctInfo(top.grade, top.assignments.max_points).letter}</p>
                                </div>
                            </div>
                            <div className="bg-rose-500/5 border border-rose-500/20 p-4 flex items-center gap-3">
                                <FireIcon className="w-7 h-7 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-[9px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 mb-0.5">Needs Attention</p>
                                    <p className="text-sm font-black text-foreground truncate">{bot.portal_users?.full_name ?? '—'}</p>
                                    <p className="text-xs text-rose-600 dark:text-rose-400 font-bold">{bot._pct}% · {pctInfo(bot.grade, bot.assignments.max_points).letter}</p>
                                </div>
                            </div>
                            <div className="bg-primary/5 border border-primary/20 p-4 flex items-center gap-3">
                                <BoltIcon className="w-7 h-7 text-primary flex-shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-[9px] font-black uppercase tracking-widest text-primary mb-0.5">Pass Rate</p>
                                    <p className={`text-2xl font-black ${passRate >= 70 ? 'text-emerald-600 dark:text-emerald-400' : passRate >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{passRate}%</p>
                                    <p className="text-xs text-muted-foreground">{withPct.filter((s: any) => s._pct >= 70).length}/{withPct.length} passed</p>
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* ── Distribution (staff) ───────────────────────── */}
                {isStaff && items.some(s => s.grade != null) && <DistBar items={items} />}

                {/* ── Student summary cards ──────────────────────── */}
                {!isStaff && items.length > 0 && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        {/* GPA Card */}
                        <div className="lg:col-span-1 bg-gradient-to-br from-[#1a1a2e] to-[#252545] border border-border rounded-xl p-6 flex flex-col items-center justify-center text-center">
                            {avgPct != null ? (
                                <>
                                    <GradeRing pct={avgPct} letter={pctInfo(avgPct, 100).letter} color={pctInfo(avgPct, 100).color} size="lg" />
                                    <p className="text-xs text-muted-foreground uppercase tracking-widest mt-4">Overall Average</p>
                                    <p className="text-muted-foreground text-sm mt-1">{pctInfo(avgPct, 100).label}</p>
                                    <p className="text-2xl font-black text-foreground mt-2">{avgPct}%</p>
                                </>
                            ) : (
                                <>
                                    <SparklesIcon className="w-10 h-10 text-muted-foreground mb-3" />
                                    <p className="text-muted-foreground text-sm">No grades yet</p>
                                </>
                            )}
                        </div>

                        <div className="lg:col-span-2">
                            <CourseBreakdown items={items} />
                        </div>
                    </div>
                )}

                {/* ── Achievement badges (student) ───────────────── */}
                {!isStaff && items.length > 0 && <AchievementBadges items={items} />}

                {/* ── Filters + Sort ────────────────────────────── */}
                <div className="flex flex-col gap-3">
                    <AcademicSessionScopeStrip
                      purpose="Grades & submissions"
                      workingSession={workingGradeSession}
                      classSession={filteredClassSession}
                      hint="Assignments, CBT, and classwork shown here attach to this academic session — not automatically to the class label in the dropdown."
                    />

                    {/* 1-Click Class Pill Strip for Teachers */}
                    {isStaff && teacherClasses.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
                            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mr-1 flex items-center gap-1.5">
                                <UserGroupIcon className="w-3.5 h-3.5 text-primary" /> My Classes:
                            </span>
                            <button
                                type="button"
                                onClick={() => setFilterClass('')}
                                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all border ${
                                    !filterClass
                                        ? 'bg-primary text-white border-primary shadow-sm'
                                        : 'bg-background text-muted-foreground border-border hover:text-foreground hover:border-primary/40'
                                }`}
                            >
                                All Classes ({items.length})
                            </button>
                            {teacherClasses.map((c: any) => {
                                const clsItems = items.filter((s: any) => s.assignments?.class_id === c.id);
                                const clsPending = clsItems.filter((s: any) => s.status === 'submitted' || s.status === 'late').length;
                                const active = filterClass === c.id;
                                return (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => setFilterClass(active ? '' : c.id)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                                            active
                                                ? 'bg-primary text-white border-primary shadow-sm'
                                                : 'bg-background text-muted-foreground border-border hover:text-foreground hover:border-primary/40'
                                        }`}
                                    >
                                        <span>{c.name}</span>
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'}`}>
                                            {clsItems.length}
                                        </span>
                                        {clsPending > 0 && (
                                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500 text-black" title={`${clsPending} awaiting grading`}>
                                                {clsPending} to mark
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                            {filterClass && (
                                <Link
                                    href={`/dashboard/classes/${filterClass}?operation=assessment`}
                                    className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 border border-primary/20 text-primary text-xs font-black transition-colors"
                                >
                                    Open Class Workspace <ArrowRightIcon className="w-3.5 h-3.5" />
                                </Link>
                            )}
                        </div>
                    )}

                    {/* 1-Click Status Quick-Filter Pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {[
                                { key: 'all', label: 'All', count: totalItems, activeCls: 'bg-primary text-white border-primary' },
                                { key: 'submitted', label: isStaff ? 'Needs Grading' : 'Submitted', count: pending, activeCls: 'bg-amber-500 text-black border-amber-500' },
                                { key: 'graded', label: 'Graded', count: graded, activeCls: 'bg-emerald-700 text-white border-emerald-700' },
                                { key: 'late', label: 'Late', count: lateCount, activeCls: 'bg-amber-600 text-black border-amber-600' },
                                { key: 'missing', label: 'Missing', count: missing, activeCls: 'bg-rose-700 text-white border-rose-700' },
                            ].map(pill => {
                                const isActive = filter === pill.key;
                                return (
                                    <button
                                        key={pill.key}
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => setFilter(isActive && pill.key !== 'all' ? 'all' : pill.key)}
                                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                                            isActive
                                                ? pill.activeCls
                                                : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60'
                                        }`}
                                    >
                                        <span>{pill.label}</span>
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${isActive ? 'bg-black/20 text-current' : 'bg-muted text-muted-foreground'}`}>
                                            {pill.count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <button onClick={() => toggleSort('date')}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${sortBy === 'date' ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-card shadow-sm border-border text-muted-foreground hover:text-foreground'}`}>
                                <ArrowsUpDownIcon className="w-3.5 h-3.5" />
                                <span>Date</span>
                            </button>
                            <button onClick={() => toggleSort('grade')}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${sortBy === 'grade' ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-card shadow-sm border-border text-muted-foreground hover:text-foreground'}`}>
                                <ChartBarIcon className="w-3.5 h-3.5" />
                                <span>Grade</span>
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-1">
                            <ClockIcon className="w-3.5 h-3.5 text-primary" />
                            Term scope:
                        </span>
                        {liveTermId && (
                            <button
                                type="button"
                                onClick={() => setSessionTermId(liveTermId)}
                                className={`min-h-8 rounded-lg px-2.5 py-1 text-xs font-black transition-colors ${
                                    sessionTermId === liveTermId
                                        ? 'bg-primary text-primary-foreground'
                                        : 'border border-border bg-card text-foreground hover:bg-muted'
                                }`}
                            >
                                Current term
                            </button>
                        )}
                        {prevTermId && (
                            <button
                                type="button"
                                onClick={() => setSessionTermId(prevTermId)}
                                className={`min-h-8 rounded-lg px-2.5 py-1 text-xs font-black transition-colors ${
                                    sessionTermId === prevTermId
                                        ? 'bg-primary text-primary-foreground'
                                        : 'border border-amber-500/40 bg-amber-500/10 text-amber-900 hover:bg-amber-500/20 dark:text-amber-200'
                                }`}
                            >
                                ← Previous term
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setSessionTermId('ALL')}
                            className={`min-h-8 rounded-lg px-2.5 py-1 text-xs font-black transition-colors ${
                                sessionTermId === 'ALL'
                                    ? 'bg-primary text-primary-foreground'
                                    : 'border border-border bg-card text-foreground hover:bg-muted'
                            }`}
                        >
                            All terms
                        </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                        <div className="sm:min-w-[240px]">
                            <select
                              aria-label="Academic session for LMS grading isolation"
                              value={sessionTermId}
                              onChange={(e) => setSessionTermId(e.target.value)}
                              className="w-full px-3 py-3 bg-card shadow-sm border border-primary/30 rounded-xl text-sm text-foreground focus:outline-none focus:border-primary cursor-pointer"
                              title="Academic session for LMS grading isolation"
                            >
                              <option value="ALL">All Terms (Include Past &amp; Untagged)</option>
                              {academicTerms.map((term) => (
                                <option key={term.id} value={term.id}>
                                  {term.academic_year} · {term.term_label}{term.id === liveTermId ? ' · Current' : ''}
                                </option>
                              ))}
                            </select>
                            <p className="text-[10px] text-muted-foreground mt-1">
                              Evidence session: {activeSessionLabel}
                            </p>
                        </div>
                        <div className="relative flex-1">
                            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input aria-label="Search assignments or students" type="text"
                                placeholder={isStaff ? 'Search by assignment or student…' : 'Search assignments…'}
                                value={search} onChange={e => setSearch(e.target.value)}
                                className="w-full pl-10 pr-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-emerald-500 transition-colors"
                            />
                        </div>
                        {teacherClasses.length > 0 && (
                            <select aria-label="Filter by class" value={filterClass} onChange={e => setFilterClass(e.target.value)}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All My Classes</option>
                                {teacherClasses.map((c: any) => (
                                    <option key={c.id} value={c.id}>
                                        {formatClassRowOptionLabel(c)}
                                    </option>
                                ))}
                            </select>
                        )}
                        {programs.length > 0 && (
                            <select aria-label="Filter by programme" value={filterProgram}
                                onChange={e => { setFilterProgram(e.target.value); setFilterCourse(''); }}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All Programmes</option>
                                {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        )}
                        {filterProgram && filteredCourseOptions.length > 0 && (
                            <select aria-label="Filter by course" value={filterCourse} onChange={e => setFilterCourse(e.target.value)}
                                className="sm:w-48 px-3 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer">
                                <option value="">All Courses</option>
                                {filteredCourseOptions.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                            </select>
                        )}
                    </div>
                </div>

                {/* Count row */}
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{filtered.length} of {totalItems} shown</span>
                    {missing > 0 && !isStaff && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold">{missing} missing assignment{missing !== 1 ? 's' : ''}</span>
                    )}
                </div>

                {/* ── Empty state ────────────────────────────────── */}
                {filtered.length === 0 && !error && (
                    <div className="text-center py-20 bg-card shadow-sm border border-border rounded-xl">
                        <ClipboardDocumentCheckIcon className="w-14 h-14 mx-auto text-muted-foreground mb-4" />
                        <p className="text-lg font-semibold text-muted-foreground">No submissions found</p>
                        <p className="text-sm text-muted-foreground mt-1">
                            {search || filter !== 'all' || filterProgram || filterCourse ? 'Try clearing your filters.' : isStaff ? 'No students have submitted yet.' : 'No assignments yet.'}
                        </p>
                        {(search || filter !== 'all' || filterProgram || filterCourse) && (
                            <button onClick={() => { setSearch(''); setFilter('all'); setFilterProgram(''); setFilterCourse(''); }}
                                className="mt-4 px-4 py-2 bg-muted hover:bg-muted rounded-xl text-sm font-bold text-muted-foreground transition-colors">
                                Clear Filters
                            </button>
                        )}
                    </div>
                )}

                {/* ══ STAFF LIST ═══════════════════════════════════ */}
                {isStaff && filtered.length > 0 && (
                    <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                        {/* Table header (desktop) */}
                        <div className="hidden lg:grid grid-cols-[2fr_2fr_1fr_1fr_80px] gap-4 px-5 py-3 border-b border-border text-xs font-bold text-muted-foreground uppercase tracking-wider">
                            <button onClick={() => toggleSort('name')} className="flex items-center gap-1 hover:text-foreground transition-colors text-left">
                                Student / Assignment <ArrowsUpDownIcon className="w-3 h-3" />
                            </button>
                            <span>Course</span>
                            <span>Status</span>
                            <button onClick={() => toggleSort('grade')} className="flex items-center gap-1 hover:text-foreground transition-colors">
                                Grade <ArrowsUpDownIcon className="w-3 h-3" />
                            </button>
                            <span className="text-right">Action</span>
                        </div>

                        <div className="divide-y divide-white/5">
                            {filtered.map((s: any) => {
                                const max = s.assignments?.max_points ?? 100;
                                const info = s.grade != null ? pctInfo(s.grade, max) : null;
                                const expanded = expandedIds.has(s.id);
                                const rowClass = s.assignments?.class_id ? classById.get(s.assignments.class_id) : null;
                                const needsReview = s.status === 'submitted' || s.status === 'late';

                                return (
                                    <div key={s.id} className={`group transition-colors ${needsReview ? 'bg-amber-500/[0.02] hover:bg-amber-500/[0.05]' : 'hover:bg-white/3'}`}>
                                        {/* Main row */}
                                        <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
                                            {/* Avatar */}
                                            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary from-primary to-primary flex items-center justify-center text-sm font-black text-foreground flex-shrink-0">
                                                {(s.portal_users?.full_name ?? '?')[0]}
                                            </div>

                                            {/* Info */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                                    <span className="font-semibold text-foreground text-sm">{s.assignments?.title ?? '—'}</span>
                                                    <Badge status={s.status} />
                                                    {rowClass && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-primary/10 text-primary border border-primary/20">
                                                            {rowClass.name}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    <span className="font-bold text-foreground/85">{s.portal_users?.full_name ?? 'Unknown'}</span>
                                                    {s.assignments?.courses?.title ? ` · ${s.assignments.courses.title}` : ''}
                                                </p>
                                                {s.submitted_at && (
                                                    <p className="text-xs text-muted-foreground mt-0.5 hidden sm:flex items-center gap-1">
                                                        <CalendarIcon className="w-3 h-3" />
                                                        {new Date(s.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                                    </p>
                                                )}
                                            </div>

                                            {/* Grade display */}
                                            <div className="flex-shrink-0 text-right mr-1 hidden sm:block">
                                                {info ? (
                                                    <div>
                                                        <span className={`text-lg font-black ${colorClass(info.color, 'text')}`}>{info.letter}</span>
                                                        <p className={`text-xs ${colorClass(info.color, 'text')} opacity-70`}>{s.grade}/{max}</p>
                                                    </div>
                                                ) : (
                                                    <span className="text-muted-foreground text-xs">—</span>
                                                )}
                                            </div>

                                            {/* Expand submission preview (all screens) */}
                                            {(s.submission_text || s.file_url) && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggleExpand(s.id)}
                                                    aria-expanded={expanded}
                                                    title={expanded ? 'Hide student work' : 'Preview student work'}
                                                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
                                                >
                                                    <span className="hidden md:inline">{expanded ? 'Hide Work' : 'Preview'}</span>
                                                    {expanded ? <ChevronUpIcon className="w-4 h-4" /> : <ChevronDownIcon className="w-4 h-4" />}
                                                </button>
                                            )}

                                            {/* Grade button — always visible with accessible label */}
                                            {canGrade ? (
                                                <button
                                                    type="button"
                                                    onClick={() => setGrading(s)}
                                                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all flex-shrink-0 ${
                                                        needsReview
                                                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm'
                                                            : 'bg-card hover:bg-muted border border-border text-foreground'
                                                    }`}
                                                    title={info ? 'Edit grade' : 'Grade now'}
                                                >
                                                    <PencilSquareIcon className="w-4 h-4" />
                                                    <span>{needsReview ? 'Grade Now' : 'Edit Grade'}</span>
                                                </button>
                                            ) : (
                                                <div className="w-9" />
                                            )}
                                        </div>

                                        {/* Expandable submission preview */}
                                        {expanded && (s.submission_text || s.file_url) && (
                                            <div className="px-5 pb-4 space-y-2">
                                                {s.submission_text && (
                                                    <div className="bg-card shadow-sm border border-border rounded-xl p-3 max-h-40 overflow-y-auto">
                                                        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider mb-1.5">Submitted Student Work</p>
                                                        <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{s.submission_text}</p>
                                                    </div>
                                                )}
                                                {s.file_url && (
                                                    <SubmissionAttachmentCard url={s.file_url} compact />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* ══ STUDENT RESULTS ══════════════════════════════ */}
                {!isStaff && filtered.length > 0 && (
                    <div className="space-y-3">
                        {filtered.map((s: any) => {
                            const max = s.assignments?.max_points ?? 100;
                            const info = s.grade != null ? pctInfo(s.grade, max) : null;
                            const expanded = expandedIds.has(s.id);

                            return (
                                <div key={s.id}
                                    className={`bg-card shadow-sm border rounded-xl overflow-hidden transition-all ${s.status === 'graded' ? 'border-emerald-500/20' :
                                            s.status === 'missing' ? 'border-rose-500/20' : 'border-border'
                                        }`}>
                                    {/* Top progress strip */}
                                    {info && (
                                        <div className="h-1 bg-card shadow-sm">
                                            <div style={{ width: `${info.pct}%` }}
                                                className={`h-1 transition-all duration-700 ${colorClass(info.color, 'bg')}`} />
                                        </div>
                                    )}

                                    <div className="p-4 sm:p-5">
                                        <div className="flex items-start gap-4">
                                            {/* Grade ring */}
                                            <div className="flex-shrink-0">
                                                {info ? (
                                                    <GradeRing pct={info.pct} letter={info.letter} color={info.color} size="sm" />
                                                ) : (
                                                    <div className="w-14 h-14 rounded-full border-2 border-border flex items-center justify-center">
                                                        <span className="text-muted-foreground text-xs font-bold">—</span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Content */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                                    <h4 className="font-bold text-foreground text-sm sm:text-base leading-tight">
                                                        {s.assignments?.title ?? 'Assignment'}
                                                    </h4>
                                                    <Badge status={s.status} />
                                                </div>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {s.assignments?.courses?.title}
                                                    {s.assignments?.courses?.programs?.name ? ` · ${s.assignments.courses.programs.name}` : ''}
                                                </p>
                                                <div className="flex items-center gap-3 sm:gap-4 text-xs text-muted-foreground mt-1.5 flex-wrap">
                                                    {s.assignments?.due_date && (
                                                        <span className="flex items-center gap-1">
                                                            <CalendarIcon className="w-3 h-3" />
                                                            Due {new Date(s.assignments.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                                        </span>
                                                    )}
                                                    {s.submitted_at && (
                                                        <span>Submitted {new Date(s.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                                                    )}
                                                    {s.graded_at && (
                                                        <span className="text-emerald-600/60 dark:text-emerald-400/60">
                                                            Graded {new Date(s.graded_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Score detail */}
                                                {info && (
                                                    <div className="flex items-center gap-3 mt-2 flex-wrap">
                                                        <span className={`text-xs font-bold ${colorClass(info.color, 'text')}`}>{info.pct}% · {info.label}</span>
                                                        <span className="text-xs text-muted-foreground">{s.grade}/{max} pts</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Feedback */}
                                        {s.feedback && (
                                            <div className="mt-3">
                                                <button onClick={() => toggleExpand(s.id)}
                                                    className="w-full text-left flex items-center justify-between px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-muted-foreground hover:text-muted-foreground transition-colors">
                                                    <span className="flex items-center gap-1.5">
                                                        <AcademicCapIcon className="w-3.5 h-3.5" />
                                                        Teacher Feedback
                                                    </span>
                                                    {expanded ? <ChevronUpIcon className="w-3.5 h-3.5" /> : <ChevronDownIcon className="w-3.5 h-3.5" />}
                                                </button>
                                                {expanded && (
                                                    <div className="mt-2 px-3 py-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl">
                                                        <p className="text-sm text-muted-foreground leading-relaxed">{s.feedback}</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

            </div>
        </div>
    );
}
