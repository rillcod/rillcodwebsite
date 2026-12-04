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
import { formatHostMark, hostLearningEvidence, hostSchoolScoreboard } from '@/lib/academic/host-marks';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { buildConsolidatedHabits, learningHabitBand, splitReportMetrics } from '@/lib/reports/clarity';
import { ReportScoreRing } from '@/components/reports/ReportScoreRing';

interface PrintableReportProps {
    report: StudentReport;
    orgSettings?: OrgSettings | null;
}

// WAEC grading scale
const getWAECGrade = (score: number) => {
    const s = Math.max(0, Math.min(100, Math.round(score)));
    if (s >= 75) return { g: 'A1', label: 'DISTINCTION', color: '#059669' };
    if (s >= 70) return { g: 'B2', label: 'VERY GOOD', color: '#0891b2' };
    if (s >= 65) return { g: 'B3', label: 'GOOD', color: '#4f46e5' };
    if (s >= 60) return { g: 'C4', label: 'CREDIT', color: '#0284c7' };
    if (s >= 55) return { g: 'C5', label: 'CREDIT', color: '#0369a1' };
    if (s >= 50) return { g: 'C6', label: 'CREDIT', color: '#0369a1' };
    if (s >= 45) return { g: 'D7', label: 'PASS', color: '#d97706' };
    if (s >= 40) return { g: 'E8', label: 'MARGINAL PASS', color: '#ea580c' };
    return { g: 'F9', label: 'FAIL', color: '#dc2626' };
};

