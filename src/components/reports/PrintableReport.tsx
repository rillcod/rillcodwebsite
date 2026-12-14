// @refresh reset
'use client';

import React from 'react';
import { HdQrCode } from '@/components/qr/HdQrCode';
import {
    SparklesIcon,
    BoltIcon,
    TrophyIcon,
} from '@/lib/icons';

import { StudentReport, OrgSettings, parseEngagementMetrics } from '@/types/reports';
import { scoreWeightPercent, scoreWeightsFromReportMetrics } from '@/lib/grading-scheme';
import { deriveProgressReportResult, reportHasDisplayableScores } from '@/lib/reports/score';
import { brandContact } from '@/config/brand';
import { parseScoreAuthority, progressReportComplement } from '@/lib/reports/complement';
import { formatHostMark, formatHostTotalWithPercent, hostLearningEvidence, hostSchoolScoreboard } from '@/lib/academic/host-marks';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { allocateBalancedAcademicScores, buildConsolidatedHabits, isCorePriorityMetric, learningHabitBand, splitReportMetrics } from '@/lib/reports/clarity';
import { ReportScoreRing } from '@/components/reports/ReportScoreRing';

interface PrintableReportProps {
    report: StudentReport;
    orgSettings?: OrgSettings | null;
}

// WAEC grading scale
const getWAECGrade = (score: number) => {
    const s = Math.max(0, Math.min(100, Math.round(score)));
    if (s >= 75) return { g: 'A1', label: 'DISTINCTION',    color: '#059669' };
    if (s >= 70) return { g: 'B2', label: 'VERY GOOD',      color: '#0891b2' };
    if (s >= 65) return { g: 'B3', label: 'GOOD',           color: '#4f46e5' };
    if (s >= 60) return { g: 'C4', label: 'CREDIT',         color: '#0284c7' };
    if (s >= 55) return { g: 'C5', label: 'CREDIT',         color: '#0369a1' };
    if (s >= 50) return { g: 'C6', label: 'CREDIT',         color: '#0369a1' };
    if (s >= 45) return { g: 'D7', label: 'PASS',           color: '#d97706' };
    if (s >= 40) return { g: 'E8', label: 'MARGINAL PASS',  color: '#ea580c' };
    return              { g: 'F9', label: 'FAIL',           color: '#dc2626' };
};

// Inline-style constants (safe for html2canvas — no oklch)
const C = {
    black:     '#121212',
    accent:    '#FF914D',
    white:     '#ffffff',
    slate50:   '#f8fafc',
    slate100:  '#f1f5f9',
    slate200:  '#e2e8f0',
    slate300:  '#cbd5e1',
    slate400:  '#94a3b8',
    slate600:  '#475569',
    slate900:  '#0f172a',
};

/**
 * A dedicated component for high-fidelity A4 printing.
 * Uses 210mm × 297mm dimensions and inline hex styles for html2canvas compatibility.
 */
