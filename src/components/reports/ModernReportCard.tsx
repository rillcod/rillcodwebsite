// @refresh reset
'use client';

import React from 'react';
import { HdQrCode } from '@/components/qr/HdQrCode';
import {
    TrophyIcon,
    UserCircleIcon,
    BoltIcon,
    SparklesIcon,
    CheckBadgeIcon,
    ShieldCheckIcon,
} from '@/lib/icons';
import { cn } from '@/lib/utils';
import { brandContact } from '@/config/brand';
import { scoreWeightPercent, scoreWeightsFromReportMetrics } from '@/lib/grading-scheme';
import { deriveProgressReportResult, reportHasDisplayableScores } from '@/lib/reports/score';
import { parseScoreAuthority, progressReportComplement } from '@/lib/reports/complement';
import {
    formatHostMark,
    formatHostTotalWithPercent,
    hostLearningEvidence,
    hostSchoolScoreboard,
} from '@/lib/academic/host-marks';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { allocateBalancedAcademicScores, buildConsolidatedHabits, isCorePriorityMetric, learningHabitBand, splitReportMetrics } from '@/lib/reports/clarity';
import { ReportScoreRing } from '@/components/reports/ReportScoreRing';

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
    school_section?: string | null;
    fee_label?: string | null;
    fee_amount?: string | null;
    fee_status?: string | null;
    show_payment_notice?: boolean | null;
    participation_score?: number | null;
    engagement_metrics?: any | null;
    template_id?: 'futuristic' | 'industrial' | 'executive' | string | null;
    verification_code?: string | null;
    calculation_mode?: string | null;
    calculation_snapshot?: unknown;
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

// WAEC-aligned grade scale (replaces generic A/B/C system)
function waecGrade(score: number): { code: string; label: string; remark: string; color: string } {
    const s = Math.max(0, Math.min(100, Math.round(score)));
    if (s >= 75) return { code: 'A1', label: 'DISTINCTION', remark: 'Excellent — Outstanding performance', color: '#059669' };
    if (s >= 70) return { code: 'B2', label: 'VERY GOOD', remark: 'Very Good — Above average', color: '#0891b2' };
    if (s >= 65) return { code: 'B3', label: 'GOOD', remark: 'Good — Solid understanding', color: '#4f46e5' };
    if (s >= 60) return { code: 'C4', label: 'CREDIT', remark: 'Credit — Satisfactory', color: '#0284c7' };
    if (s >= 55) return { code: 'C5', label: 'CREDIT', remark: 'Credit — Satisfactory', color: '#0284c7' };
    if (s >= 50) return { code: 'C6', label: 'CREDIT', remark: 'Credit — Minimum credit pass', color: '#0369a1' };
    if (s >= 45) return { code: 'D7', label: 'PASS', remark: 'Pass — Below average', color: '#d97706' };
    if (s >= 40) return { code: 'E8', label: 'MARGINAL', remark: 'Marginal Pass — Needs improvement', color: '#ea580c' };
    return { code: 'F9', label: 'FAIL', remark: 'Fail — Must retake', color: '#dc2626' };
}

