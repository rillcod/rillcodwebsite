'use client';

import React from 'react';
import { HdQrCode } from '@/components/qr/HdQrCode';
import { brandContact } from '@/config/brand';
import { scoreWeightPercent, scoreWeightsFromReportMetrics } from '@/lib/grading-scheme';
import { deriveProgressReportResult, reportHasDisplayableScores } from '@/lib/reports/score';
import { parseScoreAuthority, progressReportComplement } from '@/lib/reports/complement';
import { formatHostMark, hostLearningEvidence, hostSchoolScoreboard } from '@/lib/academic/host-marks';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { allocateBalancedAcademicScores, buildConsolidatedHabits, splitReportMetrics } from '@/lib/reports/clarity';
import { ReportScoreRing } from '@/components/reports/ReportScoreRing';

function SparklesIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09Z" />
            <path d="M18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z" />
        </svg>
    );
}

function CrownIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
    return (
        <svg className={className} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
            <path d="M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 1-.84.61l-4.725-2.885a.562.562 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5.386a.562.562 0 0 0-.182-.557l-4.204-3.602a.562.562 0 0 1 .321-.988l5.518-.442a.563.563 0 0 0 .475-.345L11.48 3.5Z" />
        </svg>
    );
}

// WAEC-aligned grade (Nigerian standard)
export function letterGrade(pct: number) {
    const s = Math.max(0, Math.min(100, Math.round(pct)));
    if (s >= 75) return { g: 'A1', label: 'Distinction', color: '#059669' };
    if (s >= 70) return { g: 'B2', label: 'Very Good', color: '#0891b2' };
    if (s >= 65) return { g: 'B3', label: 'Good', color: '#4f46e5' };
    if (s >= 60) return { g: 'C4', label: 'Credit', color: '#0284c7' };
    if (s >= 55) return { g: 'C5', label: 'Credit', color: '#0369a1' };
    if (s >= 50) return { g: 'C6', label: 'Credit', color: '#0369a1' };
    if (s >= 45) return { g: 'D7', label: 'Pass', color: '#d97706' };
    if (s >= 40) return { g: 'E8', label: 'Marginal Pass', color: '#ea580c' };
    return { g: 'F9', label: 'Fail', color: '#dc2626' };
}

function MetricBar({ label, value, color, displayText }: { label: string; value: number; color: string; displayText?: string }) {
    return (
        <div className="space-y-1.5">
            <div className="flex justify-between items-end gap-2">
                <span className="text-[11px] font-black text-slate-700 uppercase tracking-wider">{label}</span>
                <span className="text-sm font-black tabular-nums" style={{ color }}>{displayText ?? `${value}/100`}</span>
            </div>
            <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden border border-slate-300/70">
                <div className="h-full rounded-full" style={{ width: `${value}%`, backgroundColor: color }} />
            </div>
        </div>
    );
}

function GradeRow({ label, value }: { label: string; value: string | null | undefined }) {
    return (
        <div className="flex justify-between items-center gap-2">
            <span className="text-[10px] font-black text-muted-foreground/70 uppercase tracking-widest shrink-0">{label}</span>
            <span className="text-[10px] font-black text-muted-foreground bg-card border border-border rounded-full px-2 py-0.5 text-right leading-tight">
                {value ?? '—'}
            </span>
        </div>
    );
}

function SectionHeaderPremium({ title }: { title: string }) {
    return (
        <div className="flex items-center gap-4">
            <h3 className="text-[12px] font-black text-foreground uppercase tracking-[0.15em] shrink-0">{title}</h3>
            <div className="h-[2px] w-full bg-background flex items-center">
                <div className="h-[2px] w-8 bg-primary/30" />
            </div>
        </div>
    );
}