export default function PrintableReport({ report, orgSettings }: PrintableReportProps) {
    if (!report) return null;

    const today = report.report_date
        ? new Date(report.report_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
        : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

    // WAEC 6-component weighted score
    const theory      = Number(report.theory_score)              || 0;
    const practical   = Number(report.practical_score)           || 0;
    const assignments = Number(report.attendance_score)          || 0; // DB: attendance_score
    const attendance  = Number(report.participation_score)       || 0; // DB: participation_score
    const em = parseEngagementMetrics(report.engagement_metrics);
    const weights = scoreWeightsFromReportMetrics(em);
    const weight = (key: keyof typeof weights) => scoreWeightPercent(weights, key);
    const classwork   = Number(em.classwork_score)               || 0;
    const assessment  = Number(em.assessment_score)              || 0;
    const copy = progressReportComplement(parseScoreAuthority(em));
    const board = hostSchoolScoreboard(em);
    const learning = hostLearningEvidence(report);

    const derived = deriveProgressReportResult(report, weights, { academicOnly: true });
    const computed = derived.overallScore;
    const activeSet = new Set(derived.activeComponents);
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
    const grade = getWAECGrade(overall);
    const showScores = reportHasDisplayableScores(report) || !!board;
    const clsIdentity = resolveReportClassIdentity({
        studentGrade: report.student_grade,
        sectionClass: report.section_class,
    });
    const identityFields = [
        { label: 'Programme', value: report.course_name || '—' },
        ['basic', 'secondary', 'unified', 'school'].includes(report.school_section ?? '')
            ? { label: 'Term', value: `${report.report_term || '—'}${report.report_period ? ` · ${report.report_period}` : ''}` }
            : { label: 'Duration', value: (report.course_duration || report.report_term || '—') },
        ...(clsIdentity.classLabel ? [{ label: 'Class', value: clsIdentity.classLabel }] : []),
        ...(clsIdentity.sectionLabel || !clsIdentity.classLabel
            ? [{ label: clsIdentity.classLabel ? 'Section' : 'Class / Section', value: clsIdentity.sectionLabel || clsIdentity.rawSection || '—' }]
            : []),
        ...(report.gender ? [{ label: 'Gender', value: report.gender.charAt(0).toUpperCase() + report.gender.slice(1) }] : []),
    ];

    const allMetrics = [
        { key: 'theory' as const, label: showOnlyActive ? copy.theory : `${copy.theory} (${weight('theory')}%)`, value: theory, bar: C.black },
        { key: 'practical' as const, label: showOnlyActive ? copy.practical : `${copy.practical} (${weight('practical')}%)`, value: practical, bar: C.accent },
        { key: 'assignments' as const, label: showOnlyActive ? copy.assignments : `${copy.assignments} (${weight('assignments')}%)`, value: assignments, bar: C.black },
        { key: 'attendance' as const, label: showOnlyActive ? copy.attendance : `${copy.attendance} (${weight('attendance')}%)`, value: attendance, bar: C.accent },
        { key: 'classwork' as const, label: showOnlyActive ? copy.classwork : `${copy.classwork} (${weight('classwork')}%)`, value: classwork, bar: C.black },
        { key: 'assessment' as const, label: showOnlyActive ? copy.assessment : `${copy.assessment} (${weight('assessment')}%)`, value: assessment, bar: C.accent },
    ];
    const metrics = showOnlyActive ? allMetrics.filter((m) => activeSet.has(m.key)) : allMetrics;
    const { academic: academicMetrics, habits: habitMetrics } = splitReportMetrics(metrics);
    const consolidatedHabits = buildConsolidatedHabits({
        attendancePercent: habitMetrics[0]?.value ?? null,
        projectsNote: report.projects_grade,
        homeworkNote: report.homework_grade,
    });

    const hasPayment = report.fee_status && report.fee_status !== 'none';
    const getFeeStyle = (status: string) => {
        const styles: Record<string, { label: string; text: string; bg: string }> = {
            paid:        { label: 'PAID',        text: '#065f46', bg: '#d1fae5' },
            outstanding: { label: 'OUTSTANDING', text: '#991b1b', bg: '#fee2e2' },
            partial:     { label: 'PARTIAL',     text: '#92400e', bg: '#fef3c7' },
            sponsored:   { label: 'SPONSORED',   text: '#1e40af', bg: '#dbeafe' },
            waived:      { label: 'WAIVED',      text: '#5b21b6', bg: '#ede9fe' },
        };
        return styles[status] || null;
    };
    const feeStyle = hasPayment ? getFeeStyle(report.fee_status ?? '') : null;

    return (
        <div
            id="printable-report"
            className="printable-modern"
            style={{
                background: C.white,
                color: C.slate900,
                fontFamily: 'sans-serif',
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                padding: '14mm 16mm 12mm 16mm',
                margin: '0 auto',
                overflow: 'hidden',
                width: '210mm',
                height: '297mm',
                minHeight: '297mm',
                boxSizing: 'border-box',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
            }}
        >
            <style dangerouslySetInnerHTML={{ __html: `
                @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&display=swap');
                @media print {
                    @page { size: A4 portrait; margin: 0; }
                    html, body { margin: 0 !important; padding: 0 !important; }
                    .printable-modern {
                        box-shadow: none !important;
                        margin: 0 !important;
                        width: 210mm !important;
                        height: 297mm !important;
                        min-height: 297mm !important;
                        max-height: 297mm !important;
                        padding: 14mm 16mm 12mm 16mm !important;
                        overflow: hidden !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                        page-break-inside: avoid !important;
                    }
                    .printable-modern * {
                        box-sizing: border-box !important;
                    }
                    .printable-modern h2 { font-size: 28px !important; line-height: 1.05 !important; }
                    .no-print { display: none !important; }
                }
            ` }} />

            {/* Outer border */}
            <div style={{ position: 'absolute', inset: 0, border: `12px solid ${C.black}`, pointerEvents: 'none' }} />
            {/* Inner border */}
            <div style={{ position: 'absolute', inset: '32px', border: `1px solid ${C.slate200}`, pointerEvents: 'none' }} />

            {/* Header */}
            <div style={{
                position: 'relative', zIndex: 10,
                display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                borderBottom: `4px solid ${C.black}`, paddingBottom: '12px', marginBottom: '12px',
            }}>
                <div style={{ display: 'flex', gap: '16px' }}>
                    <div style={{ padding: '12px', background: C.black }}>
                        <img
                            src={orgSettings?.logo_url || '/logo.png'}
                            alt="Logo"
                            crossOrigin="anonymous"
                            style={{ width: '48px', height: '48px', objectFit: 'contain', filter: 'brightness(0) invert(1)' }}
                            onError={e => { (e.target as HTMLImageElement).src = '/logo.png'; }}
                        />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                        <h1 style={{ fontSize: '22px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.04em', fontStyle: 'italic', lineHeight: 1, marginBottom: '4px', color: C.black }}>
                            {orgSettings?.org_name || 'Rillcod Technologies'}
                        </h1>
                        {report.school_name ? (
                            <p style={{ fontSize: '11.5px', color: C.accent, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: '6px', lineHeight: 1.15 }}>
                                {report.school_name}
                            </p>
                        ) : (
                            <p style={{ fontSize: '10px', color: C.accent, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.26em', marginBottom: '6px' }}>
                                {orgSettings?.org_tagline || 'Excellence in Educational Technology'}
                            </p>
                        )}
                        <div style={{ display: 'flex', gap: '16px', fontSize: '9.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.16em' }}>
                            <span>ID: {report.id?.slice(0, 8) || 'PREVIEW'}</span>
                            <div style={{ width: '5px', height: '5px', background: '#94a3b8', borderRadius: '50%', marginTop: '5px' }} />
                            <span>DATE: {today}</span>
                        </div>
                    </div>
                </div>
                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '16px' }}>
                    <div style={{ padding: '10px 32px', background: C.black, color: C.white, fontSize: '12px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.4em', fontStyle: 'italic' }}>
                        {copy.documentTitle}
                    </div>
                    {hasPayment && feeStyle && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '10px 20px', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                            <span style={{ fontSize: '10px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.1em' }}>STATUS: {feeStyle.label}</span>
                            {report.fee_amount && <span style={{ fontSize: '14px', fontWeight: 900, fontStyle: 'italic', color: C.black }}>₦{report.fee_amount}</span>}
                        </div>
                    )}
                </div>
            </div>

            {/* Student Identity */}
            <div style={{ position: 'relative', zIndex: 10, marginBottom: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '5px' }}>
                    <div style={{ width: '28px', height: '3px', background: C.accent }} />
                    <p style={{ fontSize: '10px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.4em', fontStyle: 'italic' }}>Student</p>
                </div>
                <h2 style={{ fontSize: '28px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.03em', fontStyle: 'italic', borderBottom: `3px solid ${C.accent}`, paddingBottom: '6px', lineHeight: 1, color: C.black }}>
                    {report.student_name || 'Valued Learner'}
                </h2>

                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${identityFields.length > 4 ? 3 : identityFields.length}, 1fr)`, columnGap: '16px', rowGap: '8px', paddingTop: '8px' }}>
                    {identityFields.map(f => (
                        <div key={f.label}>
                            <p style={{ fontSize: '8.5px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.16em', marginBottom: '2px' }}>{f.label}</p>
                            <p style={{ fontSize: '12px', fontWeight: 900, color: C.black, textTransform: 'uppercase', fontStyle: 'italic', lineHeight: 1.2 }}>{f.value}</p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Performance Hub */}
            {showScores ? (
            <div style={{ position: 'relative', zIndex: 10, display: 'grid', gridTemplateColumns: '8fr 4fr', gap: '16px', marginBottom: '10px' }}>
                {/* Metric Bars */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        <h3 style={{ fontSize: '11.5px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.18em', color: C.black, fontStyle: 'italic', whiteSpace: 'nowrap' }}>Performance Breakdown</h3>
                        <div style={{ height: '2px', width: '100%', background: C.slate100 }} />
                    </div>

                    {board ? (
                        <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <p style={{ fontSize: '9px', fontWeight: 900, color: C.slate600, textTransform: 'uppercase', letterSpacing: '0.15em' }}>{copy.schoolTestsCaption}</p>
                                <span style={{ fontSize: '8px', fontWeight: 900, color: board.complete ? '#065f46' : '#92400e', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
                                    {board.complete
                                        ? (board.papers.length === 3 ? 'Official 3-Paper Score' : `Official ${board.papers.length}-Paper Score`)
                                        : 'Papers In Progress'}
                                </span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, board.papers.length)}, 1fr)`, gap: '8px' }}>
                                {board.papers.map((row) => {
                                    const pct = row.mark?.percent ?? null;
                                    return (
                                        <div key={row.kind} style={{ padding: '7px 9px', background: C.slate50, border: `1.5px solid ${C.black}`, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ fontSize: '8px', fontWeight: 900, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{row.label}</span>
                                                <span style={{ fontSize: '7.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Max {row.mark?.max ?? (row.kind === 'examination' ? 60 : 20)}</span>
                                            </div>
                                            <span style={{ fontSize: '16px', fontWeight: 900, fontStyle: 'italic', color: row.mark ? C.black : '#64748b', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{formatHostMark(row.mark)}</span>
                                            <div style={{ height: '5px', width: '100%', background: '#cbd5e1' }}>
                                                <div style={{ height: '100%', width: `${pct ?? 0}%`, background: C.black }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.black, color: C.white, padding: '6px 10px' }}>
                                <span style={{ fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.15em' }}>School paper total</span>
                                <span style={{ fontSize: '15px', fontWeight: 900, fontStyle: 'italic', color: C.accent, fontVariantNumeric: 'tabular-nums' }}>
                                    {formatHostTotalWithPercent(board.total)}
                                </span>
                            </div>
                            {activeLearningRows.length > 0 && (
                                <div style={{ marginTop: 8, padding: '8px 10px', background: '#f8fafc', border: '1.5px solid #cbd5e1' }}>
                                    <p style={{ fontSize: '8.5px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 6 }}>{copy.learningCaption}</p>
                                    <div style={{ display: 'grid', gridTemplateColumns: activeLearningRows.length === 1 ? '1fr' : '1fr 1fr', columnGap: '10px', rowGap: '8px' }}>
                                        {activeLearningRows.map((row) => {
                                            const band = learningHabitBand(row.value);
                                            const metricText = row.note || band.label;
                                            return (
                                                <div key={row.label} style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                                        <span style={{ fontSize: '8px', fontWeight: 900, color: '#1e293b', textTransform: 'uppercase', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                                                        {row.value != null && (
                                                            <span style={{ fontSize: '10.5px', fontWeight: 900, color: C.black, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{row.value}%</span>
                                                        )}
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center' }}>
                                                        <span style={{ fontSize: '7.5px', fontWeight: 900, color: band.color, background: band.bg, padding: '1.5px 6px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{metricText}</span>
                                                    </div>
                                                    {row.value != null && (
                                                        <div style={{ height: '5px', width: '100%', background: '#e2e8f0', border: '1px solid #cbd5e1' }}>
                                                            <div style={{ height: '100%', width: `${row.value}%`, background: band.color }} />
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '6px', borderBottom: `1.5px solid ${C.black}` }}>
                        <div>
                            <span style={{ fontSize: '9px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.14em' }}>Main Academic Performance</span>
                            <span style={{ marginLeft: '6px', fontSize: '7.5px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Actual Weighted Scores</span>
                        </div>
                        <span style={{ fontSize: '11px', fontWeight: 900, color: C.accent, fontVariantNumeric: 'tabular-nums' }}>{overall} / 100</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '24px', rowGap: '10px' }}>
                        {allocateBalancedAcademicScores(
                            academicMetrics.map((m) => ({
                                ...m,
                                weight: Number(weight(m.key)) || 0,
                            })),
                            overall,
                        ).map(({ item: m, earned, maxMarks, percent }) => {
                            const isPriority = isCorePriorityMetric(m.key);
                            return (
                                <div key={m.label}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '3px' }}>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: isPriority ? '9px' : '8px', fontWeight: 900, color: isPriority ? C.black : '#475569', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                                            {m.label.replace(/\s*\(\d+%\)$/, '')}
                                            {isPriority && (
                                                <span style={{ fontSize: '6.5px', fontWeight: 900, color: C.white, background: C.black, padding: '0.5px 4px', letterSpacing: '0.06em' }}>CORE</span>
                                            )}
                                        </span>
                                        <span style={{ fontSize: isPriority ? '13.5px' : '12px', fontWeight: 900, fontStyle: 'italic', fontVariantNumeric: 'tabular-nums', color: C.black }}>
                                            {earned} / {maxMarks}
                                        </span>
                                    </div>
                                    <div style={{ height: isPriority ? '7.5px' : '5px', width: '100%', background: '#e2e8f0', border: '1px solid #cbd5e1' }}>
                                        <div style={{ height: '100%', width: `${percent}%`, background: m.bar }} />
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {consolidatedHabits.length > 0 && (
                        <div style={{ marginTop: 8, padding: '8px 10px', background: '#f8fafc', border: '1.5px solid #cbd5e1' }}>
                            <p style={{ fontSize: '8px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: '6px' }}>
                                Classroom Habits &amp; Attendance
                            </p>
                            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(consolidatedHabits.length, 2)}, 1fr)`, gap: '6px' }}>
                                {consolidatedHabits.map(h => (
                                    <div key={h.label} style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 8px', background: '#ffffff', border: '1px solid #cbd5e1', minWidth: 0 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                            <span style={{ fontSize: '8px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.06em', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.label}</span>
                                            <span style={{ fontSize: '11px', fontWeight: 900, color: C.black, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{h.value}</span>
                                        </div>
                                        {h.badge && (
                                            <div>
                                                <span style={{ fontSize: '7.5px', fontWeight: 900, color: h.color, background: h.bg, padding: '1.5px 6px', display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.badge}</span>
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

                {/* Visual Score Ring & Grade Badge */}
                <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    textAlign: 'center', background: C.black, padding: '16px 12px', gap: '8px',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.4)', position: 'relative', overflow: 'hidden',
                }}>
                    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '4px', background: C.accent }} />
                    <p style={{ fontSize: '8.5px', fontWeight: 900, color: C.accent, textTransform: 'uppercase', letterSpacing: '0.32em', margin: 0, fontStyle: 'italic' }}>{board && !board.complete ? 'Result status' : 'WAEC Grade'}</p>
                    <ReportScoreRing
                        percent={board && !board.complete ? 0 : overall}
                        gradeCode={board && !board.complete ? '—' : grade.g}
                        scoreText={board ? formatHostMark(board.total) : `${overall}/100`}
                        strokeColor={board && !board.complete ? '#64748b' : C.accent}
                        trackColor="rgba(255,255,255,0.18)"
                        textColor={board && !board.complete ? '#94a3b8' : grade.color}
                        subTextColor="#ffffff"
                        size={112}
                    />
                    <div style={{ padding: '4px 14px', background: C.accent, color: C.black, fontSize: '9.5px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.2em' }}>
                        {board && !board.complete ? 'Awaiting all papers' : grade.label}
                    </div>
                </div>
            </div>
            ) : (
            <div style={{ position: 'relative', zIndex: 10, padding: '18px 20px', marginBottom: '10px', background: C.slate50, border: `2px solid ${C.black}`, textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', color: C.accent, marginBottom: '6px' }}>Scores Pending</p>
                <p style={{ fontSize: '11px', fontWeight: 700, color: C.slate600, lineHeight: 1.5 }}>
                    Assessment scores have not been finalized for this period yet.
                </p>
            </div>
            )}

            {/* Qualitative Insights — crisp white-paper contrast, balanced A4 fill */}
            <div style={{ position: 'relative', zIndex: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px', flex: 1, minHeight: '96px' }}>
                <div style={{ padding: '10px 12px', background: '#ffffff', border: '1px solid #cbd5e1', borderLeft: '4px solid #059669' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '5px' }}>
                        <SparklesIcon style={{ width: '13px', height: '13px', color: '#059669', flexShrink: 0 }} />
                        <h4 style={{ fontSize: '9.5px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.18em', color: '#065f46' }}>Identified Strengths</h4>
                    </div>
                    <p style={{ fontSize: '11px', lineHeight: 1.5, color: '#0f172a', fontWeight: 500 }}>
                        {report.key_strengths || 'The student demonstrates exceptional aptitude in problem-solving and practical work.'}
                    </p>
                </div>
                <div style={{ padding: '10px 12px', background: '#ffffff', border: '1px solid #cbd5e1', borderLeft: '4px solid #d97706' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '5px' }}>
                        <BoltIcon style={{ width: '13px', height: '13px', color: '#d97706', flexShrink: 0 }} />
                        <h4 style={{ fontSize: '9.5px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.18em', color: '#9a3412' }}>Areas for Improvement</h4>
                    </div>
                    <p style={{ fontSize: '11px', lineHeight: 1.5, color: '#0f172a', fontWeight: 500 }}>
                        {report.areas_for_growth || 'Focus on continued practice and revision will strengthen overall performance.'}
                    </p>
                </div>
            </div>

            {/* Certification Decree */}
            {showScores && (overall >= 45 || report.has_certificate) && (
                <div style={{ position: 'relative', zIndex: 10, marginBottom: '6px', padding: '8px 14px', background: C.white, borderTop: `3px solid ${C.black}`, borderBottom: `3px solid ${C.black}`, display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <TrophyIcon style={{ width: '30px', height: '30px', color: C.accent, flexShrink: 0 }} />
                    <div>
                        <p style={{ fontSize: '8px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.26em', marginBottom: '4px', fontStyle: 'italic' }}>Certificate of Achievement</p>
                        <p style={{ fontSize: '12px', fontWeight: 900, color: C.black, lineHeight: 1.35, fontStyle: 'italic' }}>
                            {report.certificate_text || `This document officially recognizes the mastery demonstrated by ${report.student_name} in ${report.course_name}.`}
                        </p>
                    </div>
                </div>
            )}

            {/* Compact WAEC Grade Scale Reference */}
            <div style={{
                position: 'relative',
                zIndex: 10,
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px',
                marginBottom: '8px',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                fontSize: '7.5px',
                fontWeight: 800,
                color: '#1e293b',
            }}>
                <span style={{ fontWeight: 900, textTransform: 'uppercase', color: C.black, letterSpacing: '0.1em' }}>WAEC Scale:</span>
                <span>A1: 75–100</span>
                <span>B2: 70–74</span>
                <span>B3: 65–69</span>
                <span>C4–C6: 50–64</span>
                <span>D7: 45–49</span>
                <span>E8: 40–44</span>
                <span>F9: 0–39</span>
            </div>

            {/* Signature · Payment Details · QR */}
            <div style={{ position: 'relative', zIndex: 10, marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, paddingTop: '14px', borderTop: `2px solid ${C.slate100}` }}>

                {/* Left — strictly ONE signatory name under the official signature line */}
                <div style={{ flexShrink: 0, textAlign: 'center' }}>
                    <p style={{ fontSize: '8px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: 4 }}>Signatory Authority</p>
                    <img src={brandContact.signatureImage} alt="Official Signature" crossOrigin="anonymous" style={{ height: '38px', margin: '0 auto 6px', opacity: 0.9, filter: 'contrast(1.25)', mixBlendMode: 'multiply' }} />
                    <div style={{ width: '160px', height: '2px', background: C.black, margin: '0 auto 5px' }} />
                    <p style={{ fontSize: '11.5px', fontWeight: 900, color: C.black, textTransform: 'uppercase' }}>{brandContact.signatory}</p>
                    <p style={{ fontSize: '8.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{brandContact.signatoryRole}</p>
                </div>

                {/* Centre — bank account details (conditional) */}
                {report.show_payment_notice && (
                    <div style={{ flex: 1, background: C.white, border: `2px solid ${C.black}`, padding: '10px 16px', textAlign: 'center', alignSelf: 'stretch', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                        <p style={{ fontSize: '8px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.18em' }}>School Fees Payment Account</p>
                        <p style={{ fontSize: '14px', fontWeight: 900, color: C.black, letterSpacing: '0.03em' }}>₦{report.fee_amount || '30,000'} &nbsp;&middot;&nbsp; {brandContact.bankAccount.bankName} &nbsp;&middot;&nbsp; <span style={{ fontFamily: 'monospace' }}>{brandContact.bankAccount.accountNumber}</span></p>
                        <p style={{ fontSize: '12px', fontWeight: 900, color: C.black }}>{brandContact.bankAccount.accountName.toUpperCase()}</p>
                        <p style={{ fontSize: '8px', fontWeight: 700, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Use student name as reference &nbsp;·&nbsp; Send proof to admin</p>
                    </div>
                )}

                {/* Right — QR & Instructor attribution */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                    <div style={{ padding: '10px', background: C.white, border: `1px solid ${C.slate200}` }}>
                        <HdQrCode value={`https://rillcod.com/result-check/${report.verification_code || 'preview'}?via=qr`} size={76} fgColor={C.black} />
                    </div>
                    <p style={{ fontSize: '8.5px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.32em' }}>Verify Online</p>
                    {report.instructor_name && (
                        <p style={{ fontSize: '8px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                            Instructor: {report.instructor_name}
                        </p>
                    )}
                </div>
            </div>

            {/* Footer color bar */}
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '20px', display: 'flex' }}>
                <div style={{ flex: 4, background: C.black }} />
                <div style={{ flex: 1, background: C.accent }} />
                <div style={{ flex: 0.5, background: C.slate300 }} />
            </div>
        </div>
    );
}