// Inline-style constants (safe for html2canvas — no oklch)
const C = {
    black: '#121212',
    accent: '#FF914D',
    white: '#ffffff',
    slate50: '#f8fafc',
    slate100: '#f1f5f9',
    slate200: '#e2e8f0',
    slate300: '#cbd5e1',
    slate400: '#94a3b8',
    slate600: '#475569',
    slate900: '#0f172a',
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
    const theory = Number(report.theory_score) || 0;
    const practical = Number(report.practical_score) || 0;
    const assignments = Number(report.attendance_score) || 0; // DB: attendance_score
    const attendance = Number(report.participation_score) || 0; // DB: participation_score
    const em = parseEngagementMetrics(report.engagement_metrics);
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
    const activeLearningRows = [
        { label: copy.assignments, value: learning.assignments },
        { label: copy.practical, value: learning.practical },
        { label: copy.classwork, value: learning.classwork },
        { label: copy.attendance, value: learning.attendance },
    ].filter((row) => row.value != null);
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
        { label: 'School', value: report.school_name || '—' },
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
            paid: { label: 'PAID', text: '#065f46', bg: '#d1fae5' },
            outstanding: { label: 'OUTSTANDING', text: '#991b1b', bg: '#fee2e2' },
            partial: { label: 'PARTIAL', text: '#92400e', bg: '#fef3c7' },
            sponsored: { label: 'SPONSORED', text: '#1e40af', bg: '#dbeafe' },
            waived: { label: 'WAIVED', text: '#5b21b6', bg: '#ede9fe' },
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
            <style dangerouslySetInnerHTML={{
                __html: `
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
                    .printable-modern h2 { font-size: 30px !important; line-height: 1.05 !important; }
                    .printable-modern h3 { font-size: 60px !important; line-height: 1 !important; }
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
                borderBottom: `4px solid ${C.black}`, paddingBottom: '16px', marginBottom: '16px',
            }}>
                <div style={{ display: 'flex', gap: '32px' }}>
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
                        <p style={{ fontSize: '10px', color: C.accent, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', marginBottom: '8px' }}>
                            {orgSettings?.org_tagline || 'Excellence in Educational Technology'}
                        </p>
                        <div style={{ display: 'flex', gap: '16px', fontSize: '10px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.2em' }}>
                            <span>ID: {report.id?.slice(0, 8) || 'PREVIEW'}</span>
                            <div style={{ width: '6px', height: '6px', background: C.slate200, borderRadius: '50%', marginTop: '6px' }} />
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
                    <p style={{ fontSize: '10px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.5em', fontStyle: 'italic' }}>Student</p>
                </div>
                <h2 style={{ fontSize: '28px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.03em', fontStyle: 'italic', borderBottom: `3px solid ${C.accent}`, paddingBottom: '6px', lineHeight: 1, color: C.black }}>
                    {report.student_name || 'Valued Learner'}
                </h2>

                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${identityFields.length > 4 ? 3 : identityFields.length}, 1fr)`, columnGap: '16px', rowGap: '8px', paddingTop: '8px' }}>
                    {identityFields.map(f => (
                        <div key={f.label}>
                            <p style={{ fontSize: '9px', fontWeight: 900, color: C.slate300, textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: '3px' }}>{f.label}</p>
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
                            <h3 style={{ fontSize: '12px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.6em', color: C.black, fontStyle: 'italic', whiteSpace: 'nowrap' }}>Performance Breakdown</h3>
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
                                                    <span style={{ fontSize: '8px', fontWeight: 900, color: C.slate600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{row.label}</span>
                                                    {pct != null && <span style={{ fontSize: '8px', fontWeight: 900, color: C.accent }}>{pct}%</span>}
                                                </div>
                                                <span style={{ fontSize: '16px', fontWeight: 900, fontStyle: 'italic', color: row.mark ? C.black : C.slate400, lineHeight: 1.1 }}>{formatHostMark(row.mark)}</span>
                                                <div style={{ height: '4px', width: '100%', background: C.slate200 }}>
                                                    <div style={{ height: '100%', width: `${pct ?? 0}%`, background: C.black }} />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.black, color: C.white, padding: '6px 10px' }}>
                                    <span style={{ fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.15em' }}>School paper total</span>
                                    <span style={{ fontSize: '16px', fontWeight: 900, fontStyle: 'italic', color: C.accent }}>
                                        {formatHostMark(board.total)}{board.complete && board.total ? ` (${board.total.percent}%)` : ''}
                                    </span>
                                </div>
                                {activeLearningRows.length > 0 && (
                                    <>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 4, gap: 8 }}>
                                            <p style={{ fontSize: '9px', fontWeight: 900, color: C.slate600, textTransform: 'uppercase', letterSpacing: '0.15em', flexShrink: 0 }}>{copy.learningCaption}</p>
                                            {copy.learningNote ? <p style={{ fontSize: '7.5px', color: C.slate400, lineHeight: 1.25, textAlign: 'right' }}>{copy.learningNote}</p> : null}
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '16px', rowGap: '8px' }}>
                                            {activeLearningRows.map((row) => {
                                                const band = learningHabitBand(row.value);
                                                return (
                                                    <div key={row.label}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2, gap: 4 }}>
                                                            <span style={{ fontSize: '8.5px', fontWeight: 900, color: C.slate600, textTransform: 'uppercase' }}>{row.label}</span>
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                                <span style={{ fontSize: '7.5px', fontWeight: 900, color: band.color, background: band.bg, padding: '1px 5px' }}>{band.label}</span>
                                                                <span style={{ fontSize: '11px', fontWeight: 900, color: C.black }}>{row.value != null ? `${row.value}%` : '—'}</span>
                                                            </span>
                                                        </div>
                                                        <div style={{ height: '5px', width: '100%', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                                                            <div style={{ height: '100%', width: `${row.value ?? 0}%`, background: band.color }} />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}
                            </>
                        ) : (
                            <>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '6px', borderBottom: `1.5px solid ${C.black}` }}>
                                    <span style={{ fontSize: '9px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.15em' }}>Academic Performance (Out of 100)</span>
                                    <span style={{ fontSize: '11px', fontWeight: 900, color: C.accent }}>{overall}/100</span>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '24px', rowGap: '10px' }}>
                                    {academicMetrics.map(m => (
                                        <div key={m.label}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '3px' }}>
                                                <span style={{ fontSize: '8.5px', fontWeight: 900, color: C.slate600, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{m.label}</span>
                                                <span style={{ fontSize: '13px', fontWeight: 900, fontStyle: 'italic', fontVariantNumeric: 'tabular-nums', color: C.black }}>{m.value}%</span>
                                            </div>
                                            <div style={{ height: '6px', width: '100%', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                                                <div style={{ height: '100%', width: `${m.value}%`, background: m.bar }} />
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {habitMetrics.length > 0 && (
                                    <div style={{ marginTop: 4, paddingTop: 7, borderTop: `1px dashed ${C.slate300}` }}>
                                        <p style={{ fontSize: '8px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.16em', marginBottom: '5px' }}>
                                            Learning Habits &amp; Attendance
                                        </p>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                            {habitMetrics.map(h => {
                                                const band = learningHabitBand(h.value);
                                                return (
                                                    <div key={h.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                                                        <span style={{ fontSize: '8.5px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{h.label}</span>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                                            <span style={{ fontSize: '8px', fontWeight: 900, color: band.color, background: band.bg, padding: '1px 6px' }}>{band.label}</span>
                                                            <span style={{ fontSize: '12px', fontWeight: 900, color: C.black }}>{h.value}%</span>
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}

                        {hasQualifierNotes && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', paddingTop: '7px', borderTop: `2px solid ${C.slate100}` }}>
                                {report.projects_grade && (
                                    <div style={{ padding: '7px 10px', background: C.slate50, borderLeft: `4px solid ${C.black}` }}>
                                        <p style={{ fontSize: '7.5px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '2px' }}>Project Note</p>
                                        <p style={{ fontSize: '11px', fontWeight: 900, color: C.black, lineHeight: 1.2 }}>{report.projects_grade}</p>
                                    </div>
                                )}
                                {report.homework_grade && (
                                    <div style={{ padding: '7px 10px', background: C.slate50, borderLeft: `4px solid ${C.accent}` }}>
                                        <p style={{ fontSize: '7.5px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '2px' }}>Homework Note</p>
                                        <p style={{ fontSize: '11px', fontWeight: 900, color: C.black, lineHeight: 1.2 }}>{report.homework_grade}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {consolidatedHabits.length > 0 && (
                        <div style={{ marginTop: 4, paddingTop: 7, borderTop: `1px dashed ${C.slate300}` }}>
                            <p style={{ fontSize: '8px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.16em', marginBottom: '5px' }}>
                                Learning Habits &amp; Attendance
                            </p>
                            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(consolidatedHabits.length, 2)}, 1fr)`, gap: '6px' }}>
                                {consolidatedHabits.map(h => (
                                    <div key={h.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                                        <span style={{ fontSize: '8px', fontWeight: 900, color: C.black, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{h.label}</span>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                            {h.badge && (
                                                <span style={{ fontSize: '7.5px', fontWeight: 900, color: h.color, background: h.bg, padding: '1px 5px' }}>{h.badge}</span>
                                            )}
                                            <span style={{ fontSize: '11px', fontWeight: 900, color: C.black }}>{h.value}</span>
                                        </span>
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
                    scoreText={board ? (board.complete && board.total ? `${board.total.percent}%` : formatHostMark(board.total)) : `${overall}%`}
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
            ) : (
            <div style={{ position: 'relative', zIndex: 10, padding: '18px 20px', marginBottom: '10px', background: C.slate50, border: `2px solid ${C.black}`, textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.3em', color: C.accent, marginBottom: '6px' }}>Scores Pending</p>
                <p style={{ fontSize: '11px', fontWeight: 700, color: C.slate600, lineHeight: 1.5 }}>
                    Assessment scores have not been finalized for this period yet.
                </p>
            </div>
            )}

            {/* Qualitative Insights */}
            <div style={{ position: 'relative', zIndex: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '6px' }}>
                <div style={{ padding: '10px 12px', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                        <div style={{ padding: '5px', background: 'rgba(255,145,77,0.1)', border: `1px solid rgba(255,145,77,0.2)`, flexShrink: 0 }}>
                            <SparklesIcon style={{ width: '14px', height: '14px', color: C.accent }} />
                        </div>
                        <h4 style={{ fontSize: '10px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.25em', color: C.black, fontStyle: 'italic' }}>Identified Strengths</h4>
                    </div>
                    <p style={{ fontSize: '11px', lineHeight: 1.5, color: C.slate600, fontWeight: 700, fontStyle: 'italic' }}>
                        {report.key_strengths || 'The student demonstrates exceptional aptitude in problem-solving and practical work.'}
                    </p>
                </div>
                <div style={{ padding: '10px 12px', background: C.slate50, border: `1px solid ${C.slate200}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                        <div style={{ padding: '5px', background: 'rgba(18,18,18,0.05)', border: `1px solid rgba(18,18,18,0.1)`, flexShrink: 0 }}>
                            <BoltIcon style={{ width: '14px', height: '14px', color: C.black }} />
                        </div>
                        <h4 style={{ fontSize: '10px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.25em', color: C.black, fontStyle: 'italic' }}>Areas for Improvement</h4>
                    </div>
                    <p style={{ fontSize: '11px', lineHeight: 1.5, color: C.slate600, fontWeight: 700, fontStyle: 'italic' }}>
                        {report.areas_for_growth || 'Focus on continued practice and revision will strengthen overall performance.'}
                    </p>
                </div>
            </div>

            {/* Certification Decree */}
            {showScores && (overall >= 45 || report.has_certificate) && (
                <div style={{ position: 'relative', zIndex: 10, marginBottom: '6px', padding: '8px 14px', background: C.white, borderTop: `3px solid ${C.black}`, borderBottom: `3px solid ${C.black}`, display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <TrophyIcon style={{ width: '30px', height: '30px', color: C.accent, flexShrink: 0 }} />
                    <div>
                        <p style={{ fontSize: '8px', fontWeight: 900, color: C.slate300, textTransform: 'uppercase', letterSpacing: '1em', marginBottom: '4px', fontStyle: 'italic' }}>Certificate of Achievement</p>
                        <p style={{ fontSize: '12px', fontWeight: 900, color: C.black, lineHeight: 1.35, fontStyle: 'italic' }}>
                            {report.certificate_text || `This document officially recognizes the mastery demonstrated by ${report.student_name} in ${report.course_name}.`}
                        </p>
                    </div>
                </div>
            )}

            {/* Signature · Payment Details · QR */}
            <div style={{ position: 'relative', zIndex: 10, marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, paddingTop: '14px', borderTop: `2px solid ${C.slate100}` }}>

                {/* Left — single signature */}
                <div style={{ flexShrink: 0, textAlign: 'center' }}>
                    <p style={{ fontSize: '8px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: 4 }}>Signatory Authority</p>
                    <img src={brandContact.signatureImage} alt="Official Signature" crossOrigin="anonymous" style={{ height: '40px', margin: '0 auto 8px', opacity: 0.85, filter: 'contrast(1.25)', mixBlendMode: 'multiply' }} />
                    <div style={{ width: '160px', height: '2.5px', background: C.black, margin: '0 auto 6px' }} />
                    <p style={{ fontSize: '12px', fontWeight: 900, color: C.black, textTransform: 'uppercase', fontStyle: 'italic' }}>{brandContact.signatory}</p>
                    <p style={{ fontSize: '9px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{brandContact.signatoryRole}</p>
                    {report.instructor_name && (
                        <p style={{ fontSize: '8px', fontWeight: 900, color: C.accent, textTransform: 'uppercase', letterSpacing: '0.12em', marginTop: 2, fontStyle: 'italic' }}>
                            {report.instructor_name}
                        </p>
                    )}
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

                {/* Right — QR */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <div style={{ padding: '12px', background: C.white, border: `1px solid ${C.slate200}` }}>
                        <HdQrCode value={`https://rillcod.com/result-check/${report.verification_code || 'preview'}?via=qr`} size={80} fgColor={C.black} />
                    </div>
                    <p style={{ fontSize: '9px', fontWeight: 900, color: C.slate400, textTransform: 'uppercase', letterSpacing: '0.4em' }}>Verify Online</p>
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