export default function ModernReportCard({ report, orgSettings }: {
    report: ReportCardData;
    orgSettings: OrgSettings | null;
}) {
    const tid = (report.template_id || 'futuristic') as 'futuristic' | 'industrial' | 'executive';
    const isFuturistic = tid === 'futuristic';
    const isIndustrial = tid === 'industrial';
    const isExecutive = tid === 'executive';

    // ── Org defaults (mirrors ReportCard) ──────────────────────────────
    const org = {
        org_name: orgSettings?.org_name || 'Rillcod Technologies',
        org_tagline: orgSettings?.org_tagline || 'Excellence in Educational Technology',
        org_phone: orgSettings?.org_phone || brandContact.phoneShort,
        org_email: orgSettings?.org_email || brandContact.email,
        logo_url: orgSettings?.logo_url || '/logo.png',
    };

    const today = report.report_date
        ? new Date(report.report_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
        : '—';

    // ── WAEC 6-component scoring ─────────────────────────────────────────
    // Render the immutable Academic Office weighting snapshot stored with this report.
    const em = (report.engagement_metrics as any) ?? {};
    const weights = scoreWeightsFromReportMetrics(em);
    const weight = (key: keyof typeof weights) => `${scoreWeightPercent(weights, key)}%`;
    const theory = Number(report.theory_score) || 0;
    const classwork = Number(em.classwork_score) || 0;
    const practical = Number(report.practical_score) || 0;
    const assignments = Number(report.attendance_score) || 0;
    const attendance = Number(report.participation_score) || 0;
    const assessment = Number(em.assessment_score) || 0;
    const copy = progressReportComplement(parseScoreAuthority(report.engagement_metrics));
    const board = hostSchoolScoreboard(em);
    const learning = hostLearningEvidence(report);
    const derived = deriveProgressReportResult(report, weights, { academicOnly: true });
    const computed = derived.overallScore;
    const activeSet = new Set(derived.activeComponents);
    // Keep attendance visible in Habits whenever recorded, while academicOnly keeps it from diluting overall_score
    if (report.participation_score != null && Number.isFinite(Number(report.participation_score))) {
        activeSet.add('attendance');
    }
    const showOnlyActive = derived.activeComponents.length > 0 && derived.activeComponents.length < 5;
    const activeLearningRows = [
        { label: copy.classwork, value: learning.classwork, note: report.participation_grade?.trim() || null },
        { label: copy.practical, value: learning.practical, note: report.projects_grade?.trim() || null },
        { label: copy.assignments, value: learning.assignments, note: report.homework_grade?.trim() || null },
        { label: copy.attendance, value: learning.attendance, note: null },
    ].filter((row) => row.value != null || Boolean(row.note));
    const overall = board
        ? (board.total?.percent ?? 0)
        : (report.overall_score != null && Number.isFinite(Number(report.overall_score))
            ? Math.round(Number(report.overall_score))
            : computed);
    const grade = waecGrade(overall);
    const showScores = reportHasDisplayableScores(report) || !!board;
    const showCertificate = showScores && (overall >= 45 || report.has_certificate === true);
    const reportStatusLabel = report.is_published === false
        ? 'DRAFT'
        : !showScores
            ? 'PENDING'
            : overall >= 45
                ? 'CERTIFIED'
                : 'REVIEWED';
    const reportStatusGreen = report.is_published !== false && showScores && overall >= 45;

    const hasPayment = !!report.fee_status;
    const feeStyle = report.fee_status ? FEE_STATUS_STYLE[report.fee_status] : null;

    // ── Theme tokens (all hex — safe for html2canvas) ──────────────────
    const accent = isIndustrial ? '#000000' : isExecutive ? '#C5A059' : '#4f46e5';
    const accentDark = isExecutive ? '#1A1A2E' : accent;
    const accentLight = isIndustrial ? '#f5f5f5' : isExecutive ? '#FFFDF7' : '#eef2ff';
    const panelBorder = isIndustrial ? '2px solid #000000'
        : isExecutive ? '1px solid #C5A059'
            : '1px solid #e0e7ff';
    const radius = isIndustrial || isExecutive ? 0 : 16;
    const radiusSm = isIndustrial || isExecutive ? 0 : 10;
    const radiusPill = isIndustrial ? 0 : 999;

    // ── WAEC 6-component metrics (all hex-safe for html2canvas) ──────────
    const M_INDUST = '#000000';
    const M_EXEC = ['#C5A059', '#1A1A2E', '#C5A059', '#1A1A2E', '#C5A059', '#1A1A2E'];
    const M_FUT = ['#4f46e5', '#06b6d4', '#10b981', '#f97316', '#f59e0b', '#8b5cf6'];
    const allMetrics = [
        { key: 'theory' as const, label: copy.theory, weight: weight('theory'), value: theory, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[0] : M_FUT[0] },
        { key: 'classwork' as const, label: copy.classwork, weight: weight('classwork'), value: classwork, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[1] : M_FUT[1] },
        { key: 'practical' as const, label: copy.practical, weight: weight('practical'), value: practical, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[2] : M_FUT[2] },
        { key: 'assignments' as const, label: copy.assignments, weight: weight('assignments'), value: assignments, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[3] : M_FUT[3] },
        { key: 'attendance' as const, label: copy.attendance, weight: weight('attendance'), value: attendance, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[4] : M_FUT[4] },
        { key: 'assessment' as const, label: copy.assessment, weight: weight('assessment'), value: assessment, color: isIndustrial ? M_INDUST : isExecutive ? M_EXEC[5] : M_FUT[5] },
    ];
    const metrics = showOnlyActive ? allMetrics.filter((m) => activeSet.has(m.key)) : allMetrics;
    const { academic: academicMetrics, habits: habitMetrics } = splitReportMetrics(metrics);
    const consolidatedHabits = buildConsolidatedHabits({
        attendancePercent: habitMetrics[0]?.value ?? null,
        projectsNote: report.projects_grade,
        homeworkNote: report.homework_grade,
        focusNote: report.participation_grade,
    });

    return (
        <div
            id="modern-report-card"
            className={cn('relative overflow-hidden flex flex-col mx-auto text-black', isIndustrial && 'font-mono')}
            style={{
                width: '210mm', height: '297mm',
                paddingTop: '12mm', paddingLeft: '18mm', paddingRight: '18mm', paddingBottom: '10mm',
                boxSizing: 'border-box',
                // Always light paper — never inherit dashboard dark `bg-card`.
                background: isExecutive ? '#FFFDF7' : '#ffffff',
                color: '#111827',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
                fontFamily: isIndustrial ? "'Space Mono', monospace" : 'inherit',
            }}
        >
            <style dangerouslySetInnerHTML={{
                __html: `
                @import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&display=swap');
                @media print {
                    @page { size: A4; margin: 0; }
                    body { margin: 0; padding: 0; }
                    #modern-report-card {
                        margin: 0 !important;
                        width: 210mm !important;
                        height: 297mm !important;
                        padding-top: 12mm !important;
                        background: ${isExecutive ? '#FFFDF7' : '#ffffff'} !important;
                        color: #111827 !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                }
            ` }} />

            {/* ── DECORATIVE FRAMES ─────────────────────────────────────────── */}
            {isFuturistic && (
                <>
                    <div style={{ position: 'absolute', top: 0, right: 0, width: 280, height: 280, background: 'radial-gradient(circle, rgba(79,70,229,0.06) 0%, transparent 70%)', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', inset: '6mm', border: '1.5px solid rgba(79,70,229,0.15)', borderRadius: 20, pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', top: '4mm', left: '4mm', width: 26, height: 26, borderTop: '3px solid #4f46e5', borderLeft: '3px solid #4f46e5', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', bottom: '4mm', right: '4mm', width: 26, height: 26, borderBottom: '3px solid #4f46e5', borderRight: '3px solid #4f46e5', pointerEvents: 'none' }} />
                </>
            )}
            {isIndustrial && (
                <>
                    <div style={{ position: 'absolute', inset: 0, border: '12px solid #000', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', inset: '9mm', border: '1px solid rgba(0,0,0,0.1)', pointerEvents: 'none' }} />
                </>
            )}
            {isExecutive && (
                <>
                    <div style={{ position: 'absolute', inset: 0, border: '10px solid #1A1A2E', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', inset: '8mm', border: '1px solid #C5A059', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', top: '5mm', left: '5mm', width: 30, height: 30, borderTop: '3px solid #C5A059', borderLeft: '3px solid #C5A059', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', top: '5mm', right: '5mm', width: 30, height: 30, borderTop: '3px solid #C5A059', borderRight: '3px solid #C5A059', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', bottom: '5mm', left: '5mm', width: 30, height: 30, borderBottom: '3px solid #C5A059', borderLeft: '3px solid #C5A059', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', bottom: '5mm', right: '5mm', width: 30, height: 30, borderBottom: '3px solid #C5A059', borderRight: '3px solid #C5A059', pointerEvents: 'none' }} />
                </>
            )}

            {/* ── HEADER ───────────────────────────────────────────────────── */}
            <div style={{
                position: 'relative', zIndex: 10,
                display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                paddingBottom: 10, marginBottom: 8,
                borderBottom: isIndustrial ? '4px solid #000' : isExecutive ? '3px solid #C5A059' : '1px solid #e5e7eb',
            }}>
                {/* Left: logo + org */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{
                        padding: 8,
                        background: isIndustrial || isExecutive ? accentDark : '#fff',
                        border: isIndustrial || isExecutive ? 'none' : '1px solid #e5e7eb',
                        borderRadius: radiusSm,
                    }}>
                        <img
                            src={org.logo_url}
                            alt="Logo"
                            crossOrigin="anonymous"
                            style={{ width: 48, height: 48, objectFit: 'contain', filter: (isIndustrial || isExecutive) ? 'brightness(0) invert(1)' : 'none' }}
                            onError={e => { (e.target as HTMLImageElement).src = '/logo.png'; }}
                        />
                    </div>
                    <div>
                        <h1 style={{ fontSize: 20, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.04em', fontStyle: 'italic', lineHeight: 1, marginBottom: 4, color: isExecutive ? '#1A1A2E' : '#000' }}>
                            {org.org_name}
                        </h1>
                        {report.school_name ? (
                            <p style={{ fontSize: 10.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.12em', color: accent, marginBottom: 3, lineHeight: 1.2 }}>
                                {report.school_name}
                            </p>
                        ) : (
                            <p style={{ fontSize: 8.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.25em', color: accent, marginBottom: 3 }}>
                                {org.org_tagline}
                            </p>
                        )}
                        <p style={{ fontSize: 8, fontWeight: 700, color: '#475569' }}>
                            {org.org_phone}{org.org_phone && org.org_email ? ' · ' : ''}{org.org_email}
                        </p>
                    </div>
                </div>

                {/* Right: badge + ID + date + fee */}
                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
                    <div style={{ padding: '4px 14px', background: accentDark, color: '#fff', fontSize: 9, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', fontStyle: 'italic', borderRadius: radiusSm }}>
                        {copy.documentTitle}
                    </div>
                    <p style={{ fontSize: 17, fontWeight: 900, fontStyle: 'italic', letterSpacing: '-0.03em', lineHeight: 1, color: isExecutive ? '#1A1A2E' : '#000' }}>
                        {report.id?.slice(0, 8) || 'PREVIEW'}
                    </p>
                    <p style={{ fontSize: 8, fontWeight: 900, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.15em' }}>{today}</p>
                    {hasPayment && feeStyle && (
                        <span style={{ padding: '3px 10px', fontSize: 9, fontWeight: 900, letterSpacing: '0.1em', color: feeStyle.text, background: feeStyle.bg, borderRadius: radiusPill }}>
                            {feeStyle.label}
                        </span>
                    )}
                </div>
            </div>

            {/* ── MAIN CONTENT — balanced top-to-bottom A4 rhythm ───── */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, position: 'relative', zIndex: 10, minHeight: 0 }}>

                {/* ── IDENTITY GRID ──────────────────────────────────────────── */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>

                    {/* Student panel */}
                    <div style={{ background: accentLight, border: panelBorder, borderRadius: radius, padding: '10px 14px' }}>
                        <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', color: accent, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <UserCircleIcon className="w-3 h-3 shrink-0" /> Authorized Recipient
                        </p>
                        <h3 style={{ fontSize: 15, fontWeight: 900, textTransform: 'uppercase', lineHeight: 1.15, marginBottom: 8, color: isExecutive ? '#1A1A2E' : '#000' }}>
                            {report.student_name || '—'}
                        </h3>
                        {(() => {
                            const clsIdentity = resolveReportClassIdentity({
                                studentGrade: report.student_grade,
                                sectionClass: report.section_class,
                            });
                            return (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px 10px' }}>
                                    {[
                                        { l: 'Class', v: clsIdentity.classLabel },
                                        { l: clsIdentity.classLabel ? 'Section' : 'Cohort / Section', v: clsIdentity.sectionLabel },
                                        { l: 'Gender', v: report.gender ? (report.gender.charAt(0).toUpperCase() + report.gender.slice(1)) : null },
                                        {
                                            l: ['basic', 'secondary', 'unified', 'school'].includes(report.school_section ?? '') ? 'Term' : 'Duration',
                                            v: ['basic', 'secondary', 'unified', 'school'].includes(report.school_section ?? '')
                                                ? [report.report_term, report.report_period].filter(Boolean).join(' · ')
                                                : (report.course_duration || report.report_term),
                                        },
                                        { l: 'Status', v: reportStatusLabel, green: reportStatusGreen },
                                        ...(report.instructor_name ? [{ l: 'Instructor', v: report.instructor_name }] : []),
                                    ].filter(f => f.v).map(f => (
                                        <div key={f.l}>
                                            <p style={{ fontSize: 7.5, fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 2 }}>{f.l}</p>
                                            <p style={{ fontSize: 11, fontWeight: 900, fontStyle: 'italic', textTransform: 'uppercase', color: f.green ? '#059669' : (isExecutive ? '#1A1A2E' : '#111827'), lineHeight: 1.2 }}>
                                                {f.v || '—'}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            );
                        })()}
                    </div>

                    {/* Course + module panel */}
                    <div style={{ background: accentLight, border: panelBorder, borderRadius: radius, padding: '10px 14px' }}>
                        <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', color: accent, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <ShieldCheckIcon className="w-3 h-3 shrink-0" /> Operational Domain
                        </p>
                        <h3 style={{ fontSize: 15, fontWeight: 900, textTransform: 'uppercase', lineHeight: 1.15, marginBottom: 8, color: isExecutive ? '#1A1A2E' : '#000' }}>
                            {report.course_name || '—'}
                        </h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div style={{ background: isIndustrial ? '#f5f5f5' : isExecutive ? '#fff' : '#f1f5f9', border: isIndustrial ? '1px solid #000' : isExecutive ? '1px solid rgba(197,160,89,0.3)' : '1px solid #cbd5e1', borderRadius: radiusSm, padding: '5px 10px' }}>
                                <p style={{ fontSize: 7, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.15em', color: '#64748b', marginBottom: 2 }}>Current Module</p>
                                <p style={{ fontSize: 11, fontWeight: 700, color: isExecutive ? '#1A1A2E' : '#1e293b', lineHeight: 1.2 }}>{report.current_module || '—'}</p>
                            </div>
                            <div style={{ background: isIndustrial ? '#000' : isExecutive ? '#1A1A2E' : '#ede9fe', border: isIndustrial ? '1px solid #000' : isExecutive ? 'none' : '1px solid #c4b5fd', borderRadius: radiusSm, padding: '5px 10px' }}>
                                <p style={{ fontSize: 7, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.15em', color: isIndustrial ? '#ccc' : isExecutive ? '#C5A059' : '#7c3aed', marginBottom: 2 }}>Upcoming Module</p>
                                <p style={{ fontSize: 11, fontWeight: 700, color: isIndustrial ? '#fff' : isExecutive ? '#C5A059' : '#4c1d95', lineHeight: 1.2 }}>{report.next_module || '—'}</p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── ASSESSMENT MATRIX (Primary Centerpiece) ───────────────── */}
                {showScores ? (
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                            <div style={{ height: 1, flex: 1, background: isIndustrial ? '#000' : isExecutive ? '#C5A059' : '#e5e7eb' }} />
                            <p style={{ fontSize: 9, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.5em', fontStyle: 'italic', color: isIndustrial ? '#000' : isExecutive ? '#C5A059' : '#9ca3af', flexShrink: 0 }}>Assessment Matrix</p>
                            <div style={{ height: 1, flex: 1, background: isIndustrial ? '#000' : isExecutive ? '#C5A059' : '#e5e7eb' }} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '8fr 4fr', gap: 12 }}>
                            {/* Metric bars + qualifier grades */}
                            <div style={{ background: '#fff', border: isIndustrial ? '2px solid #000' : isExecutive ? '1px solid #C5A059' : '1px solid #f3f4f6', borderRadius: isIndustrial ? 0 : isExecutive ? 0 : 18, padding: '12px 14px' }}>
                                {board ? (
                                    <>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                            <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.2em', color: '#475569' }}>{copy.schoolTestsCaption}</p>
                                            <span style={{ fontSize: 7.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: board.complete ? '#047857' : '#b45309' }}>
                                                {board.complete
                                                    ? (board.papers.length === 3 ? 'Official 3-Paper Record' : `Official ${board.papers.length}-Paper Record`)
                                                    : 'Papers In Progress'}
                                            </span>
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, board.papers.length)}, 1fr)`, gap: 6, marginBottom: 8 }}>
                                            {board.papers.map((row) => {
                                                const pct = row.mark?.percent ?? null;
                                                return (
                                                    <div
                                                        key={row.kind}
                                                        style={{
                                                            background: accentLight,
                                                            border: panelBorder,
                                                            borderRadius: radiusSm,
                                                            padding: '7px 9px',
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            gap: 3,
                                                        }}
                                                    >
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                                            <span style={{ fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748b' }}>{row.label}</span>
                                                            <span style={{ fontSize: 7, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase' }}>Max {row.mark?.max ?? (row.kind === 'examination' ? 60 : 20)}</span>
                                                        </div>
                                                        <span style={{ fontSize: 17, fontWeight: 900, fontStyle: 'italic', lineHeight: 1.1, color: row.mark ? (isIndustrial ? '#000' : '#111827') : '#9ca3af', fontVariantNumeric: 'tabular-nums' }}>
                                                            {formatHostMark(row.mark)}
                                                        </span>
                                                        <div style={{ height: 4, width: '100%', background: '#e2e8f0', borderRadius: isIndustrial ? 0 : 999, overflow: 'hidden' }}>
                                                            <div style={{ height: '100%', width: `${pct ?? 0}%`, background: accent, borderRadius: isIndustrial ? 0 : 999 }} />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <div style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            padding: '6px 10px',
                                            background: isIndustrial ? '#000' : isExecutive ? '#1A1A2E' : '#eef2ff',
                                            border: isIndustrial ? '2px solid #000' : isExecutive ? '1px solid #C5A059' : '1px solid #c7d2fe',
                                            borderRadius: radiusSm,
                                        }}>
                                            <span style={{ fontSize: 8.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.14em', color: isIndustrial || isExecutive ? '#fff' : '#1e1b4b' }}>
                                                School paper total
                                            </span>
                                            <span style={{ fontSize: 15, fontWeight: 900, fontStyle: 'italic', color: isIndustrial ? '#fff' : isExecutive ? '#C5A059' : '#312e81', fontVariantNumeric: 'tabular-nums' }}>
                                                {formatHostTotalWithPercent(board.total)}
                                            </span>
                                        </div>
                                        {activeLearningRows.length > 0 && (
                                            <div style={{ marginTop: 10, padding: '8px 10px', background: isIndustrial ? '#fafafa' : '#f8fafc', border: isIndustrial ? '1.5px solid #000' : '1px solid #cbd5e1', borderRadius: radiusSm }}>
                                                <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.14em', color: '#0f172a', marginBottom: 6 }}>{copy.learningCaption}</p>
                                                <div style={{ display: 'grid', gridTemplateColumns: activeLearningRows.length === 1 ? '1fr' : '1fr 1fr', gap: '7px 10px' }}>
                                                    {activeLearningRows.map((row) => {
                                                        const band = learningHabitBand(row.value);
                                                        const metricText = row.note || band.label;
                                                        return (
                                                            <div key={row.label} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: isIndustrial ? 0 : 8, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                                                    <span style={{ fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#334155', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                                                                    {row.value != null && (
                                                                        <span style={{ fontSize: 10, fontWeight: 900, color: '#0f172a', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{row.value}%</span>
                                                                    )}
                                                                </div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                                    <span style={{ fontSize: 7, fontWeight: 800, color: band.color, background: band.bg, padding: '1.5px 6px', borderRadius: isIndustrial ? 0 : 999, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{metricText}</span>
                                                                </div>
                                                                {row.value != null && (
                                                                    <div style={{ height: 4.5, width: '100%', background: '#e2e8f0', border: isIndustrial ? '1px solid #000' : 'none', borderRadius: isIndustrial ? 0 : 999, overflow: 'hidden' }}>
                                                                        <div style={{ height: '100%', width: `${row.value}%`, background: isIndustrial ? '#000' : band.color, borderRadius: isIndustrial ? 0 : 999 }} />
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        {/* Section 1 (PRIMARY): Main Academic Performance — Actual Weighted Scores out of 100 */}
                                        <div style={{ borderBottom: isIndustrial ? '2px solid #000' : '1.5px solid #e2e8f0', paddingBottom: 5, marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <div>
                                                <span style={{ fontSize: 8.5, fontWeight: 900, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.14em' }}>Main Academic Performance</span>
                                                <span style={{ marginLeft: 6, fontSize: 7, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Actual Weighted Scores</span>
                                            </div>
                                            <span style={{ fontSize: 10, fontWeight: 900, color: accent, fontVariantNumeric: 'tabular-nums' }}>{overall} / 100</span>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                                            {allocateBalancedAcademicScores(
                                                academicMetrics.map((m) => ({
                                                    ...m,
                                                    weight: parseFloat(String(m.weight).replace(/[^0-9.]/g, '')) || 0,
                                                })),
                                                overall,
                                            ).map(({ item: m, earned, maxMarks, percent }) => {
                                                const isPriority = isCorePriorityMetric(m.key);
                                                return (
                                                    <div key={m.label}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2.5 }}>
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: isPriority ? 8.5 : 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.08em', color: isPriority ? '#0f172a' : '#475569' }}>
                                                                {m.label}
                                                                {isPriority && (
                                                                    <span style={{ fontSize: 6.5, fontWeight: 900, color: accent, background: accentLight, padding: '0.5px 4px', borderRadius: isIndustrial ? 0 : 999, letterSpacing: '0.06em' }}>CORE</span>
                                                                )}
                                                            </span>
                                                            <span style={{ fontSize: isPriority ? 12.5 : 11, fontWeight: 900, color: isIndustrial ? '#000' : m.color, fontVariantNumeric: 'tabular-nums' }}>
                                                                {earned}
                                                                <span style={{ fontSize: 9, fontWeight: 700, color: '#475569' }}> / {maxMarks}</span>
                                                            </span>
                                                        </div>
                                                        <div style={{ height: isPriority ? 7 : 4.5, width: '100%', background: isIndustrial ? '#e2e8f0' : isExecutive ? '#F5EEDB' : '#e2e8f0', border: isIndustrial ? '1px solid #000' : '1px solid #cbd5e1', borderRadius: isIndustrial ? 0 : 999, overflow: 'hidden' }}>
                                                            <div style={{ height: '100%', width: `${percent}%`, background: m.color, borderRadius: isIndustrial ? 0 : 999 }} />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Section 2 (SEPARATE): Non-Weighted Classroom Habits & Attendance */}
                                        {consolidatedHabits.length > 0 && (
                                            <div style={{ marginTop: 10, padding: '8px 10px', background: isIndustrial ? '#fafafa' : '#f8fafc', border: isIndustrial ? '1.5px solid #000' : '1px solid #e2e8f0', borderRadius: radiusSm }}>
                                                <p style={{ fontSize: 7.5, fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 6 }}>
                                                    Classroom Habits &amp; Attendance
                                                </p>
                                                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(consolidatedHabits.length, 2)}, 1fr)`, gap: 6 }}>
                                                    {consolidatedHabits.map(h => (
                                                        <div key={h.label} style={{ display: 'flex', flexDirection: 'column', gap: 3, background: '#fff', border: panelBorder, borderRadius: radiusSm, padding: '6px 8px', minWidth: 0 }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                                                <span style={{ fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#475569', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.label}</span>
                                                                <span style={{ fontSize: 10, fontWeight: 900, color: '#111827', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{h.value}</span>
                                                            </div>
                                                            {h.badge && (
                                                                <div>
                                                                    <span style={{ fontSize: 7, fontWeight: 900, color: h.color, background: h.bg, padding: '1.5px 6px', borderRadius: isIndustrial ? 0 : 999, display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.badge}</span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Visual Score Ring & Grade Card */}
                            <div style={{
                                background: isIndustrial ? '#000' : isExecutive ? '#1A1A2E' : '#4f46e5',
                                borderRadius: isIndustrial ? 0 : isExecutive ? 0 : 18,
                                padding: 14, display: 'flex', flexDirection: 'column',
                                alignItems: 'center', justifyContent: 'center', textAlign: 'center',
                                position: 'relative', overflow: 'hidden', gap: 6,
                            }}>
                                {isExecutive && <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: '#C5A059' }} />}
                                <p style={{ fontSize: 7, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.28em', color: isExecutive ? '#C5A059' : 'rgba(255,255,255,0.72)', margin: 0 }}>
                                    {board && !board.complete ? 'Result status' : copy.overallCaption}
                                </p>
                                <ReportScoreRing
                                    percent={board && !board.complete ? 0 : overall}
                                    gradeCode={board && !board.complete ? '—' : grade.code}
                                    scoreText={board ? formatHostMark(board.total) : `${overall}/100`}
                                    strokeColor={isIndustrial ? '#ffffff' : isExecutive ? '#C5A059' : '#ffffff'}
                                    trackColor={isIndustrial ? 'rgba(255,255,255,0.22)' : isExecutive ? 'rgba(197,160,89,0.25)' : 'rgba(255,255,255,0.24)'}
                                    textColor={isIndustrial ? '#ffffff' : isExecutive ? '#C5A059' : '#ffffff'}
                                    subTextColor={isExecutive ? 'rgba(197,160,89,0.85)' : 'rgba(255,255,255,0.85)'}
                                    size={112}
                                />
                                <div style={{ padding: '3px 11px', background: isIndustrial ? '#fff' : isExecutive ? '#C5A059' : '#fff', borderRadius: isIndustrial ? 0 : radiusSm }}>
                                    <span style={{ fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.18em', color: isIndustrial ? '#000' : isExecutive ? '#1A1A2E' : '#111827' }}>
                                        {board && !board.complete ? 'Awaiting all papers' : grade.label}
                                    </span>
                                </div>
                                <p style={{ fontSize: 7, fontWeight: 700, color: isExecutive ? 'rgba(197,160,89,0.7)' : 'rgba(255,255,255,0.65)', margin: 0, textAlign: 'center', lineHeight: 1.3 }}>
                                    {grade.remark}
                                </p>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div style={{
                        background: accentLight,
                        border: panelBorder,
                        borderRadius: radius,
                        padding: '16px 18px',
                        textAlign: 'center',
                    }}>
                        <p style={{ fontSize: 10, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.25em', color: '#b45309', marginBottom: 6 }}>
                            Scores pending
                        </p>
                        <p style={{ fontSize: 11, lineHeight: 1.55, color: '#78350f', fontWeight: 600 }}>
                            No class evidence was recorded for this term. Fill from class work or type scores in Write before publishing.
                        </p>
                    </div>
                )}

                {/* ── QUALITATIVE ASSESSMENT — balanced A4 fill, crisp high-contrast ink ── */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flex: 1, minHeight: 92 }}>
                    <div style={{ background: isExecutive ? '#FFFDF7' : '#ffffff', border: isIndustrial ? '2px solid #000' : isExecutive ? '1px solid #C5A059' : '1px solid #cbd5e1', borderLeft: isIndustrial ? '4px solid #000' : '4px solid #059669', borderRadius: radius, padding: '9px 12px', display: 'flex', flexDirection: 'column' }}>
                        <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.2em', color: '#065f46', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                            <SparklesIcon className="w-3 h-3 shrink-0" /> Key Strengths
                        </p>
                        <p style={{ fontSize: 10.5, lineHeight: 1.5, color: '#0f172a', fontWeight: 500, margin: 0 }}>
                            {report.key_strengths || 'The student shows steady effort, good understanding, and positive engagement during learning activities.'}
                        </p>
                    </div>
                    <div style={{ background: isExecutive ? '#FFFDF7' : '#ffffff', border: isIndustrial ? '2px solid #000' : isExecutive ? '1px solid #C5A059' : '1px solid #cbd5e1', borderLeft: isIndustrial ? '4px solid #000' : '4px solid #d97706', borderRadius: radius, padding: '9px 12px', display: 'flex', flexDirection: 'column' }}>
                        <p style={{ fontSize: 8, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.2em', color: '#9a3412', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                            <BoltIcon className="w-3 h-3 shrink-0" /> Areas for Growth
                        </p>
                        <p style={{ fontSize: 10.5, lineHeight: 1.5, color: '#0f172a', fontWeight: 500, margin: 0 }}>
                            {report.areas_for_growth || 'Regular practice, careful revision, and active participation will help the student make stronger progress.'}
                        </p>
                    </div>
                </div>

                {/* ── CERTIFICATION DECREE (conditional) ─────────────────────── */}
                {showCertificate && (
                    <div style={{
                        padding: '9px 14px',
                        background: isIndustrial ? '#fff' : isExecutive ? '#FFFDF7' : '#eef2ff',
                        border: isIndustrial ? '4px double #000' : isExecutive ? '2px solid #C5A059' : '1px solid #c7d2fe',
                        borderRadius: radius, display: 'flex', alignItems: 'center', gap: 12,
                    }}>
                        <div style={{ width: 36, height: 36, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: accentDark, borderRadius: radiusSm }}>
                            <span style={{ color: isExecutive ? '#C5A059' : '#fff', display: 'flex' }}><CheckBadgeIcon className="w-5 h-5" /></span>
                        </div>
                        <div>
                            <p style={{ fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.24em', color: isExecutive ? '#92400e' : accent, marginBottom: 3 }}>Official Certification Decree</p>
                            <p style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.45, fontStyle: 'italic', color: '#374151' }}>
                                {report.certificate_text ? (
                                    report.certificate_text
                                ) : (
                                    <>
                                        This document officially recognizes that{' '}
                                        <strong style={{ fontStyle: 'normal', color: '#111' }}>{report.student_name}</strong>{' '}
                                        has successfully satisfied the rigorous technical requirements of the{' '}
                                        <strong style={{ fontStyle: 'normal', color: isExecutive ? '#C5A059' : accent }}>{report.course_name}</strong>{' '}
                                        curriculum.
                                    </>
                                )}
                            </p>
                        </div>
                    </div>
                )}

                {/* ── COMPACT WAEC GRADE SCALE REFERENCE ─────────────────────── */}
                <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                    padding: '5px 10px',
                    background: isIndustrial ? '#fafafa' : '#f8fafc',
                    border: isIndustrial ? '1px solid #000' : '1px solid #e2e8f0',
                    borderRadius: radiusSm,
                    fontSize: 7.5,
                    fontWeight: 800,
                    color: '#334155',
                    letterSpacing: '0.03em',
                }}>
                    <span style={{ fontWeight: 900, textTransform: 'uppercase', color: '#0f172a', letterSpacing: '0.1em' }}>WAEC Scale:</span>
                    <span>A1: 75–100</span>
                    <span>B2: 70–74</span>
                    <span>B3: 65–69</span>
                    <span>C4–C6: 50–64</span>
                    <span>D7: 45–49</span>
                    <span>E8: 40–44</span>
                    <span>F9: 0–39</span>
                </div>

                {/* ── SIGNATURE & AUTHENTICATION ─────────────────────────────── */}
                <div style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: isIndustrial ? '4px solid #000' : isExecutive ? '2px solid #C5A059' : '1px solid #e5e7eb',
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 14 }}>
                        {/* Signature block — strictly ONE signatory name under the signature line */}
                        <div>
                            <p style={{ fontSize: 8, fontWeight: 900, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: 4 }}>Signatory Authority</p>
                            <img
                                src={brandContact.signatureImage}
                                alt="Signature"
                                style={{ height: 38, objectFit: 'contain', mixBlendMode: 'multiply', marginBottom: 3 }}
                            />
                            <div style={{ width: 165, height: isIndustrial ? 2 : 1.5, background: isExecutive ? '#C5A059' : '#0f172a', marginBottom: 4 }} />
                            <p style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: isExecutive ? '#1A1A2E' : '#0f172a' }}>{brandContact.signatory}</p>
                            <p style={{ fontSize: 8, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.12em' }}>{brandContact.signatoryRole}</p>
                        </div>

                        {/* Payment notice (optional) */}
                        {report.show_payment_notice && (
                            <div style={{
                                flex: 1, padding: '8px 12px',
                                background: isIndustrial ? '#fff' : isExecutive ? '#FFFDF7' : '#fffbeb',
                                border: isIndustrial ? '2px solid #000' : isExecutive ? '2px solid #C5A059' : '1.5px solid #fcd34d',
                                borderRadius: isIndustrial ? 0 : isExecutive ? 0 : 12,
                                textAlign: 'center',
                            }}>
                                <p style={{ fontSize: 8, fontWeight: 900, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: 3 }}>Next Term Fee Payment</p>
                                <p style={{ fontSize: 14, fontWeight: 900, color: '#78350f', fontStyle: 'italic', marginBottom: 2 }}>&#x20a6;{report.fee_amount || '30,000'} &middot; {brandContact.bankAccount.accountName.toUpperCase()}</p>
                                <p style={{ fontSize: 12, fontWeight: 900, color: '#78350f' }}>{brandContact.bankAccount.bankName} &middot; {brandContact.bankAccount.accountNumber}</p>
                            </div>
                        )}

                        {/* QR */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                            <div style={{ padding: 8, background: '#fff', border: isIndustrial ? '2px solid #000' : isExecutive ? '1px solid #C5A059' : '1px solid #e5e7eb', borderRadius: isIndustrial ? 0 : isExecutive ? 0 : 14 }}>
                                <HdQrCode value={`https://rillcod.com/result-check/${report.verification_code || 'preview'}?via=qr`} size={72} fgColor={isExecutive ? '#1A1A2E' : '#000'} />
                            </div>
                            <p style={{ fontSize: 7, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.4em', fontStyle: 'italic', color: accent }}>Verify Secure Hash</p>
                        </div>
                    </div>
                </div>

            </div>{/* end main content */}

            {/* ── FOOTER STRIP ─────────────────────────────────────────────── */}
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 6, display: 'flex' }}>
                {isIndustrial ? (
                    <div style={{ flex: 1, background: '#000' }} />
                ) : isExecutive ? (
                    <>
                        <div style={{ flex: 4, background: '#1A1A2E' }} />
                        <div style={{ flex: 1, background: '#C5A059' }} />
                    </>
                ) : (
                    <>
                        <div style={{ flex: 1, background: '#4f46e5' }} />
                        <div style={{ flex: 1, background: '#06b6d4' }} />
                        <div style={{ flex: 1, background: '#10b981' }} />
                        <div style={{ flex: 1, background: '#8b5cf6' }} />
                        <div style={{ flex: 1, background: '#e11d48' }} />
                    </>
                )}
            </div>
        </div>
    );
}