function ReportField({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
    return (
        <div>
            <p className="text-[10px] font-black text-muted-foreground/50 uppercase tracking-widest mb-0.5">{label}</p>
            <p className={`text-[13px] ${bold ? 'font-black' : 'font-bold'} text-foreground`}>{value}</p>
        </div>
    );
}

export interface ReportCardData {
    id?: string | null;
    student_name?: string | null;
    gender?: string | null;
    school_name?: string | null;
    course_name?: string | null;
    section_class?: string | null;
    student_grade?: string | null;
    report_term?: string | null;
    report_date?: string | null;
    theory_score?: number | null;
    practical_score?: number | null;
    attendance_score?: number | null;
    overall_score?: number | null;
    photo_url?: string | null;
    key_strengths?: string | null;
    areas_for_growth?: string | null;
    has_certificate?: boolean | null;
    certificate_text?: string | null;
    instructor_name?: string | null;
    participation_grade?: string | null;
    projects_grade?: string | null;
    homework_grade?: string | null;
    current_module?: string | null;
    next_module?: string | null;
    learning_milestones?: string[] | null;
    course_duration?: string | null;
    report_period?: string | null;
    is_published?: boolean | null;
    // Payment / fee info (all optional — omitted when not applicable)
    school_section?: string | null;
    fee_label?: string | null;
    fee_amount?: string | null;
    fee_status?: string | null;
    // Next-term payment notice (shown between signature and QR when enabled)
    show_payment_notice?: boolean | null;
    participation_score?: number | null;
    engagement_metrics?: any | null;
    verification_code?: string | null;
}

export interface OrgSettings {
    org_name?: string | null;
    org_tagline?: string | null;
    org_address?: string | null;
    org_phone?: string | null;
    org_email?: string | null;
    logo_url?: string | null;
}

const FEE_STATUS_STYLE: Record<string, { bg: string; text: string; label: string }> = {
    paid: { bg: '#d1fae5', text: '#065f46', label: 'PAID' },
    outstanding: { bg: '#fee2e2', text: '#991b1b', label: 'OUTSTANDING' },
    partial: { bg: '#fef3c7', text: '#92400e', label: 'PARTIAL PAYMENT' },
    sponsored: { bg: '#dbeafe', text: '#1e40af', label: 'SPONSORED' },
    waived: { bg: '#ede9fe', text: '#5b21b6', label: 'WAIVED' },
};

export default function ReportCard({ report, orgSettings }: {
    report: ReportCardData;
    orgSettings: OrgSettings | null;
}) {
    const today = report.report_date
        ? new Date(report.report_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
        : '—';

    const hasPayment = !!report.fee_status;
    const feeStyle = report.fee_status ? FEE_STATUS_STYLE[report.fee_status] : null;

    const theory = Number(report.theory_score) || 0;
    const practical = Number(report.practical_score) || 0;
    const assignments = Number(report.attendance_score) || 0; // DB field reused
    const attendance = Number(report.participation_score) || 0; // DB field reused
    const em = (report as any).engagement_metrics ?? {};
    const weights = scoreWeightsFromReportMetrics(em);
    const weight = (key: keyof typeof weights) => scoreWeightPercent(weights, key);
    const classwork = Number(em.classwork_score) || 0;
    const assessment = Number(em.assessment_score) || 0;
    const copy = progressReportComplement(parseScoreAuthority(em));
    const board = hostSchoolScoreboard(em);
    const learning = hostLearningEvidence(report);
    const derived = deriveProgressReportResult(report, weights);
    const computed = derived.overallScore;
    const activeSet = new Set(derived.activeComponents);
    const showOnlyActive = derived.activeComponents.length > 0 && derived.activeComponents.length < 6;
    const activeLearningItems = [
        { label: copy.assignments, value: learning.assignments, color: '#10b981' },
        { label: copy.practical, value: learning.practical, color: '#06b6d4' },
        { label: copy.classwork, value: learning.classwork, color: '#f97316' },
        { label: copy.attendance, value: learning.attendance, color: '#8b5cf6' },
    ].filter((item): item is { label: string; value: number; color: string } => item.value != null);
    const standardMetrics = [
        { key: 'theory' as const, short: 'Exam', label: copy.theory, pts: weight('theory'), value: theory, color: '#6366f1' },
        { key: 'practical' as const, short: 'Practical', label: copy.practical, pts: weight('practical'), value: practical, color: '#06b6d4' },
        { key: 'assignments' as const, short: 'Assign', label: copy.assignments, pts: weight('assignments'), value: assignments, color: '#10b981' },
        { key: 'attendance' as const, short: 'Attend', label: copy.attendance, pts: weight('attendance'), value: attendance, color: '#8b5cf6' },
        { key: 'classwork' as const, short: 'Class', label: copy.classwork, pts: weight('classwork'), value: classwork, color: '#f97316' },
        { key: 'assessment' as const, short: 'Test', label: copy.assessment, pts: weight('assessment'), value: assessment, color: '#f59e0b' },
    ];
    const visibleStandardMetrics = showOnlyActive
        ? standardMetrics.filter((item) => activeSet.has(item.key))
        : standardMetrics;
    const { academic: academicStandardMetrics, habits: habitStandardMetrics } = splitReportMetrics(visibleStandardMetrics);
    const consolidatedHabits = buildConsolidatedHabits({
        attendancePercent: habitStandardMetrics[0]?.value ?? null,
        projectsNote: report.projects_grade,
        homeworkNote: report.homework_grade,
        focusNote: report.participation_grade,
    });
    const overall = board
        ? (board.total?.percent ?? 0)
        : (report.overall_score != null && Number.isFinite(Number(report.overall_score))
            ? Math.round(Number(report.overall_score))
            : computed);
    const grade = letterGrade(overall);
    const showScores = reportHasDisplayableScores(report) || !!board;
    const showCertificate = showScores && (overall >= 45 || report.has_certificate === true);

    const org: OrgSettings = {
        org_name: orgSettings?.org_name || 'Rillcod Technologies',
        org_tagline: orgSettings?.org_tagline || 'Excellence in Educational Technology',
        org_address: orgSettings?.org_address || '26 Ogiesoba Avenue, GRA, Benin City',
        org_phone: orgSettings?.org_phone || brandContact.phoneShort,
        org_email: orgSettings?.org_email || `${brandContact.email}`,
        logo_url: orgSettings?.logo_url || '/logo.png',
    };

    return (
        <div
            id="report-card"
            className="relative overflow-hidden shrink-0 flex flex-col font-sans"
            style={{
                width: 794,
                height: 1123,
                margin: '0 auto',
                fontSize: 13,
                border: '4px solid #1a1a2e',
                position: 'relative',
                background: '#ffffff',
                color: '#0D1B2A',
                // Keep classic report panels light even when the dashboard is in .dark mode.
                ['--background' as string]: '#F8FAFC',
                ['--foreground' as string]: '#0D1B2A',
                ['--card' as string]: '#FFFFFF',
                ['--card-foreground' as string]: '#0D1B2A',
                ['--muted' as string]: '#F1F5F9',
                ['--muted-foreground' as string]: '#64748B',
                ['--border' as string]: '#E2E8F0',
                ['--secondary' as string]: '#F1F5F9',
                ['--secondary-foreground' as string]: '#0D1B2A',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
            } as React.CSSProperties}
        >
            {/* Background */}
            <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-indigo-50/50 rounded-full blur-3xl -z-10 -mr-40 -mt-40 print:opacity-100" />
            <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-violet-50/50 rounded-full blur-3xl -z-10 -ml-40 -mb-40 print:opacity-100" />
            <div className="absolute inset-0 border-[1px] border-border m-4 pointer-events-none" />

            {/* HEADER */}
            <div className="relative pt-5 pb-3 px-10 bg-card border-b border-border" style={{ borderBottom: '2px solid #e5e7eb', borderLeft: '6px solid #1a1a2e' }}>
                <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-50 skew-x-12 -mr-16" />
                <div className="flex items-center justify-between relative z-10">
                    <div className="flex items-center gap-6">
                        <img
                            src={org.logo_url!}
                            alt="Logo"
                            crossOrigin="anonymous"
                            className="w-16 h-16 object-contain"
                            onError={e => { (e.target as HTMLImageElement).src = '/logo.png'; }}
                        />
                        <div>
                            <h1 className="text-xl font-black tracking-tighter uppercase leading-none mb-1 text-slate-900">
                                {org.org_name || 'Rillcod Technologies'}
                            </h1>
                            {report.school_name ? (
                                <p className="text-xs font-black text-indigo-700 uppercase tracking-[0.14em] mt-1">
                                    {report.school_name}
                                </p>
                            ) : (
                                <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-[0.25em]">
                                    {org.org_tagline || 'Pioneering Technical Excellence'}
                                </p>
                            )}
                            {(org.org_phone || org.org_email) && (
                                <p className="text-[10px] font-semibold text-slate-600 mt-1">
                                    {org.org_phone && <>📞 {org.org_phone}</>}
                                    {org.org_phone && org.org_email && <span className="mx-1.5 opacity-40">·</span>}
                                    {org.org_email && <>✉ {org.org_email}</>}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="inline-block px-3 py-1 bg-amber-50 border border-amber-200 rounded-full mb-2">
                            <span className="text-[11px] font-black text-amber-700 uppercase tracking-widest">Rillcod Record</span>
                        </div>
                        <h2 className="text-2xl font-black text-foreground uppercase tracking-tighter">{copy.documentTitle}</h2>
                    </div>
                </div>
            </div>

            {/* STATS BAR */}
            <div className="bg-background border-y border-border px-10 py-2 flex justify-between items-center">
                <div className="flex gap-8">
                    <div>
                        <p className="text-[9px] font-black text-muted-foreground/70 uppercase tracking-widest mb-0.5">ID</p>
                        <p className="text-[12px] font-black text-foreground">{report.id?.slice(0, 8).toUpperCase() ?? 'PREVIEW'}</p>
                    </div>
                    <div>
                        <p className="text-[9px] font-black text-muted-foreground/70 uppercase tracking-widest mb-0.5">Date</p>
                        <p className="text-[12px] font-black text-foreground">{today}</p>
                    </div>
                    {report.school_name && (
                        <div>
                            <p className="text-[9px] font-black text-muted-foreground/70 uppercase tracking-widest mb-0.5">School</p>
                            <p className="text-[12px] font-black text-foreground">{report.school_name}</p>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-6">
                    {hasPayment && feeStyle && (
                        <div>
                            <p className="text-[9px] font-black text-muted-foreground/70 uppercase tracking-widest mb-0.5">{report.fee_label || 'Fee'}</p>
                            <div className="flex items-center gap-1.5">
                                {report.fee_amount && <span className="text-[12px] font-black text-foreground">₦{report.fee_amount}</span>}
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black"
                                    style={{ backgroundColor: feeStyle.bg, color: feeStyle.text }}>
                                    {feeStyle.label}
                                </span>
                            </div>
                        </div>
                    )}
                    <div>
                        <p className="text-[9px] font-black text-muted-foreground/70 uppercase tracking-widest mb-0.5">Verify</p>
                        <p className="text-[12px] font-black text-foreground">
                            rillcod.com/result-check/{report.verification_code ?? '—'}
                        </p>
                    </div>
                </div>
            </div>

            <div className="flex-1 px-8 py-4 flex flex-col gap-3" style={{ minHeight: 0 }}>
                {/* PROFILE & PERFORMANCE */}
                <div className="grid grid-cols-12 gap-6" style={{ alignItems: 'stretch' }}>
                    {/* Identity */}
                    <div className="col-span-4 flex flex-col gap-2">

                        {/* Student Participant panel */}
                        <div className="bg-white rounded-3xl px-5 py-3 border border-slate-300" style={{ borderLeft: '5px solid #1a1a2e' }}>
                            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-600 mb-1.5">Student Participant</p>
                            <p className="text-lg font-black text-slate-900 leading-tight mb-0.5">{report.student_name ?? '—'}</p>
                            {report.school_name && (
                                <p className="text-[11px] font-bold text-indigo-700 leading-snug">{report.school_name}</p>
                            )}
                            <div className="h-px bg-slate-200 my-2.5" />
                            <div className="space-y-1.5">
                                <div>
                                    <p className="text-[9.5px] font-black uppercase tracking-widest text-slate-600">Programme</p>
                                    <p className="text-[13px] font-bold text-slate-900">{report.course_name ?? '—'}</p>
                                </div>
                                {(() => {
                                    const clsIdentity = resolveReportClassIdentity({
                                        studentGrade: report.student_grade,
                                        sectionClass: report.section_class,
                                    });
                                    return (
                                        <>
                                            {clsIdentity.classLabel && (
                                                <div>
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">Class</p>
                                                    <p className="text-[13px] font-bold text-foreground/80">{clsIdentity.classLabel}</p>
                                                </div>
                                            )}
                                            {(clsIdentity.sectionLabel || !clsIdentity.classLabel) && (
                                                <div>
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">{clsIdentity.classLabel ? 'Section' : 'Class / Section'}</p>
                                                    <p className="text-[13px] font-bold text-foreground/80">{clsIdentity.sectionLabel || clsIdentity.rawSection || '—'}</p>
                                                </div>
                                            )}
                                        </>
                                    );
                                })()}
                                {report.gender && (
                                    <div>
                                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">Gender</p>
                                        <p className="text-[13px] font-bold text-foreground/80 capitalize">{report.gender}</p>
                                    </div>
                                )}
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">
                                        {['basic', 'secondary', 'unified', 'school'].includes(report.school_section ?? '') ? 'Academic Term' : 'Duration'}
                                    </p>
                                    <p className="text-[13px] font-bold text-foreground/80">
                                        {['basic', 'secondary', 'unified', 'school'].includes(report.school_section ?? '')
                                            ? `${report.report_term ?? '—'}${report.report_period ? ` · ${report.report_period}` : ''}`
                                            : (report.course_duration ?? report.report_term ?? '—')}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Modules — stacked, always visible */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 12, padding: '6px 12px' }}>
                                <p style={{ fontSize: 9, fontWeight: 900, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>Current Module</p>
                                <p style={{ fontSize: 13, fontWeight: 700, color: '#1e293b', lineHeight: 1.3 }}>{report.current_module || '—'}</p>
                            </div>
                            <div style={{ backgroundColor: '#ede9fe', border: '1px solid #c4b5fd', borderRadius: 12, padding: '6px 12px' }}>
                                <p style={{ fontSize: 9, fontWeight: 900, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>Upcoming Module</p>
                                <p style={{ fontSize: 13, fontWeight: 700, color: '#4c1d95', lineHeight: 1.3 }}>{report.next_module || '—'}</p>
                            </div>
                        </div>

                    </div>

                    {/* Academic Metrics */}
                    <div className="col-span-8 flex flex-col gap-3">
                        <SectionHeaderPremium title="Final Performance Assessment" />
                        {showScores ? (
                        <div className="flex-1 grid grid-cols-12 gap-4">

                            {/* Left — scores */}
                            <div className="col-span-8 bg-background border border-border rounded-2xl px-4 py-3.5 flex flex-col gap-2.5">
                                {board ? (
                                    <>
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-[10px] font-black text-slate-700 uppercase tracking-widest">{copy.schoolTestsCaption}</p>
                                            <span className="text-[9px] font-black uppercase tracking-wider text-indigo-700">
                                                {board.complete
                                                    ? (board.papers.length === 3 ? '3 Papers Complete' : `${board.papers.length} Paper${board.papers.length === 1 ? '' : 's'} Recorded`)
                                                    : 'In Progress'}
                                            </span>
                                        </div>
                                        <div className={`grid gap-2 ${board.papers.length === 1 ? 'grid-cols-1' : board.papers.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                                            {board.papers.map((row) => {
                                                const pct = row.mark?.percent ?? null;
                                                return (
                                                    <div key={row.kind} className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 flex flex-col gap-1">
                                                        <div className="flex items-center justify-between gap-1">
                                                            <span className="text-[9px] font-black text-slate-600 uppercase tracking-wider">{row.label}</span>
                                                            <span className="text-[8.5px] font-bold text-slate-500 uppercase">Max {row.mark?.max ?? (row.kind === 'examination' ? 60 : 20)}</span>
                                                        </div>
                                                        <span className="text-base font-black text-slate-900 tabular-nums">{formatHostMark(row.mark)}</span>
                                                        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                                            <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct ?? 0}%` }} />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <div className="flex justify-between items-center rounded-xl bg-indigo-50 border border-indigo-300 px-3 py-1.5">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-indigo-950">School paper total</span>
                                            <span className="text-base font-black text-indigo-950 tabular-nums">
                                                {formatHostMark(board.total)}
                                            </span>
                                        </div>
                                        {activeLearningItems.length > 0 && (
                                            <div className="mt-2 rounded-xl border border-slate-300 bg-slate-50 p-2.5 space-y-2">
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="text-[10px] font-black text-slate-800 uppercase tracking-widest">{copy.learningCaption}</p>
                                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[8px] font-black uppercase tracking-wider text-slate-700">Non-Weighted</span>
                                                </div>
                                                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                                                    {activeLearningItems.map((item) => (
                                                        <MetricBar key={item.label} label={item.label} value={item.value} color={item.color} displayText={`${item.value}/100`} />
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-between border-b-2 border-slate-300 pb-1.5">
                                            <div>
                                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-900">Main Academic Performance</span>
                                                <span className="ml-2 text-[8.5px] font-bold uppercase tracking-wider text-slate-500">Actual Weighted Scores</span>
                                            </div>
                                            <span className="text-xs font-black text-indigo-700 tabular-nums">{overall} / 100</span>
                                        </div>
                                        {allocateBalancedAcademicScores(
                                            academicStandardMetrics.map((item) => ({
                                                ...item,
                                                weight: Number(item.pts) || 0,
                                            })),
                                            overall,
                                        ).map(({ item, earned, maxMarks, percent }) => (
                                            <MetricBar
                                                key={item.key}
                                                label={item.label}
                                                value={percent}
                                                color={item.color}
                                                displayText={`${earned} / ${maxMarks}`}
                                            />
                                        ))}
                                        {consolidatedHabits.length > 0 && (
                                            <div className="mt-2 rounded-xl border border-slate-300 bg-slate-50 p-2.5 space-y-1.5">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-[9.5px] font-black uppercase tracking-widest text-slate-800">Classroom Habits &amp; Attendance</p>
                                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[8px] font-black uppercase tracking-wider text-slate-700">Non-Weighted</span>
                                                </div>
                                                <div className={`grid gap-1.5 ${consolidatedHabits.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                                    {consolidatedHabits.map((h) => (
                                                        <div key={h.label} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                                                            <span className="text-[9px] font-black uppercase tracking-wider text-slate-700 truncate">{h.label}</span>
                                                            <span className="inline-flex items-center gap-1.5 shrink-0">
                                                                {h.badge && (
                                                                    <span className="rounded-full px-1.5 py-0.5 text-[8.5px] font-black" style={{ color: h.color, backgroundColor: h.bg }}>{h.badge}</span>
                                                                )}
                                                                <span className="text-[11px] font-black text-slate-900 tabular-nums">{h.value}</span>
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Right — visual score ring & WAEC grade */}
                            <div className="col-span-4 flex flex-col items-center justify-center bg-slate-50 rounded-[28px] p-4 relative overflow-hidden border border-slate-300" style={{ borderLeft: '4px solid #1a1a2e' }}>
                                <div className="relative z-10 text-center space-y-2">
                                    <p className="text-[10px] font-black text-slate-700 uppercase tracking-[0.2em]">
                                        {board && !board.complete ? 'Result status' : 'WAEC Grade'}
                                    </p>
                                    <ReportScoreRing
                                        percent={board && !board.complete ? 0 : overall}
                                        gradeCode={board && !board.complete ? '—' : grade.g}
                                        scoreText={board ? formatHostMark(board.total) : `${overall}/100`}
                                        strokeColor={board && !board.complete ? '#94a3b8' : grade.color}
                                        trackColor="#e2e8f0"
                                        textColor={board && !board.complete ? '#64748b' : grade.color}
                                        subTextColor="#475569"
                                        size={108}
                                    />
                                    <div className="inline-block px-3.5 py-1 bg-card rounded-full border border-border">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-foreground/80">
                                            {board && !board.complete ? 'Awaiting all papers' : grade.label}
                                        </span>
                                    </div>
                                </div>
                            </div>

                        </div>
                        ) : (
                        <div className="flex-1 flex flex-col items-center justify-center bg-amber-50/70 border border-amber-200 rounded-2xl px-6 py-8 text-center">
                            <p className="text-[11px] font-black uppercase tracking-[0.25em] text-amber-800 mb-2">Scores Pending</p>
                            <p className="text-xs font-semibold text-amber-900/80 max-w-sm leading-relaxed">
                                Assessment scores have not been finalized for this period yet. Complete score entry in Result Builder before publishing.
                            </p>
                        </div>
                        )}
                    </div>
                </div>


                {/* QUALIFIERS ROW — only on host-school view where habits strip isn't shown */}
                {board && (report.projects_grade || report.homework_grade || report.participation_grade) && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 2 }}>
                        {[
                            { label: 'Project Work', value: report.projects_grade, color: '#8b5cf6', bg: '#ede9fe' },
                            { label: 'Homework', value: report.homework_grade, color: '#0891b2', bg: '#e0f2fe' },
                            { label: 'Participation', value: report.participation_grade, color: '#059669', bg: '#d1fae5' },
                        ].filter(q => q.value).map(q => (
                            <div key={q.label} style={{ flex: 1, minWidth: 0, backgroundColor: q.bg, border: `1px solid ${q.color}30`, borderRadius: 12, padding: '5px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <p style={{ fontSize: 8.5, fontWeight: 900, color: q.color, textTransform: 'uppercase', letterSpacing: '0.1em', opacity: 0.7 }}>{q.label}</p>
                                <p style={{ fontSize: 11, fontWeight: 700, color: '#1e293b', lineHeight: 1.3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{q.value}</p>
                            </div>
                        ))}
                    </div>
                )}

                {/* EVALUATION */}
                <div className="flex-1 grid grid-cols-2 gap-4 overflow-hidden" style={{ minHeight: 0, maxHeight: 150 }}>
                    <div className="flex flex-col gap-1.5">
                        <SectionHeaderPremium title="Core Strengths" />
                        <div className="flex-1 p-4 bg-emerald-50/50 border border-emerald-100 rounded-2xl">
                            <p className="text-[12px] leading-relaxed text-emerald-900/80 font-medium line-clamp-6">
                                {report.key_strengths || 'The student shows consistent effort and a dedicated approach to theoretical concepts, displaying high focus during complex sessions.'}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <SectionHeaderPremium title="Growth Focus" />
                        <div className="flex-1 p-4 bg-amber-50/50 border border-amber-100 rounded-2xl">
                            <p className="text-[12px] leading-relaxed text-amber-900/80 font-medium line-clamp-6">
                                {report.areas_for_growth || 'Further immersion in practical projects will help build implementation confidence and speed in real-world environments.'}
                            </p>
                        </div>
                    </div>
                </div>

                {/* CERTIFICATE */}
                {showCertificate && (
                    <div style={{ background: 'linear-gradient(135deg, #fffbeb 0%, #fef9e7 100%)', border: '1px solid #fde68a', borderRadius: 24, padding: '10px 20px', textAlign: 'center', position: 'relative', overflow: 'hidden', marginTop: 2 }}>
                        <div style={{ position: 'absolute', inset: 0, borderRadius: 24, background: 'linear-gradient(135deg, rgba(253,230,138,0.25) 0%, transparent 60%)', pointerEvents: 'none' }} />
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8 }}>
                            <div style={{ height: 1, width: 32, background: 'linear-gradient(to right, transparent, #e4a817)', opacity: 0.6 }} />
                            <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg, #fef08a 0%, #fcd34d 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(234,168,23,0.3), inset 0 1px 0 rgba(255,255,255,0.6)' }}>
                                <CrownIcon className="w-5 h-5" style={{ color: '#92400e' }} />
                            </div>
                            <div style={{ height: 1, width: 32, background: 'linear-gradient(to left, transparent, #e4a817)', opacity: 0.6 }} />
                        </div>
                        <h4 style={{ fontSize: 13, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.14em', color: '#a16207', marginBottom: 3 }}>Academic Excellence Award</h4>
                        <p style={{ fontSize: 10.5, color: '#b45309', lineHeight: 1.5, fontStyle: 'italic', fontWeight: 400, maxWidth: 500, margin: '0 auto', opacity: 0.85 }}>
                            {report.certificate_text || `This document officially recognizes that ${report.student_name} has successfully completed the intensive study programme in ${report.course_name}.`}
                        </p>
                    </div>
                )}

                {/* SIGNATURES & QR */}
                <div className="pt-2 border-t-2 border-border">
                    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>

                        {/* Left — signature */}
                        <div style={{ flexShrink: 0 }}>
                            <p style={{ fontSize: 10, fontWeight: 900, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Signatory Authority</p>
                            <img
                                src={brandContact.signatureImage}
                                alt="Official Signature"
                                style={{ height: 56, width: 'auto', objectFit: 'contain', mixBlendMode: 'multiply' }}
                            />
                            <div style={{ width: 180, height: 1, backgroundColor: '#111827', marginBottom: 2 }} />
                            <p style={{ fontSize: 12, fontWeight: 900, color: '#111827' }}>{brandContact.signatory}</p>
                            <p style={{ fontSize: 10, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase' }}>{brandContact.signatoryRole}</p>
                            {report.instructor_name && (
                                <p style={{ fontSize: 9, fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: 2 }}>
                                    Instructor: {report.instructor_name}
                                </p>
                            )}
                        </div>

                        {/* Centre — payment notice, 3 lines, centred */}
                        {report.show_payment_notice && (
                            <div style={{ flex: 1, backgroundColor: '#fffbeb', border: '1.5px solid #fcd34d', borderRadius: 12, padding: '10px 14px', alignSelf: 'stretch', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 4 }}>
                                <p style={{ fontSize: 9, fontWeight: 900, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.14em' }}>Next Term Fee Payment</p>
                                <p style={{ fontSize: 20, fontWeight: 900, color: '#78350f', lineHeight: 1 }}>₦{report.fee_amount || '30,000'} &nbsp;&middot;&nbsp; {brandContact.bankAccount.accountName.toUpperCase()}</p>
                                <p style={{ fontSize: 20, fontWeight: 900, color: '#78350f', lineHeight: 1 }}>{brandContact.bankAccount.bankName} &middot; <span style={{ color: '#92400e' }}>{brandContact.bankAccount.accountNumber}</span></p>
                                <p style={{ fontSize: 9, fontWeight: 700, color: '#b45309' }}>Use student name as reference &middot; Send proof to admin</p>
                            </div>
                        )}

                        {/* Right — QR */}
                        <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <div style={{ padding: 10, backgroundColor: '#fff', border: '3px solid #f3f4f6', borderRadius: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 6 }}>
                                <HdQrCode value={`https://rillcod.com/result-check/${report.verification_code ?? 'preview'}?via=qr`} size={88} />
                            </div>
                            <p style={{ fontSize: 10, fontWeight: 900, color: '#111827', letterSpacing: '0.25em', textTransform: 'uppercase' }}>
                                VERIFY {report.verification_code ?? 'PREVIEW'}
                            </p>
                        </div>

                    </div>
                </div>
            </div>

            {/* Footer colour strip */}
            <div className="absolute bottom-0 inset-x-0 h-2 bg-gradient-to-r from-primary via-indigo-600 to-emerald-500" />
        </div>
    );
}
