// @refresh reset
'use client';

import { useState, useEffect, useRef, useMemo, useCallback, Suspense, useDeferredValue } from 'react';
import { toast } from 'sonner';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { Database } from '@/types/supabase';
import ReportCard from '@/components/reports/ReportCard';
import ModernReportCard from '@/components/reports/ModernReportCard';
import PrintableReport from '@/components/reports/PrintableReport';
import { ReportSchoolPicker } from '@/components/reports/ReportSchoolPicker';
import { MoveReportTermModal } from '@/components/reports/MoveReportTermModal';
import { generateReportPDF, ScaledReportCard, shareReportCard, printElement } from '@/lib/pdf-utils';
import {
    coverageSessionOrFilter,
    isStaleAcademicSession,
    liveAcademicSession,
    ACADEMIC_TERM_OPTIONS,
    academicSessionDrift,
    academicYearStart,
    isFutureAcademicSession,
    getCurrentTermLabel,
    getCurrentAcademicYear,
    academicYearOptions,
    recentSelectableSessions,
} from '@/lib/reports/academic-period';
import { fetchAcademicTerms } from '@/lib/reports/academic-terms';
import { getSessionBoundary, isStudentInCurrentSession } from '@/lib/academic/session-scope';
import { isTermlySchoolCalendar, canonicalizeEnrollmentType } from '@/lib/academic/enrollment-type';
import { buildGrowthRecommendations, composeGrowthRecommendations } from '@/lib/reports/growth-recommendations';
import { generatePredictiveComments, getStrengthBankSuggestions, getGrowthBankSuggestions } from '@/lib/reports/comment-warehouse';
import { reconcileCourseWithClassSection, resolveLinkedCourseForClass } from '@/lib/reports/class-course';
import {
    getModuleSuggestions,
    getMilestoneSuggestions,
    REPORT_COMMENT_LIMIT,
    limitStudentNameMentions,
    compactGrowthText,
    compactStrengthText,
    smartMilestonesForModule,
} from '@/lib/reports/builder-suggestions';
import { SINGLE_GRADES } from '@/lib/classes/naming';
import {
    ArrowLeftIcon, CheckIcon, ArrowPathIcon, ExclamationTriangleIcon,
    UserGroupIcon, DocumentTextIcon, EyeIcon, XMarkIcon,
    Cog6ToothIcon, ArrowUpTrayIcon, ArrowDownTrayIcon, ChevronDownIcon, ChevronUpIcon,
    PhotoIcon, RocketLaunchIcon, CloudArrowUpIcon, ChevronRightIcon,
    CheckCircleIcon, PrinterIcon, SparklesIcon, PlusIcon, MagnifyingGlassIcon, TrashIcon,
    ClockIcon, DocumentDuplicateIcon,
} from '@/lib/icons';
import { permanentWipePortalUserClient, wipeFailureMessage } from '@/lib/students/permanent-wipe-client';
import MobilePageHero from '@/components/mobile/MobilePageHero';
import { MOBILE_PAGE_BOTTOM, MOBILE_TOUCH_BTN } from '@/components/mobile/mobile-styles';
import { apiFetch } from '@/lib/api-fetch';

function WhatsAppIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
            <path d="M12 0C5.373 0 0 5.373 0 12c0 2.127.558 4.122 1.533 5.849L.057 23.852a.5.5 0 0 0 .611.611l6.003-1.476A11.952 11.952 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.89 0-3.663-.523-5.176-1.432l-.372-.22-3.849.946.964-3.849-.24-.381A9.953 9.953 0 0 1 2 12C2 6.478 6.478 2 12 2s10 4.478 10 10-4.478 10-10 10z" />
        </svg>
    );
}


import { cn } from '@/lib/utils';
import { computeWeightedScore, getWAECGrade } from '@/lib/grading';
import { resolveEffectiveScoreWeights, scoreWeightPercent, type PublishedGradingScheme } from '@/lib/grading-scheme';
import { fetchJsonWithTimeout, withTimeout } from '@/lib/async-timeout';
import { requiredReportRead } from '@/lib/reports/required-report-read';
import { BuilderField as Field, BuilderSection as Section, EvidenceEditorPanel, NarrativeEditorPanel, PublishControls, ScorePanelSkeleton, BuilderContextStrip } from '@/components/reports/builder/workflow-panels';
import { AutoFillEditConfirmDialog } from '@/components/reports/ResultStatusBadges';
import { formatClassRowOptionLabel, ReportSessionContextBanner } from '@/components/reports/ReportSessionContextBanner';
import { resolveSmartWorkingSession, classSessionFromTerms, sessionFromReport, liveSessionLike } from '@/lib/reports/session-scope';
import { fetchTermStudents, reportFlags, sameClassName, type TermStudent } from '@/lib/reports/term-students';
import { PastTermClassPicker, type PastTermClass } from '@/components/reports/PastTermClassPicker';
import { resolveWriteHydrateSession } from '@/lib/reports/session-workflows';
import {
    canPersistWriterSession,
    coursesForProgramme,
    parseWriterSession,
    serializeWriterSession,
    writerSessionStorageKey,
} from '@/lib/reports/writer-start';
import { LearnerReportFlowStrip, learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { automaticResultHasNoEvidence, deriveProgressReportResult, isUnsetScore, parseOptionalScore, parseScoreForDisplay, scoreFieldToFormValue } from '@/lib/reports/score';
import { scoreAuthorityFromStanding } from '@/lib/reports/complement';
import { applyHostAssessmentToReportScores, hostAssessmentMetricFields } from '@/lib/academic/taught-assessment';
import { ALL_HOST_ASSESSMENT_KINDS, emptyHostPaperExamIds, emptyHostPaperMarks, formatHostMark, formatHostTotalWithPercent, HOST_PAPER_SCALE_PRESETS, hostPaperLabel, hostPapersComplete, hostPapersFromMetrics, hostSchoolTotal, inferRecordedHostPapers, markFromEarned, mergeHostPaperExamIds, mergeHostPaperMarks, parseActiveHostPapers, pickHostPaperExamIds, SUGGESTED_HOST_PAPER_MAX, type HostAssessmentKind, type HostMark, type HostPaperExamIds, type HostPaperMarks } from '@/lib/academic/host-marks';
import { hostPaperEntryHref, hostPaperEntryLabel } from '@/lib/curriculum/href';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { buildSmartStudentRemarks } from '@/lib/reports/smart-remarks';
import { QuickClassScoreTable } from '@/components/reports/QuickClassScoreTable';
import {
    printClassMasterBroadsheet,
    printBlankClassMarkSheet,
    parseMarkSheetTextForRoster,
    type ParsedMarkSheetEntry,
} from '@/lib/reports/office-printables';
import { extractPdfText } from '@/lib/pdf/extract-text';

type StudentReport = Database['public']['Tables']['student_progress_reports']['Row'];
type PortalUser = Database['public']['Tables']['portal_users']['Row'];
type Course = Database['public']['Tables']['courses']['Row'];

// ── Types ────────────────────────────────────────────────────────────────────

interface SessionConfig {
    instructor_name: string;
    report_date: string;
    report_term: string;
    report_period: string;
    course_id: string;
    course_name: string;
    school_name: string;
    section_class: string;
    current_module: string;
    next_module: string;
    course_duration: string;
    learning_milestones: string[];
    school_id?: string;
    class_id?: string;
    term_id?: string;
    // School structure & optional payment info
    school_section: string;   // '' | 'basic' | 'secondary' | 'bootcamp' | 'online'
    fee_label: string;        // e.g. 'Coding Club Fee', 'Extra-Curricular Fee'
    fee_amount: string;       // optional numeric string, leave blank to omit
    show_payment_notice: boolean; // prints next-term Rillcod payment details on report
}

// ── Constants ─────────────────────────────────────────────────────────────────

const GRADE_OPTIONS = ['Excellent', 'Very Good', 'Good', 'Fair', 'Poor', 'Not Specified'];

// ── WAEC 6-component weights ──────────────────────────────────────────────────

// ── Activity qualifier quick-picks (curriculum-mapped, no overlap) ────────────
const CLASSWORK_PICKS = [
    'Active Learner', 'Consistently Attentive', 'Shows Initiative',
    'Improving Steadily', 'Needs Encouragement', 'Rarely Participates',
    'Asks Good Questions', 'Helps Peers', 'Easily Distracted',
];
const PROJECTS_PICKS = [
    'Strong Deliverables', 'Projects Complete',
    'Mostly Complete', 'Partially Submitted', 'Needs Improvement', 'Incomplete Labs',
    'Built & Deployed', 'Creative Solutions', 'Requires Rework',
];
const HOMEWORK_PICKS = [
    'Always Submitted', 'Consistently On-time', 'Above Average',
    'Partially Complete', 'Rarely Submitted', 'Below Expectation',
    'Improving Pattern', 'Needs Catch-up', 'Inconsistent Effort',
];

// ── Module & milestone suggestions live in @/lib/reports/builder-suggestions ──
const CLASS_PRESETS = [
    'Kindergarten',
    'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
    'JSS 1', 'JSS 2', 'JSS 3',
    'SS 1', 'SS 2', 'SS 3',
    'Cohort A', 'Cohort B', 'Cohort C',
];
// Term dropdown — calendar-ordered (First → Second → Third …), shared with the
// results switcher so ordering is consistent everywhere. (See @/lib/reports/academic-period.)
const TERM_OPTIONS = ACADEMIC_TERM_OPTIONS;

// Report contexts that follow the Nigerian school calendar (Term + Academic Year).
// Online / bootcamp are cohort-based and use Duration instead.
const SCHOOL_SECTIONS = ['basic', 'secondary', 'unified', 'school'];
const isSchoolSection = (s: string | null | undefined) => SCHOOL_SECTIONS.includes(s ?? '');

const PROFICIENCY_OPTIONS = ['beginner', 'intermediate', 'advanced'];
// Duration is for cohort-based reports (online / bootcamp); school terms live in the
// Term selector instead, so they're no longer mixed in here. An existing out-of-list
// value is preserved by the selects below.
const DURATION_OPTIONS = ['4 weeks', '6 weeks', '8 weeks', '10 weeks', '12 weeks', '3 months', '6 months', 'Full Year'];
// Academic-year choices for the Reporting Period selector — generated from today so
// they never go stale (replaces a hardcoded preset list).
const ACADEMIC_YEAR_OPTIONS = academicYearOptions();

const FINAL_CBT_STATUSES = new Set(['completed', 'passed', 'failed', 'pending_grading']);
const examMeta = (row: any) => row?.cbt_exams?.metadata && typeof row.cbt_exams.metadata === 'object' ? row.cbt_exams.metadata : {};
const examTypeOf = (row: any) => String(examMeta(row).exam_type ?? 'examination').toLowerCase();
const isScoreReadyCbt = (row: any) => row?.score != null && FINAL_CBT_STATUSES.has(String(row?.status ?? '').toLowerCase());
const cbtScopeRank = (row: any, courseId?: string | null, programId?: string | null, classId?: string | null) => {
    const exam = row?.cbt_exams;
    if (!exam) return !courseId && !programId ? 1 : 0;
    if (classId && exam.class_id === classId) return 4;
    if (courseId && exam.course_id === courseId) return 3;
    if (programId && exam.program_id === programId) return 2;
    if (!exam.course_id && !exam.program_id) return 1;
    if (!courseId && !programId) return 1;
    return 0;
};
const matchesReportExamScope = (row: any, courseId?: string | null, programId?: string | null, classId?: string | null) =>
    cbtScopeRank(row, courseId, programId, classId) > 0;
const topCbtScore = (rows: any[], kind: 'examination' | 'evaluation', courseId?: string | null, programId?: string | null, classId?: string | null) => Math.min(100, rows
    .filter(isScoreReadyCbt)
    .filter((row) => kind === 'evaluation' ? examTypeOf(row) === 'evaluation' : examTypeOf(row) !== 'evaluation')
    .filter((row) => matchesReportExamScope(row, courseId, programId, classId))
    .sort((a, b) =>
        cbtScopeRank(b, courseId, programId, classId) - cbtScopeRank(a, courseId, programId, classId)
        || Number(b.score ?? 0) - Number(a.score ?? 0)
        || new Date(b.end_time ?? 0).getTime() - new Date(a.end_time ?? 0).getTime()
    )[0]?.score ?? 0);
const assignmentPctOf = (row: any) => {
    const grade = Number(row?.grade ?? 0);
    const max = Number(row?.assignments?.max_points ?? 100) || 100;
    return Math.max(0, Math.min(100, Math.round((grade / max) * 100)));
};

const INPUT = 'w-full px-4 py-2.5 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors';

// ── Shared reporting-period selectors ──────────────────────────────────────────
// Term + Academic Year for school sections; Duration for cohort (online/bootcamp).
// Extracted so the (previously 2×) term/year and (4×) duration selects live in ONE
// place — every selector stays calendar-ordered and preserves an out-of-list value.
const PROMINENT_INPUT = INPUT + ' !text-base !font-bold !py-3';

function TermYearFields({ term, period, set, prominent = false }: {
    term: string;
    period: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    prominent?: boolean;
}) {
    const cls = prominent ? PROMINENT_INPUT : INPUT;
    const star = prominent ? ' *' : '';
    // Recomputed per render, not at module load, so a tab left open across a
    // session boundary does not keep offering yesterday's "current".
    const live = liveAcademicSession();
    const drift = academicSessionDrift(term, period, live.termLabel, live.periodLabel);
    return (
        <>
            <Field label={`Term${star}`}>
                <select value={term} onChange={e => set(s => ({ ...s, report_term: e.target.value }))} className={cls}>
                    {TERM_OPTIONS.map(t => (
                        <option key={t} value={t}>{t}{t === live.termLabel ? ' — current' : ''}</option>
                    ))}
                </select>
            </Field>
            <Field label={`Academic Year${star}`}>
                {/* Five near-identical years sat here unlabelled, and the row below
                    the right one yields the SAME term in the next session — so the
                    screen still read correctly. 76 reports were filed a year out
                    before anyone noticed. Naming the live one makes the right
                    choice visible instead of merely recoverable. */}
                <select value={period} onChange={e => set(s => ({ ...s, report_period: e.target.value }))} className={cls}>
                    {period && !ACADEMIC_YEAR_OPTIONS.includes(period) && <option value={period}>{period}</option>}
                    {ACADEMIC_YEAR_OPTIONS.map(y => (
                        <option key={y} value={y}>{y}{y === live.periodLabel ? ' — current' : ''}</option>
                    ))}
                </select>
            </Field>
            {drift === 'ahead' && (
                <p className="col-span-full text-xs font-bold text-amber-600 dark:text-amber-400">
                    ⚠️ {term} {period} has not started yet. The live session is {live.termLabel} {live.periodLabel} —
                    this report will be saved there instead.
                </p>
            )}
            {drift === 'behind' && (
                <p className="col-span-full text-xs text-muted-foreground">
                    Recording an earlier session ({term} {period}). The live session is {live.termLabel} {live.periodLabel}.
                </p>
            )}
        </>
    );
}

// Single source of truth for the "locked reporting period" UI — used both in step 1
// (editable via unlock) and read-only in the Session Settings bar. Keeps the lock
// visuals + wording in ONE place (DRY) instead of repeating the chip markup.
function ReportingPeriodLock({ term, period, set, unlocked, setUnlocked, readOnly = false }: {
    term: string;
    period: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    unlocked: boolean;
    setUnlocked: (v: boolean) => void;
    readOnly?: boolean;
}) {
    const quick = recentSelectableSessions(new Date(), 2);
    const liveItem = quick[0];
    const prevItem = quick[1];
    if (readOnly || !unlocked) {
        return (
            <div className="space-y-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-emerald-600 dark:text-emerald-400">🔒</span>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-200 font-bold">
                        Reports you save here belong to{' '}
                        <span className="underline">{term || '—'}</span>
                        {' · '}
                        <span className="underline">{period || '— set year —'}</span>.
                    </p>
                </div>
                {!readOnly && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {liveItem && (
                            <button
                                type="button"
                                onClick={() => {
                                    setUnlocked(false);
                                    set(s => ({ ...s, report_term: liveItem.termLabel, report_period: liveItem.periodLabel, term_id: '' }));
                                }}
                                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-black transition-all ${term === liveItem.termLabel && period === liveItem.periodLabel
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'border border-border bg-card text-foreground hover:bg-muted'
                                    }`}
                            >
                                Current: {liveItem.label}
                            </button>
                        )}
                        {prevItem && (
                            <button
                                type="button"
                                onClick={() => {
                                    setUnlocked(true);
                                    set(s => ({ ...s, report_term: prevItem.termLabel, report_period: prevItem.periodLabel, term_id: '' }));
                                }}
                                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-black transition-all ${term === prevItem.termLabel && period === prevItem.periodLabel
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'border border-amber-500/40 bg-amber-500/10 text-amber-900 hover:bg-amber-500/20 dark:text-amber-200'
                                    }`}
                            >
                                ← Previous: {prevItem.label}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setUnlocked(true)}
                            className="min-h-9 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                        >
                            Other term / year…
                        </button>
                    </div>
                )}
            </div>
        );
    }
    return (
        <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TermYearFields term={term} period={period} set={set} prominent />
            </div>
            <button type="button" onClick={() => setUnlocked(false)}
                className="text-[10px] font-black uppercase tracking-wider text-primary hover:opacity-80 underline underline-offset-2">
                🔒 Lock to this period
            </button>
        </>
    );
}

function DurationField({ value, set, prominent = false, placeholder = false, alsoSetTerm = false }: {
    value: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    prominent?: boolean;
    placeholder?: boolean;
    alsoSetTerm?: boolean;
}) {
    return (
        <Field label={`Duration${prominent ? ' *' : ''}`}>
            <select
                value={value}
                onChange={e => {
                    const next = e.target.value;
                    // Duration must NEVER silently replace academic session identity
                    // (Second/Third/year). Only sync when the value is itself a term label.
                    const syncTerm = alsoSetTerm && (TERM_OPTIONS as readonly string[]).includes(next);
                    set(s => ({
                        ...s,
                        course_duration: next,
                        ...(syncTerm ? { report_term: next } : {}),
                    }));
                }}
                className={prominent ? PROMINENT_INPUT : INPUT}>
                {placeholder && <option value="">— Select cohort duration —</option>}
                {value && !DURATION_OPTIONS.includes(value) && <option value={value}>{value}</option>}
                {DURATION_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
        </Field>
    );
}

function SessionModuleFields({ config, set, idPrefix, suggestions }: {
    config: SessionConfig;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    idPrefix: string;
    suggestions: { modules: string[]; next: string[] };
}) {
    const sugg = suggestions;
    const applyModule = (value: string, forceMilestones = false) => {
        const idx = sugg.modules.indexOf(value);
        const nextModule = idx >= 0 ? (sugg.next[idx] || 'Course Complete') : '';
        set(current => ({
            ...current,
            current_module: value,
            // A recognised curriculum module always controls its real successor;
            // this prevents a stale Next Module from another selection.
            ...(idx >= 0 ? { next_module: nextModule } : {}),
            ...((forceMilestones || current.learning_milestones.length === 0) && value
                ? { learning_milestones: smartMilestonesForModule(current.course_name, value, nextModule || current.next_module) }
                : {}),
        }));
    };
    const smartFill = () => {
        // Not named `module`: that is a real binding in a CommonJS scope, and
        // shadowing it can confuse the bundler at build time rather than here.
        const chosenModule = sugg.modules.includes(config.current_module)
            ? config.current_module
            : (sugg.modules[0] || config.current_module);
        if (!chosenModule) return;
        applyModule(chosenModule, true);
    };

    return (
        <>
            <Field label="Current Module">
                <input list={`${idPrefix}-cur`} value={config.current_module}
                    onChange={e => applyModule(e.target.value)}
                    className={INPUT} placeholder={sugg.modules[0] || 'Select or enter the module taught'} />
                <datalist id={`${idPrefix}-cur`}>
                    {sugg.modules.map(m => <option key={m} value={m} />)}
                </datalist>
            </Field>
            <Field label="Next Module">
                <input list={`${idPrefix}-nxt`} value={config.next_module}
                    onChange={e => set(s => ({ ...s, next_module: e.target.value }))}
                    className={INPUT} placeholder="Automatically follows the current module" />
                <datalist id={`${idPrefix}-nxt`}>
                    {sugg.next.map(m => <option key={m} value={m} />)}
                </datalist>
            </Field>
            <div className="sm:col-span-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-primary">Smart module assistant</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Uses the selected course sequence to set Current Module, Next Module, and three matching milestones together.
                        </p>
                    </div>
                    <button type="button" onClick={smartFill} disabled={sugg.modules.length === 0}
                        className="flex-shrink-0 rounded-xl bg-primary px-4 py-2 text-[10px] font-black uppercase tracking-wider text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40">
                        {config.current_module ? 'Refresh all 3 fields' : 'Smart fill all 3 fields'}
                    </button>
                </div>
                {sugg.modules.length === 0 && (
                    <p className="mt-2 text-[10px] font-semibold text-amber-600 dark:text-amber-400">No curriculum modules were found for this course. Add course curriculum or enter the fields manually.</p>
                )}
            </div>
        </>
    );
}
// Programme + Course selects (course resets when its programme changes). Was
// duplicated in the session bar and the session step form.
function ProgramCourseFields({ programs, courses, programId, setProgramId, courseId, set, prominent = false, programLocked = false, courseLocked = false }: {
    programs: { id: string; name: string }[];
    courses: Course[];
    programId: string;
    setProgramId: (v: string) => void;
    courseId: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    prominent?: boolean;
    programLocked?: boolean;
    courseLocked?: boolean;
}) {
    const star = prominent ? ' *' : '';
    const programmeCourses = coursesForProgramme(courses, programId);
    const selectedCourse = courseId ? courses.find(c => c.id === courseId) : undefined;
    // Always keep the class's resolved course selectable/visible even if its program_id
    // differs or is null, and fall back to all courses if a programme has no mapped courses yet
    // so teachers are never trapped by a disabled empty course dropdown.
    const visibleCourses = useMemo(() => {
        const base = programmeCourses.length > 0 ? [...programmeCourses] : [...courses];
        if (selectedCourse && !base.some(c => c.id === selectedCourse.id)) {
            base.unshift(selectedCourse);
        }
        return base;
    }, [programmeCourses, courses, selectedCourse]);
    const hasSelectedProgramOption = Boolean(programId && programs.some(p => p.id === programId));
    const lockProgramme = programLocked && hasSelectedProgramOption;
    const lockCourse = courseLocked && !!courseId;
    return (
        <>
            <Field label={`Programme${star}`}>
                <select
                    value={programId}
                    disabled={lockProgramme}
                    onChange={e => {
                        const pid = e.target.value;
                        setProgramId(pid);
                        // Reset course if it no longer belongs to the new programme
                        const currentCourse = courses.find(c => c.id === courseId);
                        if (currentCourse?.program_id !== pid) set(s => ({ ...s, course_id: '', course_name: '' }));
                    }}
                    className={INPUT + (lockProgramme ? ' opacity-60 bg-muted cursor-not-allowed' : '')}>
                    <option value="">Select a programme…</option>
                    {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
            </Field>
            <Field label={`Course${star}`}>
                <select
                    value={courseId}
                    disabled={lockCourse || visibleCourses.length === 0}
                    onChange={e => {
                        const cId = e.target.value;
                        const c = courses.find(x => x.id === cId);
                        if (c?.program_id && c.program_id !== programId) {
                            setProgramId(c.program_id);
                        }
                        set(s => {
                            const suggestedMilestones = getMilestoneSuggestions(c?.title || '').slice(0, 2);
                            return {
                                ...s,
                                course_id: cId,
                                course_name: c?.title ?? '',
                                learning_milestones: suggestedMilestones,
                            };
                        });
                    }}
                    className={INPUT + ((lockCourse || visibleCourses.length === 0) ? ' opacity-60 bg-muted cursor-not-allowed' : '')}>
                    <option value="">{!programId && visibleCourses.length === 0 ? '— pick a programme first —' : visibleCourses.length ? 'Select a course…' : 'No courses in this programme'}</option>
                    {visibleCourses.map(c => (
                        <option key={c.id} value={c.id}>
                            {c.title}{c.is_active === false ? ' (Inactive / historical)' : ''}
                        </option>
                    ))}
                </select>
                {lockProgramme && (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                        {lockCourse
                            ? 'Programme and course are locked to the selected class.'
                            : 'Programme comes from the selected class. Choose the course being graded here.'}
                    </p>
                )}
            </Field>
        </>
    );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ReportBuilderPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
                <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
        }>
            <ReportBuilderInner />
        </Suspense>
    );
}

function ReportBuilderInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const prefStudentId = searchParams.get('student') || searchParams.get('student_id');
    const prefClassId = searchParams.get('class') || searchParams.get('class_id');
    const prefSchoolId = searchParams.get('school_id');
    const prefTermId = searchParams.get('term') || searchParams.get('term_id');
    const prefReportId = searchParams.get('report') || searchParams.get('report_id');
    const prefReportTerm = searchParams.get('report_term');
    const prefReportPeriod = searchParams.get('report_period') || searchParams.get('period');
    const fromDesk = searchParams.get('from');
    const fromResults = fromDesk === 'results';
    const fromPrepare = fromDesk === 'prepare';

    const { profile, loading: authLoading, profileLoading } = useAuth();

    // ── Permissions ──────────────────────────────────────────────────────────
    const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';
    const isAdmin = profile?.role === 'admin';
    const canWipeStudents = isStaff;

    // ── Data ──────────────────────────────────────────────────────────────────
    const [loadedStudents, setStudents] = useState<PortalUser[]>([]);
    /** Filled only while working on a finished term: who was in which class THEN. */
    const [termStudents, setTermStudents] = useState<TermStudent[]>([]);
    const [termListLoading, setTermListLoading] = useState(false);
    const [termListError, setTermListError] = useState<string | null>(null);
    const [termListTick, setTermListTick] = useState(0);
    const [courses, setCourses] = useState<Course[]>([]);
    const [programs, setPrograms] = useState<{ id: string; name: string }[]>([]);
    const [schools, setSchools] = useState<{ id: string; name: string; programme_standing?: string }[]>([]);
    const [gradingSchemes, setGradingSchemes] = useState<PublishedGradingScheme[]>([]);
    const [sessionProgramId, setSessionProgramId] = useState('');
    const [teacherClasses, setTeacherClasses] = useState<Array<{ id: string; name: string; school_id: string | null; term_id: string | null; program_id: string | null; current_course_id: string | null; qa_grade_key?: string | null; academic_terms?: { id: string; academic_year: string; term_label: string } | null; programs?: { id: string; name: string } | null }>>([]);
    const [search, setSearch] = useState('');
    const [editSearch, setEditSearch] = useState('');
    const [classFilter, setClassFilter] = useState('');
    const [gradeFilter, setGradeFilter] = useState('');
    const [overrideFilters, setOverrideFilters] = useState(false);
    // Report-coverage filter for the picker: who already has a report for THIS period vs who doesn't.
    const [pickReportFilter, setPickReportFilter] = useState<'all' | 'has' | 'draft' | 'none'>('all');
    const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
    const [draftedIds, setDraftedIds] = useState<Set<string>>(new Set());
    const [enrolledClassStudentIds, setEnrolledClassStudentIds] = useState<Set<string>>(new Set());
    const [resumedSession, setResumedSession] = useState(false);
    const [hydratedProfileId, setHydratedProfileId] = useState<string | null>(null);
    const [storageWarning, setStorageWarning] = useState<string | null>(null);
    const [showHiddenStudents, setShowHiddenStudents] = useState(false);
    const [currentSessionOnly, setCurrentSessionOnly] = useState(true);
    const sessionBoundary = useMemo(() => getSessionBoundary(), []);
    const [wipingStudentId, setWipingStudentId] = useState<string | null>(null);

    // ── Flow: session setup → continuous grade workspace (no wizard steps) ──
    const [step, setStep] = useState<'session' | 'pick' | 'edit'>('session');
    const [sessionDone, setSessionDone] = useState(false); // true once user clicks "Start Grading"
    /** When true, skip auto-picking a student (user chose "All students" roster). */
    const skipAutoPickRef = useRef(false);

    // ── Session config (shared for all students in this grading session) ──────
    const [sessionConfig, setSessionConfig] = useState<SessionConfig>(() => {
        const live = liveSessionLike();
        return {
            instructor_name: '',
            report_date: '',
            report_term: live.term ?? getCurrentTermLabel(),
            report_period: live.period ?? getCurrentAcademicYear(),
            course_id: '',
            course_name: '',
            school_name: '',
            section_class: '',
            current_module: '',
            next_module: '',
            course_duration: 'Termly',
            learning_milestones: [],
            school_section: 'school',
            fee_label: '',
            fee_amount: '',
            show_payment_notice: false,
        };
    });
    const [sessionExpanded, setSessionExpanded] = useState(true); // collapsed after "Start Grading"
    // Term & Academic Year default (locked) to the current period — matching the Results page lock.
    // Teachers only unlock this when deliberately building for a past/other term.
    const [periodUnlocked, setPeriodUnlocked] = useState(false);
    const [courseConfirmationKey, setCourseConfirmationKey] = useState('');
    const currentCourseConfirmationKey = sessionConfig.course_id
        ? [sessionConfig.school_id || '', sessionConfig.class_id || 'cohort', sessionProgramId, sessionConfig.course_id].join(':')
        : '';
    const courseConfirmed = !!currentCourseConfirmationKey && courseConfirmationKey === currentCourseConfirmationKey;
    // ── Per-student state ─────────────────────────────────────────────────────
    const [selectedStudent, setSelectedStudent] = useState<PortalUser | null>(null);
    const [existingReport, setExistingReport] = useState<StudentReport | null>(null);
    const [currentStudentIdx, setCurrentStudentIdx] = useState(-1);
    // Explicit identity edit — grade (separate from class) + a deliberate "save to profile"
    // so a corrected name/grade sticks system-wide (portal, records, login).
    const [profileGrade, setProfileGrade] = useState('');
    const [savingProfile, setSavingProfile] = useState(false);

    const [form, setForm] = useState({
        student_name: '',
        section_class: '',
        gender: '' as '' | 'male' | 'female',
        // ── WAEC 6-component scores ──────────────────────────────────────────
        theory_score: '',   // Theory/Written    20%
        classwork_score: '',   // Classwork evidence (stored in engagement_metrics)
        practical_score: '',   // Practical/Projects 25%
        attendance_score: '',   // Assignments       20%  (DB: attendance_score)
        participation_score: '',   // Attendance        10%  (DB: participation_score)
        assessment_score: '',   // Mid-term evidence (stored in engagement_metrics)
        // ── Qualitative ─────────────────────────────────────────────────────
        participation_grade: '',   // Classwork qualifier comment
        projects_grade: '',        // Practical/Projects qualifier comment
        homework_grade: '',        // Assignments qualifier comment
        proficiency_level: 'intermediate',
        key_strengths: '',
        areas_for_growth: '',
        is_published: false,
        photo_url: '',
        fee_status: '' as '' | 'paid' | 'outstanding' | 'partial' | 'sponsored' | 'waived',
        student_current_module: '',
        student_next_module: '',
        show_payment_notice: false,
    });

    // ── UI state ──────────────────────────────────────────────────────────────
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [generating, setGenerating] = useState<string | null>(null);
    const [generatingAll, setGeneratingAll] = useState(false);
    const [fetchingStats, setFetchingStats] = useState(false);
    const [studentStats, setStudentStats] = useState({
        attendance: 0, totalSessions: 0,
        assignments: 0, totalAssignments: 0,
        cbtScore: 0,
        assignmentAvg: 0,
        evalScore: 0,
        assignmentPct: 0,
        projects: 0,
        pendingCbt: 0,
        pendingCbtSessionId: null as string | null,
        pendingCbtExamId: null as string | null,
        pendingCbtTitle: null as string | null,
        firstTest: null as number | null,
        secondTest: null as number | null,
        examination: null as number | null,
        hostTotal: null as number | null,
        hostPapers: emptyHostPaperMarks() as HostPaperMarks,
        hostTotalMark: null as HostMark | null,
        hostPaperExamIds: emptyHostPaperExamIds() as HostPaperExamIds,
    });
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // null = no issue | 'published' = already published this term | 'cross-session' = loaded from different course
    // | 'new-term' = no report for the current term yet; a prior-term report exists (a fresh report will be created)
    const [duplicateWarning, setDuplicateWarning] = useState<null | 'published' | 'cross-session' | 'new-term'>(null);
    const [duplicateDetail, setDuplicateDetail] = useState<string>('');
    const [courseSyncNotice, setCourseSyncNotice] = useState<string | null>(null);

    // Auto-clear success after 4 seconds
    const setSuccessMsg = (msg: string) => {
        setSuccess(msg);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => setSuccess(''), 4000);
    };

    const removeStudentLocally = (userId: string) => {
        setStudents(prev => prev.filter(s => s.id !== userId));
        sessionStudents.current = sessionStudents.current.filter(s => s.id !== userId);
        if (selectedStudent?.id === userId) {
            setSelectedStudent(null);
            setExistingReport(null);
            skipAutoPickRef.current = true;
            setStep('pick');
            setCurrentStudentIdx(-1);
        }
    };

    const wipeStudentFromBuilder = async (student: PortalUser, confirmDestroy = false) => {
        if (!canWipeStudents || !student?.id) return;
        const name = student.full_name ?? student.email ?? 'Student';
        setWipingStudentId(student.id);
        try {
            const result = await permanentWipePortalUserClient(student.id, name, confirmDestroy);
            const failure = wipeFailureMessage(result);
            if (failure) {
                setError(failure);
                return;
            }
            if (!result.ok) return;
            removeStudentLocally(student.id);
            setSuccessMsg(`${name} permanently wiped — auth login and all records removed`);
        } finally {
            setWipingStudentId(null);
        }
    };
    // Keep the grade editor in sync with whichever student is loaded.
    useEffect(() => { setProfileGrade(((selectedStudent as any)?.grade as string) ?? ''); }, [selectedStudent?.id]);

    // Deliberate save of the child's name + grade to their root profile — sticks system-wide
    // (portal_users source of truth, students shadow, and auth). Distinct from the passive
    // fill-only guard on report save, because this is an explicit teacher action.
    const saveStudentProfile = async () => {
        if (!selectedStudent) return;
        const idStr = String(selectedStudent.id ?? '');
        if (idStr.startsWith('manual-') || idStr.startsWith('students-')) {
            setError('Only portal students can be edited here.');
            return;
        }
        const full_name = form.student_name.trim();
        if (!full_name) { setError('Name cannot be empty.'); return; }
        setSavingProfile(true);
        try {
            const editingPastSession = isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period);
            const res = await apiFetch(`/api/portal-users/${selectedStudent.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                // Protect current-session class/grade when editing a historical term's report!
                body: JSON.stringify(
                    editingPastSession
                        ? { full_name }
                        : { full_name, grade: profileGrade || null },
                ),
            });
            const j = await res.json();
            if (!res.ok) throw new Error(j.error ?? 'Failed to update student');
            const savedName = j.data?.full_name ?? full_name;
            const savedGrade = j.data?.grade ?? (profileGrade || null);
            (selectedStudent as any).full_name = savedName;
            (selectedStudent as any).grade = savedGrade;
            setForm(f => ({ ...f, student_name: savedName }));
            setProfileGrade(savedGrade ?? '');
            setStudents(prev => prev.map((s: any) => s.id === selectedStudent.id ? { ...s, full_name: savedName, grade: savedGrade } : s));
            setSuccessMsg('Student name & grade updated everywhere.');
        } catch (e: any) {
            setError(e.message ?? 'Failed to update student');
        } finally {
            setSavingProfile(false);
        }
    };

    const [showPreview, setShowPreview] = useState(false);
    const [hasPreviewedCurrentReport, setHasPreviewedCurrentReport] = useState(false);
    const [livePreviewOpen, setLivePreviewOpen] = useState(false);
    const livePreviewRef = useRef<HTMLDivElement>(null);
    const classProgressRef = useRef<HTMLDivElement>(null);
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    const [isSharingPdf, setIsSharingPdf] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [milestoneInput, setMilestoneInput] = useState('');
    const [showMilestoneSuggestions, setShowMilestoneSuggestions] = useState(false);
    const [forceCertificate, setForceCertificate] = useState(false);
    const [reportStyle, setReportStyle] = useState<'standard' | 'modern' | 'printable'>('modern');
    const [modernTemplateId, setModernTemplateId] = useState<'industrial' | 'executive' | 'futuristic'>('industrial');
    const [previewScale, setPreviewScale] = useState(0.85);
    const previewContainerRef = useRef<HTMLDivElement>(null);
    const pdfRef = useRef<HTMLDivElement>(null);

    // ── Dirty tracking ────────────────────────────────────────────────────────
    const snapForm = useRef<typeof form | null>(null);   // snapshot of form at last student load
    const emptyReportForm = useRef({ ...form });
    const isHydrating = useRef(false);                   // true while selectStudent is loading form
    const openingReport = useRef(false);
    const selectionVersion = useRef(0);
    const [openingStudentName, setOpeningStudentName] = useState<string | null>(null);
    const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const autoFillEditConfirmedRef = useRef<string | null>(null);
    const pendingScoreEditRef = useRef<(() => void) | null>(null);
    const [autoFillEditPromptOpen, setAutoFillEditPromptOpen] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    // Ref mirror of filteredStudents — avoids forward-reference TDZ in keyboard useEffect
    const filteredStudentsRef = useRef<PortalUser[]>([]);

    // ── Per-student module suggestion (derived from student's previous report) ──
    const [suggestedModule, setSuggestedModule] = useState<{ current: string; next: string } | null>(null);

    // ── Student Historical Reports (for seamless UX across terms & sessions) ──
    const [studentHistoryReports, setStudentHistoryReports] = useState<StudentReport[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [viewingHistoryReport, setViewingHistoryReport] = useState<StudentReport | null>(null);
    const [showHistoryPanel, setShowHistoryPanel] = useState(false);
    const [recentReports, setRecentReports] = useState<StudentReport[]>([]);

    // ── Refs for restoring session after data load ────────────────────────────
    const pendingRestoreStudentId = useRef<string | null>(null);
    const pendingRestoreStudentIdx = useRef<number>(-1);
    // Frozen nav list — captured when teacher first picks a student in a session;
    // prevents filteredStudents recomputation from breaking Prev/Next navigation.
    const sessionStudents = useRef<PortalUser[]>([]);

    const [branding, setBranding] = useState({
        org_name: '', org_tagline: '', org_address: '',
        org_phone: '', org_email: '', org_website: '', logo_url: '',
    });

    // ── Local Grade Helper (WAEC-aligned so Builder strip, history & AI match saved reports) ──
    const reportGrade = (score: number) => {
        const w = getWAECGrade(score);
        return { g: w.code, label: w.label };
    };

    // ── Restore session config from localStorage + init date ──────────────────
    useEffect(() => {
        if (typeof window === 'undefined' || !profile?.id) return;
        const storageKey = writerSessionStorageKey(profile.id);
        const parsed = parseWriterSession(localStorage.getItem(storageKey));
        if (!parsed.ok) {
            setStorageWarning(parsed.warning || 'Your previous position in the report writer could not be restored. Server-saved report drafts are unchanged.');
        } else if (parsed.snapshot) {
            const { _step, _sessionDone, _selectedStudentId, _currentStudentIdx, _courseConfirmationKey, _periodUnlocked, _programId } = parsed.snapshot;
            setCourseConfirmationKey(typeof _courseConfirmationKey === 'string' ? _courseConfirmationKey : '');
            if (typeof _programId === 'string' && _programId) setSessionProgramId(_programId);
            setSessionConfig(s => ({ ...s, ...parsed.config } as SessionConfig));
            if (_periodUnlocked) setPeriodUnlocked(true);

            // If a specific student, class, or report was requested via URL, do not restore stale session state
            if (!prefStudentId && !prefClassId && !prefReportId) {
                if (_step && _step !== 'session') {
                    setResumedSession(true);
                    setStep(_step as any);
                    if (_sessionDone) setSessionDone(true);
                }
                if (_selectedStudentId) {
                    pendingRestoreStudentId.current = String(_selectedStudentId);
                    pendingRestoreStudentIdx.current = typeof _currentStudentIdx === 'number' ? _currentStudentIdx : -1;
                }
            }
        }
        // Default the academic session (Sept–Aug Nigerian calendar) and the current
        // term when none is set, so school reports always carry a session/term and a
        // new year never collides with the previous one's same-named term.
        if (prefReportId || prefReportTerm || prefReportPeriod) {
            setPeriodUnlocked(true);
        }
        setSessionConfig(s => {
            const live = liveAcademicSession();
            // Opening a specific prior report must keep that identity. Rolling it to
            // live was why Edit/Open landed on a blank current-term form.
            if (prefReportId || prefReportTerm || prefReportPeriod) {
                return {
                    ...s,
                    report_date: s.report_date || new Date().toISOString().split('T')[0],
                    report_term: prefReportTerm || s.report_term || live.termLabel,
                    report_period: prefReportPeriod || s.report_period || live.periodLabel,
                };
            }
            // Locked period = "follow current". Roll only when saved identity is BEHIND live
            // (Second→Third same year, or prior year). Future / next-year First is untouched.
            // Deliberate backfill (period unlocked) must survive a browser refresh.
            const savedUnlocked = Boolean(parseWriterSession(localStorage.getItem(writerSessionStorageKey(profile.id))).snapshot?._periodUnlocked);
            const stale = !savedUnlocked && isStaleAcademicSession(s.report_term, s.report_period, live.termLabel, live.periodLabel);
            return {
                ...s,
                report_date: new Date().toISOString().split('T')[0],
                report_period: stale ? live.periodLabel : (s.report_period || live.periodLabel),
                report_term: stale ? live.termLabel : (s.report_term || live.termLabel),
            };
        });
        setHydratedProfileId(profile.id);
    }, [profile?.id, prefStudentId, prefReportId, prefReportTerm, prefReportPeriod]);



    const [dynamicSuggestions, setDynamicSuggestions] = useState<{ modules: string[]; next: string[] } | null>(null);

    const getSuggestionsForCourse = () => {
        if (dynamicSuggestions) return dynamicSuggestions;
        return getModuleSuggestions(sessionConfig.course_name);
    };

    // Dynamically fetch and sequence course modules from curricula/lessons
    useEffect(() => {
        const courseId = sessionConfig.course_id;
        if (!courseId) {
            setDynamicSuggestions(null);
            return;
        }

        let cancelled = false;
        async function fetchDynamicSuggestions() {
            try {
                const res = await fetch(`/api/curricula?course_id=${courseId}`);
                if (!res.ok) throw new Error('Failed to fetch curricula');
                const json = await res.json();
                if (cancelled) return;

                const list = json.data || [];
                const topicsSet = new Set<string>();
                list.forEach((curriculum: any) => {
                    const terms = curriculum.content?.terms || [];
                    terms.forEach((term: any) => {
                        const weeks = term.weeks || [];
                        weeks.forEach((week: any) => {
                            if (week.topic && typeof week.topic === 'string') {
                                topicsSet.add(week.topic.trim());
                            }
                        });
                    });
                });

                const uniqueTopics = Array.from(topicsSet);
                if (uniqueTopics.length > 0) {
                    const modules = uniqueTopics;
                    const next = modules.slice(1);
                    next.push('Course Complete');
                    setDynamicSuggestions({ modules, next });
                    return;
                }
            } catch (err) {
                console.error('Failed to fetch dynamic module suggestions:', err);
            }

            try {
                const res = await fetch(`/api/lessons?course_id=${courseId}`);
                if (!res.ok) throw new Error('Failed to fetch lessons');
                const json = await res.json();
                if (cancelled) return;

                const list = json.data || [];
                const topicsSet = new Set<string>();
                const sortedLessons = list.sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                sortedLessons.forEach((lesson: any) => {
                    if (lesson.title && typeof lesson.title === 'string') {
                        topicsSet.add(lesson.title.trim());
                    }
                });

                const uniqueTopics = Array.from(topicsSet);
                if (uniqueTopics.length > 0) {
                    const modules = uniqueTopics;
                    const next = modules.slice(1);
                    next.push('Course Complete');
                    setDynamicSuggestions({ modules, next });
                    return;
                }
            } catch (err) {
                console.error('Failed to fetch dynamic lesson suggestions:', err);
            }

            if (!cancelled) {
                setDynamicSuggestions(null);
            }
        }

        fetchDynamicSuggestions();
        return () => { cancelled = true; };
    }, [sessionConfig.course_id]);

    // ── Dynamic preview scale based on container width ────────────────────────
    useEffect(() => {
        if (!showPreview) return;
        const A4_PX = 794;
        function updateScale() {
            const el = previewContainerRef.current;
            if (!el) return;
            const availW = el.clientWidth - 32;
            setPreviewScale(Math.min(0.85, availW / A4_PX));
        }
        const timer = setTimeout(updateScale, 50); // wait for mount
        const obs = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(updateScale) : null;
        if (obs && previewContainerRef.current) obs.observe(previewContainerRef.current);
        return () => { clearTimeout(timer); obs?.disconnect(); };
    }, [showPreview]);

    // ── Dirty: compare current form to snapshot captured at student load ────────
    useEffect(() => {
        if (isHydrating.current || !snapForm.current) return;
        const dirty = JSON.stringify(form) !== JSON.stringify(snapForm.current);
        setIsDirty(dirty);
        if (dirty) setHasPreviewedCurrentReport(false);
    }, [form]);

    // ── Auto-save after 8 s of inactivity when changes are pending ───────────
    useEffect(() => {
        if (step !== 'edit' || !sessionDone || !isDirty || !selectedStudent || saving || publishing) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(() => { void handleSave(false); }, 8000);
        return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
    }, [form, isDirty, step, sessionDone, selectedStudent?.id, saving, publishing]); // eslint-disable-line

    // Protect pending report work during browser refresh and Android hardware Back.
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || !isDirty) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        const handleNativeBack = (event: Event) => {
            if (event.defaultPrevented || showPreview || showSettings || saving || publishing) return;
            event.preventDefault();
            void (async () => {
                const saved = await handleSave(false);
                if (saved) window.history.back();
            })();
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        window.addEventListener('rillcod:native-back', handleNativeBack);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            window.removeEventListener('rillcod:native-back', handleNativeBack);
        };
    }, [step, selectedStudent?.id, isDirty, showPreview, showSettings, saving, publishing]); // eslint-disable-line
    // ── Keyboard navigation: ← / → when no input is focused ─────────────────
    const keyboardNavigationBusy = useRef(false);
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent) return;
        const handler = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement).tagName;
            if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag) || (e.target as HTMLElement).isContentEditable) return;
            if (showPreview || showSettings || saving || publishing || keyboardNavigationBusy.current || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
            const navList = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudentsRef.current;
            if (e.key === 'ArrowRight' && currentStudentIdx < navList.length - 1) {
                e.preventDefault();
                keyboardNavigationBusy.current = true;
                (async () => {
                    try {
                        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                        await selectStudent(navList[currentStudentIdx + 1] as PortalUser, currentStudentIdx + 1);
                    } finally { keyboardNavigationBusy.current = false; }
                })();
            }
            if (e.key === 'ArrowLeft' && currentStudentIdx > 0) {
                e.preventDefault();
                keyboardNavigationBusy.current = true;
                (async () => {
                    try {
                        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                        await selectStudent(navList[currentStudentIdx - 1] as PortalUser, currentStudentIdx - 1);
                    } finally { keyboardNavigationBusy.current = false; }
                })();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [step, selectedStudent, currentStudentIdx, isDirty, showPreview, showSettings, saving, publishing]); // eslint-disable-line

    // ── Persist session config + navigation state to localStorage ────────────
    useEffect(() => {
        if (typeof window === 'undefined' || !canPersistWriterSession(hydratedProfileId, profile?.id)) return;
        try {
            localStorage.setItem(writerSessionStorageKey(profile!.id), serializeWriterSession({
                ...sessionConfig,
                _step: step,
                _sessionDone: sessionDone,
                _selectedStudentId: selectedStudent?.id ?? null,
                _currentStudentIdx: currentStudentIdx,
                _courseConfirmationKey: courseConfirmationKey,
                _periodUnlocked: periodUnlocked,
                _programId: sessionProgramId,
            }));
        } catch {
            setStorageWarning('This browser could not remember your current place. Save the report draft before leaving this page.');
        }
    }, [sessionConfig, step, sessionDone, selectedStudent?.id, currentStudentIdx, courseConfirmationKey, periodUnlocked, sessionProgramId, profile?.id, hydratedProfileId]);

    useEffect(() => {
        if (sessionProgramId || !sessionConfig.course_id || courses.length === 0) return;
        const linked = courses.find((course) => course.id === sessionConfig.course_id);
        if (linked?.program_id) setSessionProgramId(linked.program_id);
    }, [courses, sessionConfig.course_id, sessionProgramId]);

    useEffect(() => {
        if (!sessionDone || !sessionConfig.class_id || teacherClasses.length === 0) return;
        if (teacherClasses.some((row) => row.id === sessionConfig.class_id)) return;
        // A finished term may point at a class that has since been closed or handed over.
        if (isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period)) return;
        setSessionDone(false);
        setStep('session');
        setSelectedStudent(null);
        setExistingReport(null);
    }, [sessionDone, sessionConfig.class_id, sessionConfig.report_term, sessionConfig.report_period, teacherClasses]);

    const isPastBuilderSession = isStaleAcademicSession(
        sessionConfig.report_term,
        sessionConfig.report_period,
    );
    useEffect(() => {
        setTermListError(null);
        if (!isPastBuilderSession || !profile?.id || !sessionConfig.report_term || !sessionConfig.report_period) {
            setTermStudents([]);
            setTermListLoading(false);
            return;
        }
        const controller = new AbortController();
        setTermStudents([]);
        setTermListLoading(true);
        fetchTermStudents(
            { term: sessionConfig.report_term, period: sessionConfig.report_period },
            { includeRoster: true, signal: controller.signal },
        )
            .then((rows) => { if (!controller.signal.aborted) setTermStudents(rows); })
            .catch((cause) => { if (!controller.signal.aborted) setTermListError(cause?.message || 'The class list for this term could not be loaded.'); })
            .finally(() => { if (!controller.signal.aborted) setTermListLoading(false); });
        return () => controller.abort();
    }, [isPastBuilderSession, profile?.id, sessionConfig.report_term, sessionConfig.report_period, termListTick]);

    /**
     * In a finished term every learner is shown with the class, grade and school
     * they had then. Today's class is kept beside it so they can be found by either.
     */
    const students = useMemo<PortalUser[]>(() => {
        if (termStudents.length === 0) return loadedStudents;
        const byId = new Map(termStudents.map((s) => [s.id, s]));
        const place = (row: any, then: TermStudent) => ({
            ...row,
            class_id: then.placement.class_id,
            section_class: then.placement.class_name,
            grade: then.placement.grade || row.grade,
            grade_level: then.placement.grade || row.grade_level,
            school_id: then.placement.school_id ?? row.school_id,
            school_name: then.placement.school_name || row.school_name,
            _now_class_id: then.class_id,
            _moved_to: then.moved_to,
            _term_drafts: reportFlags(then.reports).drafts,
        });
        const known = new Set(loadedStudents.map((s) => s.id));
        const rows = loadedStudents.map((s) => { const then = byId.get(s.id); return then ? place(s, then) : s; });
        for (const s of termStudents) if (!known.has(s.id)) rows.push(place({ ...s, _source: 'portal' }, s));
        return rows as PortalUser[];
    }, [loadedStudents, termStudents]);

    const hasBootstrappedRef = useRef(false);

    // ── Load students, courses, branding ─────────────────────────────────────
    useEffect(() => {
        if (authLoading) return;
        if (!profile) {
            // Clear state if not authenticated
            setStudents([]);
            setCourses([]);
            setSchools([]);
            return;
        }

        const db = createClient();

        async function loadData() {
            // Only show full-page loading skeleton on first mount; subsequent re-syncs run silently in background
            if (!hasBootstrappedRef.current) setLoading(true);
            try {
                const isTeacher = profile?.role === 'teacher';
                const [
                    schJson,
                    portalJson,
                    progJson,
                    coursesJson,
                    classesJson,
                    schemesJson,
                    brandingRes,
                ] = await Promise.all([
                    fetchJsonWithTimeout('/api/schools', { data: [] }, 'schools'),
                    // No limit — API pages past PostgREST’s 1000-row cap so full school rosters load.
                    fetchJsonWithTimeout(
                        `/api/portal-users?role=student&scoped=true${showHiddenStudents ? '&include_deleted=true' : ''}`,
                        { data: [] },
                        'portal students',
                    ),
                    // Include inactive/historical programmes so classes tied to older programmes still display in the selector.
                    fetchJsonWithTimeout('/api/programs', { data: [] }, 'programs'),
                    // Staff report entry must also support historical/inactive courses.
                    // Restricting this lookup to published courses made a class's saved
                    // course disappear and left the selector disabled.
                    fetchJsonWithTimeout('/api/courses?limit=1000', { data: [] }, 'courses'),
                    fetchJsonWithTimeout(isTeacher ? '/api/classes?mine=true' : '/api/classes', { data: [] }, 'classes'),
                    fetchJsonWithTimeout('/api/academic-spine/schemes', { data: [] }, 'result weighting'),
                    withTimeout(db.from('report_settings').select('*').limit(1).maybeSingle(), { data: null, error: null }, 'report settings'),
                ]);
                const schoolsList = (schJson.data ?? []).map((s: any) => ({
                    id: s.id,
                    name: s.name,
                    programme_standing: s.programme_standing === 'compulsory' ? 'compulsory' : 'optional',
                }));
                const brandingData = brandingRes.data;

                // Normalize portal_users results immediately so the page renders without waiting
                // on optional background lookups (shadow grades or recent report cards).
                const portalStudents = (portalJson.data ?? []).map((u: any) => ({
                    ...u,
                    section_class: u.section_class || '',
                    class_id: u.class_id || null,
                    grade_level: u.grade ?? null,
                    _source: 'portal',
                }));

                const processed = [...portalStudents];
                setStudents(processed as any);
                const loadedClasses = classesJson.data ?? [];
                const mergedCourseMap = new Map<string, any>();
                (coursesJson.data ?? []).forEach((c: any) => {
                    if (c?.id) mergedCourseMap.set(c.id, c);
                });
                (progJson.data ?? []).forEach((p: any) => {
                    const nested = Array.isArray(p?.courses) ? p.courses : [];
                    nested.forEach((c: any) => {
                        if (c?.id && !mergedCourseMap.has(c.id)) {
                            mergedCourseMap.set(c.id, {
                                ...c,
                                program_id: c.program_id || p.id,
                                programs: { id: p.id, name: p.name },
                            });
                        }
                    });
                });
                loadedClasses.forEach((cls: any) => {
                    const cc = cls?.current_course;
                    if (cc?.id && !mergedCourseMap.has(cc.id)) {
                        const pObj = Array.isArray(cls?.programs) ? cls.programs[0] : cls?.programs;
                        mergedCourseMap.set(cc.id, {
                            id: cc.id,
                            title: cc.title || 'Class Course',
                            program_id: cc.program_id || cls.program_id || pObj?.id || null,
                            is_active: cc.is_active ?? true,
                            programs: pObj ? { id: pObj.id, name: pObj.name } : undefined,
                        });
                    }
                });
                const loadedCourses = Array.from(mergedCourseMap.values());
                const mergedProgramMap = new Map<string, { id: string; name: string }>();
                (progJson.data ?? []).forEach((p: any) => {
                    if (p?.id) mergedProgramMap.set(p.id, { id: p.id, name: p.name || 'Programme' });
                });
                loadedClasses.forEach((cls: any) => {
                    const pObj = Array.isArray(cls?.programs) ? cls.programs[0] : cls?.programs;
                    const pid = cls?.program_id || pObj?.id || cls?.academic_offerings?.programme_id;
                    const pname = pObj?.name || cls?.academic_offerings?.programme_name;
                    if (pid && !mergedProgramMap.has(pid)) {
                        mergedProgramMap.set(pid, { id: pid, name: pname || 'Class Programme' });
                    }
                });
                loadedCourses.forEach((c: any) => {
                    const pObj = Array.isArray(c?.programs) ? c.programs[0] : c?.programs;
                    const pid = c?.program_id || pObj?.id;
                    if (pid && !mergedProgramMap.has(pid)) {
                        mergedProgramMap.set(pid, { id: pid, name: pObj?.name || 'Programme' });
                    }
                });
                setCourses(loadedCourses);
                setPrograms(Array.from(mergedProgramMap.values()));
                setSchools(schoolsList);
                setTeacherClasses(loadedClasses);
                setGradingSchemes(schemesJson.data ?? []);

                // Background backfill: only look up shadow grades if any student is missing canonical grade.
                const missingGradeIds = (portalJson.data ?? [])
                    .filter((u: any) => !u.grade && u.id)
                    .map((u: any) => u.id as string);
                if (missingGradeIds.length > 0) {
                    void withTimeout(
                        db.from('students').select('user_id, grade_level').in('user_id', missingGradeIds),
                        { data: [], error: null },
                        'student grade lookup',
                    ).then(({ data: gradeRowsBR }) => {
                        if (!gradeRowsBR || gradeRowsBR.length === 0) return;
                        const gradeByUserId: Record<string, string | null> = {};
                        gradeRowsBR.forEach((r: any) => { if (r.user_id) gradeByUserId[r.user_id] = r.grade_level ?? null; });
                        setStudents((prev) =>
                            prev.map((st: any) =>
                                !st.grade_level && gradeByUserId[st.id]
                                    ? { ...st, grade_level: gradeByUserId[st.id] }
                                    : st,
                            ),
                        );
                    });
                }

                // Do not silently choose the first course in the catalogue. A class
                // selection below supplies its programme/course focus; standalone
                // reports require an explicit choice from the teacher.
                // Note: school auto-fill is handled below in the instructor_name setSessionConfig call
                if (brandingData) {
                    setBranding({
                        org_name: brandingData.org_name ?? '',
                        org_tagline: brandingData.org_tagline ?? '',
                        org_address: brandingData.org_address ?? '',
                        org_phone: brandingData.org_phone ?? '',
                        org_email: brandingData.org_email ?? '',
                        org_website: brandingData.org_website ?? '',
                        logo_url: brandingData.logo_url ?? '',
                    });
                }
                setSessionConfig(s => ({
                    ...s,
                    instructor_name: s.instructor_name || profile?.full_name || '',
                    // Auto-fill school from profile if not already set
                    school_name: s.school_name || profile?.school_name || (schoolsList.length === 1 ? schoolsList[0].name : ''),
                    school_id: s.school_id || profile?.school_id || (schoolsList.length === 1 ? schoolsList[0].id : ''),
                }));

                // URL ?student= / ?report= takes absolute priority over localStorage.
                // Open that exact report — including a prior term, and even when the
                // learner is no longer on this class roster.
                if (prefStudentId || prefReportId) {
                    pendingRestoreStudentId.current = null;
                    let reportRow: { id?: string; student_id?: string | null; report_term?: string | null; report_period?: string | null; class_id?: string | null; course_id?: string | null; course_name?: string | null; section_class?: string | null; school_id?: string | null; school_name?: string | null; term_id?: string | null } | null = null;
                    if (prefReportId) {
                        const { data: byId } = await withTimeout(
                            db.from('student_progress_reports').select('id, student_id, report_term, report_period, class_id, course_id, course_name, section_class, school_id, school_name, term_id').eq('id', prefReportId).maybeSingle(),
                            { data: null, error: null },
                            'open report lookup',
                        );
                        reportRow = byId;
                    }
                    const wantedStudentId = prefStudentId || reportRow?.student_id || null;
                    let s = processed.find((x: any) => x.id === wantedStudentId || x._original_id === wantedStudentId);
                    if (!s && wantedStudentId) {
                        const { data: one } = await withTimeout(
                            db.from('portal_users')
                                .select('id, full_name, email, role, school_id, school_name, class_id, section_class, photo_url, grade, gender')
                                .eq('id', wantedStudentId)
                                .maybeSingle(),
                            { data: null, error: null },
                            'open report student lookup',
                        );
                        if (one) {
                            s = {
                                ...one,
                                section_class: one.section_class || '',
                                class_id: one.class_id || null,
                                grade_level: one.grade ?? null,
                                _source: 'portal',
                            };
                            setStudents((prev) => prev.some((p) => p.id === s!.id) ? prev : [s as any, ...prev]);
                        }
                    }
                    if (s) {
                        skipAutoPickRef.current = true;
                        const term = prefReportTerm || reportRow?.report_term;
                        const period = prefReportPeriod || reportRow?.report_period;
                        const resolvedClassId = reportRow?.class_id || prefClassId || (s as any).class_id || '';
                        const resolvedSchoolId = reportRow?.school_id || prefSchoolId || (s as any).school_id || '';
                        const resolvedSchoolName = reportRow?.school_name || (s as any).school_name || '';
                        const resolvedSection = reportRow?.section_class || (s as any).section_class || '';
                        if (term || period || prefReportId || resolvedClassId || resolvedSchoolId) {
                            setPeriodUnlocked(true);
                            setSessionConfig((current) => ({
                                ...current,
                                report_term: term || current.report_term,
                                report_period: period || current.report_period,
                                ...(reportRow?.term_id ? { term_id: reportRow.term_id } : {}),
                                ...(resolvedClassId ? { class_id: resolvedClassId } : {}),
                                ...(resolvedSchoolId ? { school_id: resolvedSchoolId } : {}),
                                ...(resolvedSchoolName ? { school_name: resolvedSchoolName } : {}),
                                ...(reportRow?.course_id ? { course_id: reportRow.course_id, course_name: reportRow.course_name || current.course_name } : {}),
                                ...(resolvedSection ? { section_class: resolvedSection } : {}),
                            }));
                        }
                        setTimeout(() => {
                            void selectStudent(s as PortalUser, 0, {
                                forceHydrate: true,
                                reportId: prefReportId || reportRow?.id,
                                session: {
                                    report_term: term || reportRow?.report_term || null,
                                    report_period: period || reportRow?.report_period || null,
                                    class_id: resolvedClassId || null,
                                    course_id: reportRow?.course_id || null,
                                    term_id: reportRow?.term_id || null,
                                },
                            });
                            setStep('edit');
                            setSessionDone(true);
                            setSessionExpanded(false);
                        }, 0);
                    } else if (prefStudentId || prefReportId) {
                        setError('That report could not be opened. The learner may have been removed or is outside your access.');
                    }
                    return;
                }
                // Load lightweight recent reports in the background so the setup screen opens immediately.
                void withTimeout(
                    db.from('student_progress_reports')
                        .select('id, student_id, student_name, section_class, course_name, school_name, report_term, report_period, class_id, course_id, school_id, is_published, overall_score, updated_at')
                        .order('updated_at', { ascending: false })
                        .limit(8),
                    { data: [], error: null },
                    'recent report lookup',
                ).then(({ data: recentRows }) => {
                    setRecentReports((recentRows as StudentReport[]) ?? []);
                });
                // Restore pending student (from localStorage navigation state)
                const restoreId = pendingRestoreStudentId.current;
                if (restoreId) {
                    pendingRestoreStudentId.current = null;
                    const s = processed.find((x: any) => x.id === restoreId || x._original_id === restoreId);
                    if (s) {
                        setTimeout(() => { void selectStudent(s as PortalUser, pendingRestoreStudentIdx.current); }, 0);
                        return;
                    }
                }
            } catch (err: any) {
                console.error('Failed to load builder data:', err);
                setError('Failed to initialize report builder: ' + err.message);
            } finally {
                hasBootstrappedRef.current = true;
                setLoading(false);
            }
        }

        loadData();
    }, [profile?.id, authLoading, showHiddenStudents]); // eslint-disable-line

    // Published reports for THIS term only — matches roster "✓ Report" (drafts stay "needs").
    useEffect(() => {
        const ids = students.map(s => s.id).filter(Boolean) as string[];
        if (ids.length === 0) { setReportedIds(new Set()); setDraftedIds(new Set()); return; }
        let cancelled = false;
        const db = createClient();
        const termId = sessionConfig.term_id || '';
        const term = sessionConfig.report_term || '';
        const period = sessionConfig.report_period || '';
        (async () => {
            const rows: { student_id: string | null; is_published: boolean | null }[] = [];
            for (let i = 0; i < ids.length; i += 300) {
                const batch = ids.slice(i, i + 300);
                let q = db.from('student_progress_reports')
                    .select('student_id, is_published')
                    .in('student_id', batch);
                if (termId && term && period) {
                    const orFilter = coverageSessionOrFilter({ termId, termLabel: term, periodLabel: period });
                    if (orFilter) q = q.or(orFilter) as typeof q;
                } else if (termId) {
                    q = q.eq('term_id', termId) as typeof q;
                } else {
                    // Always scope by BOTH labels so years never collide.
                    if (term) q = q.eq('report_term', term) as typeof q;
                    if (period) q = q.eq('report_period', period) as typeof q;
                }
                const { data } = await withTimeout(q, { data: [], error: null }, 'report coverage');
                rows.push(...((data ?? []) as any));
            }
            if (cancelled) return;
            const published = new Set(rows.filter(r => r.is_published === true).map(r => r.student_id).filter(Boolean) as string[]);
            const drafts = new Set(rows.filter(r => r.is_published !== true && !published.has(r.student_id || '')).map(r => r.student_id).filter(Boolean) as string[]);
            setReportedIds(published);
            setDraftedIds(drafts);
        })();
        return () => { cancelled = true; };
    }, [students, sessionConfig.term_id, sessionConfig.report_term, sessionConfig.report_period]); // eslint-disable-line

    // Sync class term rosters (`class_term_rosters`) + historical report placements so My Classes
    // and Result Builder always recognize the exact same students across both live and past terms.
    useEffect(() => {
        const cid = sessionConfig.class_id;
        if (!cid) {
            setEnrolledClassStudentIds(new Set());
            return;
        }
        let cancelled = false;
        const db = createClient();
        const pastSession = isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period);
        let rosterQ = db.from('class_term_rosters').select('student_id').eq('class_id', cid);
        if (pastSession && sessionConfig.term_id) {
            rosterQ = rosterQ.eq('term_id', sessionConfig.term_id);
        } else if (!pastSession) {
            rosterQ = rosterQ.eq('status', 'active');
        }

        const reportQ = pastSession
            ? (() => {
                let rq = db
                    .from('student_progress_reports')
                    .select('student_id')
                    .eq('class_id', cid)
                    .not('student_id', 'is', null);
                if (sessionConfig.report_term) rq = rq.eq('report_term', sessionConfig.report_term);
                if (sessionConfig.report_period) rq = rq.eq('report_period', sessionConfig.report_period);
                return withTimeout(rq, { data: [], error: null }, 'historical class reports sync');
            })()
            : Promise.resolve({ data: [] as Array<{ student_id: string | null }> });

        void Promise.all([
            withTimeout(rosterQ, { data: [], error: null }, 'class term roster sync'),
            reportQ,
        ]).then(([rosterRes, histRepRes]) => {
            if (cancelled) return;
            const merged = new Set<string>();
            for (const row of (rosterRes.data ?? []) as Array<{ student_id?: string | null }>) {
                if (row?.student_id) merged.add(String(row.student_id));
            }
            for (const row of (histRepRes.data ?? []) as Array<{ student_id?: string | null }>) {
                if (row?.student_id) merged.add(String(row.student_id));
            }
            setEnrolledClassStudentIds(merged);
        });
        return () => { cancelled = true; };
    }, [sessionConfig.class_id, sessionConfig.term_id, sessionConfig.report_term, sessionConfig.report_period]);

    const activeSessionClass = teacherClasses.find(c => c.id === sessionConfig.class_id);
    /** A finished term can be worked on by class name alone: that class may be gone today. */
    const hasChosenClass = Boolean(sessionConfig.class_id || (isPastBuilderSession && sessionConfig.section_class));
    const hasDraft = (s: any): boolean => draftedIds.has(s.id) || Number(s._term_drafts ?? 0) > 0;
    const inChosenClass = (s: any): boolean => {
        if (sessionConfig.class_id && (
            s.class_id === sessionConfig.class_id
            || s._now_class_id === sessionConfig.class_id
            || enrolledClassStudentIds.has(s.id)
        )) return true;
        const schoolId = activeSessionClass?.school_id || (isPastBuilderSession ? sessionConfig.school_id : '');
        return [activeSessionClass?.name, isPastBuilderSession ? sessionConfig.section_class : null]
            .some((name) => sameClassName(s.section_class, name))
            && (!schoolId || s.school_id === schoolId);
    };

    const filteredStudents = students.filter(s => {
        const matchesReport = pickReportFilter === 'all' ? true
            : pickReportFilter === 'has' ? reportedIds.has(s.id)
                : pickReportFilter === 'draft' ? hasDraft(s)
                    : !reportedIds.has(s.id) && !hasDraft(s);
        if (!matchesReport) return false;
        const matchesSearch = !search
            || s.full_name?.toLowerCase().includes(search.toLowerCase())
            || s.email?.toLowerCase().includes(search.toLowerCase())
            || String((s as any).grade_level || (s as any).grade || '').toLowerCase().includes(search.toLowerCase());

        // Override mode or active search: show all loaded students and match
        // the same name, email or grade fields advertised by the search box.
        if (overrideFilters || search.length >= 2) return matchesSearch;

        // Current Session Only guard (default ON for the live session): hide unconfirmed
        // prior-session students unless they belong to the current session, already have a
        // report for this term, OR the teacher is deliberately retrieving/grading a past term.
        if (currentSessionOnly && !isPastBuilderSession) {
            const studentClass = teacherClasses.find(c => c.id === (s as any).class_id);
            const classEnrollmentType = (studentClass as any)?.academic_offerings?.enrollment_type ?? null;
            const inCurrentSession =
                isStudentInCurrentSession(s as any, sessionBoundary, { classEnrollmentType }) ||
                reportedIds.has(s.id) ||
                draftedIds.has(s.id);
            if (!inCurrentSession) return false;
        }

        // School filter: use school_id match OR school_name match (handles legacy records)
        const matchesSchool = !sessionConfig.school_name
            || s.school_name === sessionConfig.school_name
            || (!!sessionConfig.school_id && s.school_id === sessionConfig.school_id);

        // Class filter: match by class_id, active class enrollment (My Classes), OR section_class string
        const namedClass = activeSessionClass ? null : teacherClasses.find(c => c.name === classFilter);
        const isInActiveClass = inChosenClass(s) || Boolean(namedClass && (s as any).class_id === namedClass.id);
        const matchesClass = !classFilter
            || isInActiveClass
            || sameClassName((s as any).section_class, classFilter);

        // Grade filter: match by canonical grade / grade_level when explicitly chosen
        const studentCanonicalGrade = String((s as any).grade ?? (s as any).grade_level ?? '');
        const matchesGrade = !gradeFilter || studentCanonicalGrade === gradeFilter;

        return matchesSearch && (isInActiveClass || matchesSchool) && matchesClass && matchesGrade;
    });
    filteredStudentsRef.current = filteredStudents;

    const selectedSchoolStanding = schools.find((school) =>
        school.id === (sessionConfig.school_id || (selectedStudent as any)?.school_id),
    )?.programme_standing;
    const reportPathwayLabel = selectedSchoolStanding === 'compulsory'
        ? 'School Format · 1st Test, 2nd Test & Exam'
        : 'Standard Format · Classwork, Tests & Exam';
    const allClassRoster = hasChosenClass ? students.filter(inChosenClass) : [];
    const activeClassEnrollmentType = (activeSessionClass as any)?.academic_offerings?.enrollment_type ?? null;
    const classCarryoverRoster = allClassRoster.filter(
        (student: any) =>
            !isStudentInCurrentSession(student, sessionBoundary, { classEnrollmentType: activeClassEnrollmentType }) &&
            !reportedIds.has(student.id) &&
            !draftedIds.has(student.id),
    );
    const classRoster = currentSessionOnly && !isPastBuilderSession
        ? allClassRoster.filter(
            (student: any) =>
                isStudentInCurrentSession(student, sessionBoundary, { classEnrollmentType: activeClassEnrollmentType }) ||
                reportedIds.has(student.id) ||
                draftedIds.has(student.id),
        )
        : allClassRoster;
    const classPublishedCount = classRoster.filter(student => reportedIds.has(student.id)).length;
    const classDraftCount = classRoster.filter(student => draftedIds.has(student.id)).length;
    const classRemainingCount = Math.max(0, classRoster.length - classPublishedCount - classDraftCount);

    const pastTermClassPicker = (
        <PastTermClassPicker
            students={termStudents}
            sessionLabel={`${sessionConfig.report_term} ${sessionConfig.report_period}`}
            selectedName={sessionConfig.section_class}
            selectedSchoolId={sessionConfig.school_id || ''}
            loading={termListLoading}
            error={termListError}
            onRetry={() => setTermListTick((n) => n + 1)}
            onPick={(cls) => void openPastTermClass(cls)}
        />
    );

    const [showMoveTermModal, setShowMoveTermModal] = useState(false);
    const [hostPaperScope, setHostPaperScope] = useState<'auto' | 'three_papers' | 'one_test_exam' | 'exam_only' | 'one_test_only'>('auto');
    const [paperMaxOverrides, setPaperMaxOverrides] = useState<Partial<Record<HostAssessmentKind, number>>>({});
    const [quickTableOpen, setQuickTableOpen] = useState(false);
    const [scoresLocked, setScoresLocked] = useState(false);
    const [notifyingParents, setNotifyingParents] = useState(false);
    const [parentNotifySummary, setParentNotifySummary] = useState<string | null>(null);
    const [importedClassEntries, setImportedClassEntries] = useState<ParsedMarkSheetEntry[] | null>(null);
    const [globalRecordQuery, setGlobalRecordQuery] = useState('');
    const [globalRecordMatches, setGlobalRecordMatches] = useState<StudentReport[]>([]);
    const [searchingGlobalRecords, setSearchingGlobalRecords] = useState(false);
    const [unlockingPublished, setUnlockingPublished] = useState(false);
    const handledUrlTargetRef = useRef<string>(
        [prefReportId || '', prefStudentId || '', prefReportTerm || '', prefReportPeriod || ''].join('|'),
    );
    const builderQuickSessions = useMemo(() => recentSelectableSessions(new Date(), 4), []);

    // Live search across saved reports in any term/year so teachers can reopen any record immediately.
    useEffect(() => {
        const q = globalRecordQuery.trim();
        if (q.length < 2) {
            setGlobalRecordMatches([]);
            setSearchingGlobalRecords(false);
            return;
        }
        let cancelled = false;
        setSearchingGlobalRecords(true);
        const timer = setTimeout(async () => {
            try {
                const db = createClient();
                const safe = q.replace(/[%_]/g, '');
                const { data } = await withTimeout(
                    db
                        .from('student_progress_reports')
                        .select('*')
                        .or(`student_name.ilike.%${safe}%,section_class.ilike.%${safe}%,course_name.ilike.%${safe}%,report_term.ilike.%${safe}%`)
                        .order('updated_at', { ascending: false })
                        .limit(20),
                    { data: [], error: null },
                    'search saved reports',
                );
                if (!cancelled) setGlobalRecordMatches((data as StudentReport[]) ?? []);
            } finally {
                if (!cancelled) setSearchingGlobalRecords(false);
            }
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [globalRecordQuery]);

    // Open any saved report (from Recent, Search, History, or URL) directly in Write without page-reload traps.
    const openSavedReportDirectly = async (reportInput: Partial<StudentReport> & { id?: string | null; student_id?: string | null }) => {
        if (saving || publishing || openingReport.current) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        const db = createClient();
        let reportRow = reportInput;
        if (reportInput.id && (!reportInput.student_id || !reportInput.report_term)) {
            const { data: fullRow } = await withTimeout(
                db.from('student_progress_reports').select('*').eq('id', reportInput.id).maybeSingle(),
                { data: null, error: null },
                'open saved report detail',
            );
            if (fullRow) reportRow = fullRow as StudentReport;
        }
        const wantedStudentId = reportRow.student_id || null;
        if (!wantedStudentId) {
            setError('Could not locate the student linked to that report.');
            return;
        }
        let targetStudent: any = students.find((x: any) => x.id === wantedStudentId || x._original_id === wantedStudentId);
        if (!targetStudent) {
            const { data: one } = await withTimeout(
                db
                    .from('portal_users')
                    .select('id, full_name, email, role, school_id, school_name, class_id, section_class, photo_url, grade, gender')
                    .eq('id', wantedStudentId)
                    .maybeSingle(),
                { data: null, error: null },
                'open saved report student',
            );
            if (one) {
                targetStudent = {
                    ...one,
                    section_class: one.section_class || '',
                    class_id: one.class_id || null,
                    grade_level: one.grade ?? null,
                    _source: 'portal',
                };
                setStudents((prev) => (prev.some((p) => p.id === targetStudent.id) ? prev : [targetStudent as PortalUser, ...prev]));
            }
        }
        if (!targetStudent) {
            setError('That student record could not be opened or is outside your access.');
            return;
        }

        const matchedClass =
            teacherClasses.find((c) => c.id === (reportRow.class_id || targetStudent.class_id)) ||
            teacherClasses.find((c) => c.name === (reportRow.section_class || targetStudent.section_class));
        const linkedCourse =
            courses.find((c) => c.id === reportRow.course_id) ||
            (matchedClass ? resolveClassCourseInherited(matchedClass, courses) : null);
        const resolvedProgramId = linkedCourse?.program_id || matchedClass?.program_id || sessionProgramId;
        if (resolvedProgramId) setSessionProgramId(resolvedProgramId);

        const nextTerm = reportRow.report_term || sessionConfig.report_term || getCurrentTermLabel();
        const nextPeriod = reportRow.report_period || sessionConfig.report_period || getCurrentAcademicYear();
        const nextClassId = reportRow.class_id || matchedClass?.id || targetStudent.class_id || '';
        const nextSection = reportRow.section_class || matchedClass?.name || targetStudent.section_class || '';
        const nextSchoolId = reportRow.school_id || matchedClass?.school_id || targetStudent.school_id || sessionConfig.school_id;
        const nextSchoolName =
            reportRow.school_name ||
            schools.find((sch) => sch.id === nextSchoolId)?.name ||
            targetStudent.school_name ||
            sessionConfig.school_name;

        skipAutoPickRef.current = true;
        setPeriodUnlocked(true);
        setClassFilter(nextSection);
        setSessionConfig((prev) => ({
            ...prev,
            school_id: nextSchoolId || prev.school_id,
            school_name: nextSchoolName || prev.school_name,
            class_id: nextClassId,
            section_class: nextSection,
            course_id: reportRow.course_id || linkedCourse?.id || prev.course_id,
            course_name: reportRow.course_name || linkedCourse?.title || prev.course_name,
            report_term: nextTerm,
            report_period: nextPeriod,
            term_id: reportRow.term_id || '',
            school_section: reportRow.school_section || prev.school_section || 'school',
            instructor_name: reportRow.instructor_name || prev.instructor_name || profile?.full_name || '',
        }));

        const nextParams = new URLSearchParams();
        nextParams.set('student', targetStudent.id);
        if (reportRow.id) nextParams.set('report', reportRow.id);
        if (nextTerm) nextParams.set('report_term', nextTerm);
        if (nextPeriod) nextParams.set('report_period', nextPeriod);
        handledUrlTargetRef.current = [reportRow.id || '', targetStudent.id, nextTerm, nextPeriod].join('|');
        router.replace(`/dashboard/reports/builder?${nextParams.toString()}`, { scroll: false });

        setSessionDone(true);
        setSessionExpanded(false);
        setStep('edit');
        setGlobalRecordQuery('');
        const rosterIdx = students.findIndex((s) => s.id === targetStudent.id);
        await selectStudent(targetStudent as PortalUser, rosterIdx >= 0 ? rosterIdx : 0, {
            forceHydrate: true,
            reportId: reportRow.id ?? null,
            session: {
                report_term: nextTerm,
                report_period: nextPeriod,
                class_id: nextClassId || null,
                course_id: reportRow.course_id || linkedCourse?.id || null,
                term_id: reportRow.term_id || null,
            },
        });
    };

    // Open any student directly from search (auto-filling their school, class, and course).
    const openStudentDirectly = async (student: PortalUser) => {
        if (saving || publishing || openingReport.current) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        const sAny = student as any;
        const matchedClass =
            teacherClasses.find((c) => c.id === sAny.class_id) ||
            teacherClasses.find((c) => c.name === sAny.section_class && (!sAny.school_id || c.school_id === sAny.school_id)) ||
            teacherClasses.find((c) => c.name === sAny.section_class);
        const linkedCourse = matchedClass ? resolveClassCourseInherited(matchedClass, courses) : null;
        const resolvedProgramId = linkedCourse?.program_id || matchedClass?.program_id || sessionProgramId || programs[0]?.id || '';
        const fallbackCourse = linkedCourse || courses.find((c) => c.program_id === resolvedProgramId) || courses[0] || null;
        if (resolvedProgramId) setSessionProgramId(resolvedProgramId);

        const nextSection = (isPastBuilderSession ? sAny.section_class || matchedClass?.name : matchedClass?.name || sAny.section_class)
            || sessionConfig.section_class || '';
        const nextSchoolId = matchedClass?.school_id || sAny.school_id || sessionConfig.school_id || '';
        const nextSchoolName =
            schools.find((sch) => sch.id === nextSchoolId)?.name || sAny.school_name || sessionConfig.school_name || '';
        const nextTerm = sessionConfig.report_term || getCurrentTermLabel();
        const nextPeriod = sessionConfig.report_period || getCurrentAcademicYear();

        skipAutoPickRef.current = true;
        setClassFilter(nextSection);
        setSessionConfig((prev) => ({
            ...prev,
            school_id: nextSchoolId,
            school_name: nextSchoolName,
            class_id: matchedClass?.id || sAny.class_id || prev.class_id || '',
            section_class: nextSection,
            course_id: linkedCourse?.id || prev.course_id || fallbackCourse?.id || '',
            course_name: linkedCourse?.title || (linkedCourse?.id ? '' : prev.course_name) || fallbackCourse?.title || '',
            report_term: nextTerm,
            report_period: nextPeriod,
            school_section: prev.school_section || 'school',
            instructor_name: prev.instructor_name || profile?.full_name || '',
            report_date: prev.report_date || new Date().toISOString().split('T')[0],
        }));
        setSessionDone(true);
        setSessionExpanded(false);
        setStep('edit');
        setGlobalRecordQuery('');
        setEditSearch('');
        const idx = filteredStudents.findIndex((x) => x.id === student.id);
        await selectStudent(student, idx >= 0 ? idx : 0, { forceHydrate: true });
    };

    // React to client-side URL ?report= / ?student= navigation while already mounted on Builder.
    useEffect(() => {
        if (loading || (!prefReportId && !prefStudentId)) return;
        const nextKey = [prefReportId || '', prefStudentId || '', prefReportTerm || '', prefReportPeriod || ''].join('|');
        if (nextKey === handledUrlTargetRef.current) return;
        handledUrlTargetRef.current = nextKey;
        void openSavedReportDirectly({
            id: prefReportId ?? undefined,
            student_id: prefStudentId ?? undefined,
            report_term: prefReportTerm ?? undefined,
            report_period: prefReportPeriod ?? undefined,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, prefReportId, prefStudentId, prefReportTerm, prefReportPeriod]);

    // 1-click Unlock Published Report right inside Write so teachers don't have to leave the page to fix a typo/score.
    const unlockPublishedReportInline = async () => {
        if (!existingReport?.id || unlockingPublished) return;
        setUnlockingPublished(true);
        setError('');
        try {
            const res = await apiFetch(`/api/progress-reports/${existingReport.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    is_published: false,
                    expected_updated_at: existingReport.updated_at ?? null,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || 'Could not unlock this published report.');
            setExistingReport((prev) =>
                prev
                    ? ({
                        ...prev,
                        ...(json.data ?? {}),
                        is_published: false,
                    } as StudentReport)
                    : prev,
            );
            setForm((f) => ({ ...f, is_published: false }));
            if (selectedStudent?.id) {
                setReportedIds((prev) => {
                    const next = new Set(prev);
                    next.delete(selectedStudent.id);
                    return next;
                });
                setDraftedIds((prev) => new Set(prev).add(selectedStudent.id));
            }
            setSuccessMsg('Report unlocked to Draft — you can now edit scores or comments and re-publish.');
        } catch (err: any) {
            setError(err?.message || 'Could not unlock report.');
        } finally {
            setUnlockingPublished(false);
        }
    };

    // Switch the active term/year inline from Pick or Edit without resetting class/course!
    const switchWorkingSessionInline = async (nextTerm: string, nextPeriod: string, targetReportId?: string | null) => {
        let resolvedPeriod = nextPeriod.trim() || sessionConfig.report_period || getCurrentAcademicYear();
        const resolvedTerm = nextTerm.trim() || sessionConfig.report_term || getCurrentTermLabel();
        if (!targetReportId && isFutureAcademicSession(resolvedTerm, resolvedPeriod)) {
            const startY = academicYearStart(resolvedPeriod);
            if (startY > 2000 && !isFutureAcademicSession(resolvedTerm, `${startY - 1}/${startY}`)) {
                resolvedPeriod = `${startY - 1}/${startY}`;
            }
        }
        if (selectedStudent && isDirty) {
            const saved = await handleSave(false);
            if (!saved) return;
        }
        setPeriodUnlocked(true);
        setSessionConfig((prev) => ({
            ...prev,
            report_term: resolvedTerm,
            report_period: resolvedPeriod,
            term_id: '',
        }));
        const params = new URLSearchParams(searchParams.toString());
        params.set('report_term', resolvedTerm);
        params.set('report_period', resolvedPeriod);
        if (targetReportId) params.set('report', targetReportId);
        else params.delete('report');
        router.replace(`/dashboard/reports/builder?${params.toString()}`, { scroll: false });

        if (selectedStudent) {
            await selectStudent(selectedStudent, currentStudentIdx >= 0 ? currentStudentIdx : 0, {
                forceHydrate: true,
                reportId: targetReportId ?? null,
                session: {
                    report_term: resolvedTerm,
                    report_period: resolvedPeriod,
                    class_id: sessionConfig.class_id,
                    course_id: sessionConfig.course_id,
                },
            });
            setSuccessMsg(`Switched active term to ${resolvedTerm} · ${resolvedPeriod}.`);
        } else {
            sessionStudents.current = [];
            setSuccessMsg(`Now viewing ${resolvedTerm} · ${resolvedPeriod} for ${sessionConfig.section_class || 'this class'}.`);
        }
    };

    // One-flow: after session start, open the first student who still needs a report.
    useEffect(() => {
        if (!sessionDone || selectedStudent || skipAutoPickRef.current || loading) return;
        const list = (sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents) as PortalUser[];
        if (list.length === 0) return;
        const firstNeed = list.find((s) => !reportedIds.has(s.id) && !draftedIds.has(s.id))
            ?? list.find((s) => !reportedIds.has(s.id))
            ?? list[0];
        if (!firstNeed) return;
        const idx = list.findIndex((s) => s.id === firstNeed.id);
        void selectStudent(firstNeed, idx >= 0 ? idx : 0);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionDone, filteredStudents.length, selectedStudent?.id, loading]);

    const schoolScoped = (s: any) => !sessionConfig.school_name
        || s.school_name === sessionConfig.school_name
        || (!!sessionConfig.school_id && s.school_id === sessionConfig.school_id);

    const distinctClasses = [...new Set([
        // Classes from student records (section_class field)
        ...students.filter(schoolScoped).map(s => (s as any).section_class).filter(Boolean),
        // Teacher-created classes (from classes table)
        ...teacherClasses.filter((c) => !sessionConfig.school_id || c.school_id === sessionConfig.school_id).map(c => c.name),
    ])].sort() as string[];

    function resolveClassCourseInherited(matchingClass: any, catalog: Course[]): Course | null {
        const direct = resolveLinkedCourseForClass(matchingClass, catalog);
        if (direct) return direct as Course;
        // Check class_courses join (courses explicitly assigned to this class in My Classes)
        const joinedClassCourses: any[] = Array.isArray(matchingClass?.class_courses)
            ? matchingClass.class_courses
            : [];
        for (const cc of joinedClassCourses) {
            const cid = cc?.course_id || cc?.courses?.id || cc?.id;
            if (!cid) continue;
            const byId = catalog.find((c) => c.id === cid);
            if (byId) return byId;
            if (cc?.courses?.id) {
                return {
                    id: cc.courses.id,
                    title: cc.courses.title || 'Class Course',
                    program_id: cc.courses.program_id || matchingClass.program_id || null,
                } as Course;
            }
        }
        const explicitCourseId =
            matchingClass?.course_id ||
            matchingClass?.current_course_id ||
            matchingClass?.current_course?.id ||
            matchingClass?.academic_offerings?.course_id ||
            '';
        if (explicitCourseId) {
            const byId = catalog.find((c) => c.id === explicitCourseId);
            if (byId) return byId;
            if (matchingClass?.current_course?.id) {
                return {
                    id: matchingClass.current_course.id,
                    title: matchingClass.current_course.title || 'Class Course',
                    program_id: matchingClass.current_course.program_id || matchingClass.program_id || null,
                } as Course;
            }
        }
        const effectiveProgramId = matchingClass?.program_id || matchingClass?.academic_offerings?.programme_id || '';
        if (effectiveProgramId) {
            const scoped = coursesForProgramme(catalog, effectiveProgramId);
            if (scoped.length === 1) return scoped[0];
            if (scoped.length > 1) {
                if (matchingClass?.name) {
                    const classNameLower = String(matchingClass.name).toLowerCase();
                    const nameMatch = scoped.find((c) => c.title && classNameLower.includes(c.title.toLowerCase()));
                    if (nameMatch) return nameMatch;
                }
                // Always inherit the programme's primary course so Write Report never opens with a Programme but blank Course
                return scoped[0];
            }
        }
        return null;
    }

    function selectReportSection(classId: string) {
        const matchingClass = teacherClasses.find((candidate) => candidate.id === classId);
        if (!matchingClass) {
            setSessionConfig((current) => ({ ...current, class_id: '', term_id: '', section_class: '' }));
            return;
        }
        const matchingSchool = matchingClass.school_id ? schools.find((school) => school.id === matchingClass.school_id) : null;
        const term = matchingClass.academic_terms;
        const linkedCourse = resolveClassCourseInherited(matchingClass, courses);
        const programId = linkedCourse?.program_id || matchingClass.program_id || (matchingClass as any)?.academic_offerings?.programme_id || '';
        setSessionProgramId(programId);
        const courseName = linkedCourse?.title || '';
        const suggestedMilestones = getMilestoneSuggestions(courseName).slice(0, 2);
        // Clear gradeFilter when selecting a class so multi-grade band classes (e.g. Basic 4–6, JSS 1–3)
        // and promoted students show the exact same full roster as My Classes!
        setGradeFilter('');
        setClassFilter(matchingClass.name);
        // Reporting period is independent of the class's stored term_id. Selecting a
        // section must NOT snap the teacher back to an old class term — that blocked
        // new-term grading after unlock / calendar rollover.
        setSessionConfig((current) => {
            const classSession = classSessionFromTerms(term);
            const explicitUrlSession = (prefReportTerm || prefReportPeriod)
                ? {
                    term: prefReportTerm || current.report_term,
                    period: prefReportPeriod || current.report_period,
                }
                : null;
            const resolved = resolveSmartWorkingSession({
                classSession,
                saved: { term: current.report_term, period: current.report_period },
                explicit: explicitUrlSession,
                periodUnlocked: periodUnlocked || Boolean(prefReportTerm || prefReportPeriod),
            });
            const report_term = resolved.term || current.report_term;
            const report_period = resolved.period || current.report_period;
            const sameAsClassTerm = !!matchingClass.term_id
                && report_term === (term?.term_label || '')
                && report_period === (term?.academic_year || '');
            const classEnrType = canonicalizeEnrollmentType((matchingClass as any)?.academic_offerings?.enrollment_type);
            const derivedSchoolSection = classEnrType && !isTermlySchoolCalendar(classEnrType) ? 'bootcamp' : 'school';
            return {
                ...current,
                class_id: matchingClass.id,
                // Never attach a class term_id that belongs to a different session identity.
                // Labels drive identity; the sync effect resolves the matching term_id.
                term_id: sameAsClassTerm
                    ? (matchingClass.term_id || term?.id || '')
                    : '',
                section_class: matchingClass.name,
                school_id: matchingClass.school_id || current.school_id,
                school_name: matchingSchool?.name || current.school_name,
                report_term,
                report_period,
                course_id: linkedCourse?.id || '',
                course_name: linkedCourse?.title || '',
                current_module: '',
                next_module: '',
                learning_milestones: suggestedMilestones,
                school_section: derivedSchoolSection,
            };
        });
        if (linkedCourse?.id) {
            setCourseConfirmationKey([
                matchingClass.school_id || '',
                matchingClass.id,
                programId,
                linkedCourse.id,
            ].join(':'));
        } else {
            setCourseConfirmationKey('');
        }
    }

    /** Open a class exactly as it stood in a finished term, even if it no longer exists. */
    async function openPastTermClass(cls: PastTermClass) {
        if (openingReport.current || saving || publishing) return;
        if (isDirty) {
            const saved = await handleSave(false);
            if (!saved) return;
        }
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        ++selectionVersion.current;
        const today = teacherClasses.find((c) => c.id === cls.class_id)
            || teacherClasses.find((c) => sameClassName(c.name, cls.name) && (!cls.school_id || c.school_id === cls.school_id));
        const course = courses.find((c) => c.id === cls.course_id)
            || courses.find((c) => !!cls.course_name && c.title === cls.course_name)
            || (today ? resolveClassCourseInherited(today, courses) : null);
        if (course?.program_id) setSessionProgramId(course.program_id);
        setPeriodUnlocked(true);
        setGradeFilter('');
        setSearch('');
        setOverrideFilters(false);
        setClassFilter(cls.name);
        setSessionConfig((current) => ({
            ...current,
            school_id: cls.school_id || current.school_id,
            school_name: cls.school_name || current.school_name,
            class_id: cls.class_id || today?.id || '',
            section_class: cls.name,
            course_id: course?.id || cls.course_id || '',
            course_name: course?.title || cls.course_name || '',
            school_section: current.school_section || 'school',
            instructor_name: current.instructor_name || profile?.full_name || '',
        }));
        sessionStudents.current = [];
        skipAutoPickRef.current = true;
        setSelectedStudent(null);
        setExistingReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setCourseSyncNotice(null);
        setSessionDone(true);
        setSessionExpanded(false);
        setStep('pick');
    }

    async function switchClassSmart(nextClassId: string) {
        if (!nextClassId || nextClassId === sessionConfig.class_id) return;
        if (openingReport.current || saving || publishing) return;
        if (isDirty) {
            const saved = await handleSave(false);
            if (!saved) return;
        }
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        ++selectionVersion.current;
        selectReportSection(nextClassId);
        sessionStudents.current = [];
        skipAutoPickRef.current = true;
        setSelectedStudent(null);
        setExistingReport(null);
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setPaperMaxOverrides({});
        setHostPaperScope('auto');
        setImportedClassEntries(null);
        setParentNotifySummary(null);
        setEditSearch('');
        setSearch('');
        setDuplicateWarning(null);
        setCourseSyncNotice(null);
        setSessionDone(true);
        setStep('pick');
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.set('class_id', nextClassId);
            url.searchParams.delete('student');
            url.searchParams.delete('report');
            url.searchParams.delete('course_id');
            window.history.replaceState(null, '', `${url.pathname}${url.search}`);
        }
    }
    const appliedUrlScope = useRef(false);
    useEffect(() => {
        // A specific report already carries its class/course/term. Do not replace
        // that identity with the live class row.
        if (prefReportId) {
            appliedUrlScope.current = true;
            return;
        }
        if (appliedUrlScope.current || !prefClassId || teacherClasses.length === 0) return;
        const linkedClass = teacherClasses.find(
            (candidate) => candidate.id === prefClassId || candidate.name === prefClassId,
        );
        if (!linkedClass) {
            setError('The requested section is not registered or is outside your teaching scope.');
            return;
        }
        appliedUrlScope.current = true;
        let cancelled = false;
        void (async () => {
            // Prefer URL term over the class row's stored term_id (often stale after rollover).
            if (prefTermId) {
                try {
                    const terms = await fetchAcademicTerms();
                    const wanted = terms.find((t) => t.id === prefTermId);
                    if (wanted && !cancelled) {
                        setPeriodUnlocked(true);
                        setSessionConfig((s) => ({
                            ...s,
                            term_id: wanted.id,
                            report_term: wanted.term_label,
                            report_period: wanted.academic_year,
                        }));
                    }
                } catch {
                    if (!cancelled) {
                        setError('The requested reporting period could not be loaded. Choose the term and academic year again before writing.');
                    }
                    return;
                }
            }
            if (!cancelled) {
                selectReportSection(linkedClass.id);
                if (!prefStudentId && !prefReportId) {
                    pendingRestoreStudentId.current = null;
                    sessionStudents.current = [];
                    setSelectedStudent(null);
                    setOverrideFilters(false);
                    setSearch('');
                    skipAutoPickRef.current = true;
                    setSessionDone(true);
                    setSessionExpanded(false);
                    setStep('pick');
                }
            }
        })();
        return () => { cancelled = true; };
    }, [prefClassId, prefTermId, teacherClasses]); // eslint-disable-line react-hooks/exhaustive-deps

    // Sync course selection when courses load or class is selected
    useEffect(() => {
        if (!sessionConfig.class_id || courses.length === 0 || teacherClasses.length === 0) return;

        const matchingClass = teacherClasses.find(c => c.id === sessionConfig.class_id);
        if (!matchingClass) return;

        const linkedCourse = resolveClassCourseInherited(matchingClass, courses);
        const programId = linkedCourse?.program_id || matchingClass.program_id || '';
        // Always sync programme when it resolves — covers the case where courses load
        // after the class was already selected, or the class changes.
        if (programId && programId !== sessionProgramId) setSessionProgramId(programId);
        if (sessionConfig.course_id) return;
        if (linkedCourse) {
            const courseName = linkedCourse.title || '';
            const suggestedMilestones = getMilestoneSuggestions(courseName).slice(0, 2);
            setSessionConfig(current => ({
                ...current,
                course_id: linkedCourse.id,
                course_name: linkedCourse.title || '',
                learning_milestones: current.learning_milestones.length === 0 ? suggestedMilestones : current.learning_milestones,
            }));
            setCourseConfirmationKey([
                matchingClass.school_id || '',
                matchingClass.id,
                programId,
                linkedCourse.id,
            ].join(':'));
            return;
        }
        // Final fallback: inherit course_id from the class's active teaching lesson plan
        let cancelled = false;
        void fetchJsonWithTimeout<{ data?: Array<{ course_id?: string | null }> }>(`/api/lesson-plans?class_id=${encodeURIComponent(matchingClass.id)}&limit=1`, { data: [] }, 'class lesson plan')
            .then((planJson) => {
                if (cancelled) return;
                const plan = Array.isArray(planJson?.data) ? planJson.data[0] : null;
                const planCourseId = plan?.course_id;
                if (!planCourseId) return;
                const found = courses.find((c) => c.id === planCourseId);
                if (!found) return;
                const nextPid = found.program_id || programId;
                if (nextPid) setSessionProgramId(nextPid);
                const suggestedMilestones = getMilestoneSuggestions(found.title || '').slice(0, 2);
                setSessionConfig((current) => {
                    if (current.class_id !== matchingClass.id || current.course_id) return current;
                    return {
                        ...current,
                        course_id: found.id,
                        course_name: found.title || '',
                        learning_milestones: current.learning_milestones.length === 0 ? suggestedMilestones : current.learning_milestones,
                    };
                });
                setCourseConfirmationKey([
                    matchingClass.school_id || '',
                    matchingClass.id,
                    nextPid,
                    found.id,
                ].join(':'));
            });
        return () => { cancelled = true; };
    }, [courses, teacherClasses, sessionConfig.class_id, sessionConfig.course_id, sessionProgramId]);

    // Old saved browser seats may pre-date report timing. Derive school_section from the class pathway.
    useEffect(() => {
        if (!sessionConfig.class_id || sessionConfig.school_section) return;
        const cls = teacherClasses.find(c => c.id === sessionConfig.class_id);
        const enr = canonicalizeEnrollmentType((cls as any)?.academic_offerings?.enrollment_type);
        setSessionConfig((current) => ({ ...current, school_section: enr && !isTermlySchoolCalendar(enr) ? 'bootcamp' : 'school' }));
    }, [sessionConfig.class_id, sessionConfig.school_section, teacherClasses]);

    // Keep sessionConfig.term_id in sync with the chosen report_term + academic year so
    // coverage filters and "Start Grading" don't stay pinned to an old class term_id.
    useEffect(() => {
        const termLabel = sessionConfig.report_term?.trim();
        const yearLabel = sessionConfig.report_period?.trim();
        if (!termLabel || !yearLabel) return;
        let cancelled = false;
        void (async () => {
            try {
                const terms = await fetchAcademicTerms();
                if (cancelled) return;
                const match = terms.find((t) => t.term_label === termLabel && t.academic_year === yearLabel);
                if (match?.id && match.id !== sessionConfig.term_id) {
                    setSessionConfig((s) => (s.term_id === match.id ? s : { ...s, term_id: match.id }));
                }
            } catch {
                if (!cancelled) {
                    setError('The selected term could not be matched to the academic calendar. Re-select the reporting period before saving.');
                }
            }
        })();
        return () => { cancelled = true; };
    }, [sessionConfig.report_term, sessionConfig.report_period]); // eslint-disable-line react-hooks/exhaustive-deps

    const distinctGrades = [...new Set(
        students.filter(schoolScoped).map(s => (s as any).grade_level).filter(Boolean)
    )].sort() as string[];

    function reconcileBuilderCourseFields(
        report: { course_id?: string | null; course_name?: string | null; section_class?: string | null } | null,
        sectionClass: string,
        classId?: string | null,
    ) {
        const matchingClass = classId
            ? teacherClasses.find((candidate) => candidate.id === classId)
            : teacherClasses.find((candidate) => candidate.name === sectionClass);
        const classInput = matchingClass ?? (sectionClass ? { name: sectionClass } : null);
        if (!classInput) {
            return report
                ? { course_id: report.course_id ?? null, course_name: report.course_name ?? null }
                : null;
        }
        if (!report) {
            const linked = resolveClassCourseInherited(classInput, courses);
            return linked ? { course_id: linked.id, course_name: linked.title || null } : null;
        }
        const reconciled = reconcileCourseWithClassSection(
            { course_id: report.course_id, course_name: report.course_name },
            sectionClass || report.section_class,
            courses,
            classInput,
        );
        return {
            course_id: reconciled.course_id ?? report.course_id ?? null,
            course_name: reconciled.course_name ?? report.course_name ?? null,
        };
    }

    // ── Select student: load existing report, fill form ───────────────────────
    async function selectStudent(s: PortalUser, idx: number, opts?: {
        forceHydrate?: boolean;
        reportId?: string | null;
        session?: {
            report_term?: string | null;
            report_period?: string | null;
            class_id?: string | null;
            course_id?: string | null;
            term_id?: string | null;
        };
    }) {
        if (openingReport.current || saving || publishing) return;
        openingReport.current = true;
        const selection = ++selectionVersion.current;
        isHydrating.current = true;
        setOpeningStudentName(s.full_name || 'student');
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setStudentStats({
            attendance: 0, totalSessions: 0, assignments: 0, totalAssignments: 0,
            cbtScore: 0, assignmentAvg: 0, evalScore: 0, assignmentPct: 0,
            projects: 0, pendingCbt: 0,
            pendingCbtSessionId: null, pendingCbtExamId: null, pendingCbtTitle: null,
            firstTest: null, secondTest: null,
            examination: null, hostTotal: null, hostPapers: emptyHostPaperMarks(),
            hostTotalMark: null, hostPaperExamIds: emptyHostPaperExamIds(),
        });
        try {
            setSelectedStudent(s);
            setCurrentStudentIdx(idx);
            setError(''); setSuccess('');
            setSuggestedModule(null);
            setDuplicateWarning(null);
            setDuplicateDetail('');
            setCourseSyncNotice(null);
            setHasPreviewedCurrentReport(false);
            if (typeof window !== 'undefined') { window.scrollTo({ top: 0, behavior: 'smooth' }); }

            // Manual entry: skip DB lookup, go straight to empty form
            const isManual = s.id?.startsWith('manual-');
            if (isManual) {
                setExistingReport(null);
                setStudentHistoryReports([]);
                setViewingHistoryReport(null);
                isHydrating.current = true;
                setForm({ ...emptyReportForm.current, student_name: s.full_name ?? '', section_class: sessionConfig.section_class });
                snapForm.current = null; // manual entries have no reference snapshot
                setIsDirty(false);
                setTimeout(() => { isHydrating.current = false; }, 100);
                setStep('edit');
                setSessionExpanded(false);
                return;
            }

            const db = createClient();

            // Pre-portal student (from students table, no portal_users record) — look up by name
            const isPrePortal = s.id?.startsWith('students-');
            // Look up by student — do NOT filter by teacher_id. Server dedup is teacher-
            // independent; hiding another teacher's report made class handoffs look stuck
            // and blocked new-term grading with a silent/empty form + 409 on save.
            const baseSelect = () => {
                const q = isPrePortal
                    ? db.from('student_progress_reports').select('*').eq('student_name', s.full_name ?? '')
                    : db.from('student_progress_reports').select('*').eq('student_id', s.id);
                return q;
            };

            // Most-recent report of ANY term — drives Edit-link hydration, the
            // module-advance suggestion, and the cross-session hint.
            const { data: latestReport } = await withTimeout(
                baseSelect().order('updated_at', { ascending: false }).limit(1).maybeSingle(),
                { data: null, error: null },
                'latest report lookup',
            );

            // The report THIS grading session edits/creates — scoped to term + academic year only.
            // Do NOT filter by course_id: stored course_name/course_id may be stale while section_class is correct.
            const lookupTerm = opts?.session?.report_term
                || ((opts?.forceHydrate && (prefReportTerm || prefReportId)) ? (prefReportTerm || sessionConfig.report_term) : sessionConfig.report_term);
            const lookupPeriod = opts?.session?.report_period
                || ((opts?.forceHydrate && (prefReportPeriod || prefReportId)) ? (prefReportPeriod || sessionConfig.report_period) : sessionConfig.report_period);
            const lookupCourseId = opts?.session?.course_id || sessionConfig.course_id;
            const sessionQuery = () => {
                let query = baseSelect();
                if (lookupTerm) query = query.eq('report_term', lookupTerm) as typeof query;
                if (lookupPeriod) query = query.eq('report_period', lookupPeriod) as typeof query;
                return query;
            };
            // Course is part of the canonical report identity. A term may contain
            // several course reports for one learner; never hydrate the newest
            // course merely because it was saved last.
            let scopedReport: StudentReport | null = null;
            if (lookupCourseId) {
                const { data: byCourseId } = await requiredReportRead(
                    sessionQuery().eq('course_id', lookupCourseId).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
                );
                scopedReport = (byCourseId as StudentReport | null) ?? null;
            }
            if (!scopedReport && sessionConfig.course_name.trim()) {
                const { data: byCourseName } = await requiredReportRead(
                    sessionQuery().ilike('course_name', sessionConfig.course_name.trim()).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
                );
                scopedReport = (byCourseName as StudentReport | null) ?? null;
            }
            if (!scopedReport && !lookupCourseId && !sessionConfig.course_name.trim()) {
                const { data: onlySessionReport } = await requiredReportRead(
                    sessionQuery().order('updated_at', { ascending: false }).limit(1).maybeSingle(),
                );
                scopedReport = (onlySessionReport as StudentReport | null) ?? null;
            }

            // In a finished term the saved result is what the teacher came for. If it was
            // filed under another course, open it instead of showing a blank form.
            if (!scopedReport && isStaleAcademicSession(lookupTerm, lookupPeriod)) {
                const { data: saved } = await requiredReportRead(
                    sessionQuery().order('updated_at', { ascending: false }).limit(5),
                );
                const rows = (saved ?? []) as StudentReport[];
                scopedReport = rows.find((r) => !r.is_published) ?? rows[0] ?? null;
                if (scopedReport) {
                    setCourseSyncNotice(`Opened the saved ${scopedReport.course_name || ''} report for ${lookupTerm} ${lookupPeriod}.`.replace(/\s+/g, ' '));
                }
            }

            const explicitReportId = opts?.reportId || (opts?.forceHydrate ? prefReportId : null);
            let explicitReport: StudentReport | null = null;
            if (explicitReportId) {
                let explicitQuery = db.from('student_progress_reports').select('*').eq('id', explicitReportId);
                if (!isPrePortal) explicitQuery = explicitQuery.eq('student_id', s.id) as typeof explicitQuery;
                const { data: byId } = await requiredReportRead(
                    explicitQuery.maybeSingle(),
                );
                explicitReport = (byId as StudentReport | null) ?? null;
                if (!explicitReport) throw new Error('This saved report is unavailable. Choose the student again or reopen it from saved reports.');
            }

            // Edit/Open with this report id or an explicit term lands on that report.
            // student= alone stays on this session (do not pull an older term's latest row).
            const keepRequestedSession = Boolean(
                explicitReport || (opts?.forceHydrate && (prefReportId || prefReportTerm || prefReportPeriod)),
            );
            const report = explicitReport ?? scopedReport;
            let hydratedReport = report ?? null;

            const sectionClass = String(
                hydratedReport?.section_class
                ?? sessionConfig.section_class
                ?? (s as any).section_class
                ?? '',
            ).trim();
            const classId = sessionConfig.class_id || (s as any).class_id || null;
            const reconciledCourse = reconcileBuilderCourseFields(hydratedReport, sectionClass, classId);

            if (hydratedReport && reconciledCourse) {
                const courseDrift = (reconciledCourse.course_id && hydratedReport.course_id !== reconciledCourse.course_id)
                    || (reconciledCourse.course_name && hydratedReport.course_name !== reconciledCourse.course_name);
                if (courseDrift && hydratedReport.id && !hydratedReport.is_published && !isPrePortal && !keepRequestedSession
                    // Never re-align a finished term's report to the class of today.
                    && !isStaleAcademicSession(hydratedReport.report_term, hydratedReport.report_period)) {
                    try {
                        const syncRes = await apiFetch(`/api/progress-reports/${hydratedReport.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                course_id: reconciledCourse.course_id,
                                course_name: reconciledCourse.course_name,
                                expected_updated_at: hydratedReport.updated_at ?? null,
                            }),
                        });
                        if (syncRes.ok) {
                            const syncJson = await syncRes.json().catch(() => ({}));
                            hydratedReport = {
                                ...hydratedReport,
                                course_id: reconciledCourse.course_id,
                                course_name: reconciledCourse.course_name,
                                updated_at: syncJson.data?.updated_at ?? hydratedReport.updated_at,
                            } as StudentReport;
                            setCourseSyncNotice(`Course aligned to ${reconciledCourse.course_name} for this class — saved automatically.`);
                        } else {
                            const syncJson = await syncRes.json().catch(() => ({}));
                            setCourseSyncNotice(syncJson.error || 'Course alignment is waiting for the latest report version. Reload before editing.');
                        }
                    } catch { /* non-blocking */ }
                }
            }

            setExistingReport(hydratedReport);

            // ── Duplicate / cross-session detection ──────────────────────────────────
            // Skip when forceHydrate: we're explicitly editing this report.
            if (!opts?.forceHydrate) {
                const curTerm = sessionConfig.report_term;
                const curPeriod = sessionConfig.report_period ?? '';
                if (hydratedReport?.is_published) {
                    setDuplicateWarning('published');
                    setDuplicateDetail(`${hydratedReport.course_name ?? 'this course'} — ${hydratedReport.report_term}${hydratedReport.report_period ? ` (${hydratedReport.report_period})` : ''}`);
                } else if (!hydratedReport && latestReport && sessionConfig.course_id && latestReport.course_id && latestReport.course_id !== sessionConfig.course_id) {
                    setDuplicateWarning('cross-session');
                    setDuplicateDetail(`${latestReport.course_name ?? '?'} (${latestReport.report_term ?? '?'})`);
                } else if (!hydratedReport && latestReport && (latestReport.report_term !== curTerm || (latestReport.report_period ?? '') !== curPeriod)) {
                    setDuplicateWarning('new-term');
                    setDuplicateDetail(`${latestReport.report_term ?? '?'}${latestReport.report_period ? ` · ${latestReport.report_period}` : ''}`);
                }
            }

            if (hydratedReport?.is_published) setHasPreviewedCurrentReport(true);

            // ── Smart module suggestion: look for a PREVIOUS report to advance from ──
            // If the student has a previous report and its next_module != the current session
            // module, show an "advance to next module?" hint for this individual student.
            if (!isPrePortal && s.id) {
                const { data: prevReport } = await withTimeout(
                    db
                        .from('student_progress_reports')
                        .select('current_module, next_module')
                        .eq('student_id', s.id)
                        .order('updated_at', { ascending: false })
                        .range(1, 1)          // second-most-recent report
                        .maybeSingle(),
                    { data: null, error: null },
                    'previous report lookup',
                );
                if (!prevReport && latestReport?.next_module) {
                    // Only one report found — suggest advancing from its next_module
                    const sugg = getModuleSuggestions(latestReport.course_name ?? '');
                    const nextIdx = sugg.modules.indexOf(latestReport.next_module);
                    const autoNext = nextIdx >= 0 && nextIdx + 1 < sugg.next.length
                        ? sugg.next[nextIdx + 1]
                        : sugg.next[sugg.modules.indexOf(latestReport.next_module)] ?? '';
                    if (latestReport.next_module && latestReport.next_module !== latestReport.current_module) {
                        setSuggestedModule({ current: latestReport.next_module, next: autoNext });
                    }
                } else if (prevReport?.next_module) {
                    const sugg = getModuleSuggestions(latestReport?.course_name ?? '');
                    const nextIdx = sugg.modules.indexOf(prevReport.next_module);
                    const autoNext = nextIdx >= 0 ? sugg.next[nextIdx] ?? '' : '';
                    setSuggestedModule({ current: prevReport.next_module, next: autoNext });
                }
            }

            // ── Load Learner History across terms & sessions for immediate view & reuse ──
            setLoadingHistory(true);
            void withTimeout(
                baseSelect()
                    .order('report_period', { ascending: false })
                    .order('report_term', { ascending: false })
                    .order('created_at', { ascending: false })
                    .limit(10),
                { data: [], error: null },
                'learner history lookup',
            ).then(({ data }) => {
                if (selection !== selectionVersion.current) return;
                setStudentHistoryReports((data as StudentReport[]) ?? []);
                setLoadingHistory(false);
            }).catch(() => {
                if (selection !== selectionVersion.current) return;
                setLoadingHistory(false);
            });

            // Hydrate session from the loaded report. Course/section always sync so returning
            // to a published report does not drift from what is stored. Full term/school hydrate
            // only before a session starts or when opening via Edit link.
            if (hydratedReport) {
                const courseFields = reconciledCourse ?? {
                    course_id: hydratedReport.course_id,
                    course_name: hydratedReport.course_name,
                };
                if (courseFields.course_id) {
                    const reportCourse = courses.find(c => c.id === courseFields.course_id);
                    if (reportCourse?.program_id) setSessionProgramId(reportCourse.program_id);
                }
                const fullSessionHydrate = !sessionDone || opts?.forceHydrate;
                if (keepRequestedSession) setPeriodUnlocked(true);
                setSessionConfig(prev => {
                    const adopted = resolveWriteHydrateSession({
                        hydratedReport,
                        prevSession: { report_term: prev.report_term, report_period: prev.report_period },
                        keepRequestedSession,
                        live: liveSessionLike(),
                    });
                    return {
                        ...prev,
                        report_term: adopted.report_term,
                        report_period: adopted.report_period,
                        ...(fullSessionHydrate ? {
                            instructor_name: hydratedReport.instructor_name ?? prev.instructor_name,
                            report_date: hydratedReport.report_date ?? prev.report_date,
                            school_id: hydratedReport.school_id ?? prev.school_id,
                            school_name: (hydratedReport.school_name ?? prev.school_name) || (s as any).school_name || '',
                            current_module: hydratedReport.current_module ?? prev.current_module,
                            next_module: hydratedReport.next_module ?? prev.next_module,
                            course_duration: hydratedReport.course_duration ?? prev.course_duration,
                            learning_milestones: Array.isArray(hydratedReport.learning_milestones) && hydratedReport.learning_milestones.length > 0
                                ? hydratedReport.learning_milestones as string[]
                                : prev.learning_milestones,
                            school_section: (hydratedReport as any).school_section ?? prev.school_section,
                            fee_label: (hydratedReport as any).fee_label ?? prev.fee_label,
                            fee_amount: (hydratedReport as any).fee_amount ?? prev.fee_amount,
                            show_payment_notice: (hydratedReport as any).show_payment_notice ?? prev.show_payment_notice,
                        } : {}),
                        course_id: courseFields.course_id ?? prev.course_id,
                        course_name: courseFields.course_name ?? prev.course_name,
                        section_class: (hydratedReport.section_class ?? prev.section_class) || (s as any).section_class || '',
                    };
                });
            } else if (reconciledCourse?.course_id) {
                setSessionConfig(prev => ({
                    ...prev,
                    course_id: reconciledCourse.course_id ?? prev.course_id,
                    course_name: reconciledCourse.course_name ?? prev.course_name,
                }));
            }

            // Freeze the navigation list the first time a student is selected in an active
            // session so that Prev/Next always walks the same ordered set.
            if (sessionDone && sessionStudents.current.length === 0) {
                sessionStudents.current = [...filteredStudents];
            }

            const existingMetrics = (hydratedReport as any)?.engagement_metrics ?? {};
            const noAutoEvidence = hydratedReport ? automaticResultHasNoEvidence(hydratedReport) : false;
            const savedClasswork = scoreFieldToFormValue(existingMetrics.classwork_score);
            const savedAssessment = scoreFieldToFormValue(existingMetrics.assessment_score);
            const savedTheory = scoreFieldToFormValue(hydratedReport?.theory_score);
            const savedPractical = scoreFieldToFormValue(hydratedReport?.practical_score);
            const savedAttendance = scoreFieldToFormValue(hydratedReport?.attendance_score);
            const savedParticipation = scoreFieldToFormValue(hydratedReport?.participation_score);
            const loadedFormValues = {
                student_name: s.full_name ?? '',
                section_class: hydratedReport?.section_class ?? (s as any).section_class ?? '',
                gender: ((hydratedReport as any)?.gender ?? (s as any).gender ?? '') as '' | 'male' | 'female',
                theory_score: noAutoEvidence ? '' : savedTheory,
                classwork_score: noAutoEvidence ? '' : savedClasswork,
                practical_score: noAutoEvidence ? '' : savedPractical,
                attendance_score: noAutoEvidence ? '' : savedAttendance,
                participation_score: noAutoEvidence ? '' : savedParticipation,
                assessment_score: noAutoEvidence ? '' : savedAssessment,
                participation_grade: hydratedReport?.participation_grade ?? '',
                projects_grade: hydratedReport?.projects_grade ?? '',
                homework_grade: hydratedReport?.homework_grade ?? '',
                proficiency_level: hydratedReport?.proficiency_level ?? 'intermediate',
                key_strengths: hydratedReport?.key_strengths ?? '',
                areas_for_growth: hydratedReport?.areas_for_growth ?? '',
                is_published: hydratedReport?.is_published ?? false,
                photo_url: hydratedReport?.photo_url ?? (s as any).photo_url ?? '',
                fee_status: ((hydratedReport as any)?.fee_status ?? '') as any,
                student_current_module: hydratedReport?.current_module && hydratedReport.current_module !== sessionConfig.current_module ? hydratedReport.current_module ?? '' : '',
                student_next_module: hydratedReport?.next_module && hydratedReport.next_module !== sessionConfig.next_module ? hydratedReport.next_module ?? '' : '',
                show_payment_notice: (hydratedReport as any)?.show_payment_notice ?? sessionConfig.show_payment_notice,
            };
            isHydrating.current = true;
            setForm(loadedFormValues);
            snapForm.current = JSON.parse(JSON.stringify(loadedFormValues));
            setIsDirty(false);
            setAutoFillEditPromptOpen(false);
            pendingScoreEditRef.current = null;
            setTimeout(() => { isHydrating.current = false; }, 100);
            setStep('edit');
            setSessionExpanded(false);

            // ── Fetch transparent stats for all 4 score categories ───────────────
            setFetchingStats(true);
            try {
                // 1. Resolve class ID for attendance lookup
                const studentSchoolId = s.school_id;
                const studentClassName = (s as any).section_class;
                let targetClassId = opts?.session?.class_id || hydratedReport?.class_id || (s as any).class_id || sessionConfig.class_id || null;
                // Prefer the opened report's term, then the session reporting term.
                let targetTermId: string | null = opts?.session?.term_id || (hydratedReport as any)?.term_id || sessionConfig.term_id || null;
                const evidenceCourseId = opts?.session?.course_id || hydratedReport?.course_id || sessionConfig.course_id || null;
                if (!targetClassId && studentClassName) {
                    const { data: clsData } = await withTimeout(
                        db.from('classes')
                            .select('id, term_id').eq('name', studentClassName).eq('school_id', studentSchoolId || '').maybeSingle(),
                        { data: null, error: null },
                        'class lookup for stats',
                    );
                    targetClassId = clsData?.id;
                    if (!targetTermId) targetTermId = (clsData as any)?.term_id ?? null;
                } else if (targetClassId && !targetTermId && !keepRequestedSession) {
                    const { data: clsData } = await withTimeout(
                        db.from('classes').select('term_id').eq('id', targetClassId).maybeSingle(),
                        { data: null, error: null },
                        'class term lookup for stats',
                    );
                    targetTermId = (clsData as any)?.term_id ?? null;
                }

                let sessionQuery = targetClassId
                    ? db.from('class_sessions').select('id').eq('class_id', targetClassId).eq('is_active', true)
                    : null;
                if (sessionQuery && targetTermId) sessionQuery = sessionQuery.eq('term_id', targetTermId);
                const { data: sessions } = sessionQuery
                    ? await withTimeout(sessionQuery, { data: [], error: null }, 'class sessions for stats')
                    : { data: [] };
                const sessionIds = sessions?.map((x: any) => x.id) || [];
                const selectedCourse = evidenceCourseId ? courses.find((c: any) => c.id === evidenceCourseId) : null;
                const statsProgramId = (selectedCourse as any)?.program_id || sessionProgramId || null;
                const submissionsQuery = evidenceCourseId
                    ? db.from('assignment_submissions')
                        .select('id, grade, status, assignments!inner(course_id, max_points, term_id)')
                        .eq('portal_user_id', s.id)
                        .eq('status', 'graded')
                        .eq('assignments.course_id', evidenceCourseId)
                    : db.from('assignment_submissions')
                        .select('id, grade, status, assignments(max_points, term_id)')
                        .eq('portal_user_id', s.id)
                        .eq('status', 'graded');

                // 2. Fetch all data sources in parallel (including graded Written Exams!)
                const [attRes, subResRaw, allAssignmentsRaw, cbtAllRes, labRes, portfolioRes, examRes, writtenExamRes] = await withTimeout(Promise.all([
                    // Attendance (for reference)
                    sessionIds.length > 0
                        ? (() => {
                            let q = db.from('attendance').select('id').eq('user_id', s.id).in('session_id', sessionIds).eq('status', 'present');
                            if (targetTermId) q = q.eq('term_id', targetTermId);
                            return q;
                        })()
                        : { data: [] },
                    // Assignment submissions — graded (feeds Assignment + Evaluation)
                    submissionsQuery,
                    // Total active assignments for this course (Assignment denominator)
                    evidenceCourseId
                        ? (() => {
                            let q = db.from('assignments').select('id, term_id').eq('course_id', evidenceCourseId).eq('is_active', true);
                            if (targetTermId) q = q.or(`term_id.eq.${targetTermId},term_id.is.null`) as any;
                            return q;
                        })()
                        : { data: [] },
                    // All CBT sessions with exam metadata for type splitting
                    db.from('cbt_sessions').select('id, score, status, needs_grading, end_time, cbt_exams(id, title, class_id, course_id, program_id, metadata, term_id)').eq('user_id', s.id).order('score', { ascending: false }),
                    // Lab projects (feeds Project Engagement)
                    db.from('lab_projects').select('id').eq('user_id', s.id),
                    // Portfolio projects (feeds Project Engagement)
                    db.from('portfolio_projects').select('id').eq('user_id', s.id),
                    targetClassId || evidenceCourseId
                        ? (() => {
                            let q = db.from('cbt_exams').select('id, title, metadata, class_id, course_id, program_id, term_id, created_at');
                            if (targetClassId && evidenceCourseId) {
                                q = q.or(`class_id.eq.${targetClassId},course_id.eq.${evidenceCourseId}`) as any;
                            } else if (targetClassId) {
                                q = q.eq('class_id', targetClassId) as any;
                            } else if (evidenceCourseId) {
                                q = q.eq('course_id', evidenceCourseId) as any;
                            }
                            return q;
                        })()
                        : { data: [] },
                    // Graded Written Exams (synergy with /dashboard/exams)
                    db.from('exam_attempts')
                        .select('percentage, score, total_points, status, created_at, exams(id, title, course_id, class_id)')
                        .eq('portal_user_id', s.id)
                        .eq('status', 'graded'),
                ]), [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }], 'student stats sources');

                const { filterByAssignmentSession } = await import('@/lib/assignments/session');
                const { loadAcademicTermBounds, filterCbtByAcademicTerm, filterCbtExamsByAcademicTerm } = await import('@/lib/cbt/session');
                const termBounds = await loadAcademicTermBounds(db as any, targetTermId);
                const subRes = {
                    data: filterByAssignmentSession((subResRaw.data ?? []) as any[], targetTermId, {
                        includeUntagged: true,
                    }),
                };
                const allAssignments = {
                    data: ((allAssignmentsRaw.data ?? []) as any[]).filter((a) =>
                        !targetTermId || a.term_id === targetTermId || !a.term_id,
                    ),
                };

                // 3. Split CBT scores by exam_type — live/report session only
                const allCbt: any[] = filterCbtByAcademicTerm(
                    (cbtAllRes.data || []) as any[],
                    targetTermId,
                    termBounds,
                    { includeUntagged: true },
                );
                const scopedCbt = allCbt.filter((row: any) =>
                    matchesReportExamScope(row, evidenceCourseId, statsProgramId, targetClassId),
                );
                const examinationFallback = topCbtScore(scopedCbt, 'examination', evidenceCourseId, statsProgramId, targetClassId);
                const evaluationFallback = topCbtScore(scopedCbt, 'evaluation', evidenceCourseId, statsProgramId, targetClassId);
                const statsAuthority = scoreAuthorityFromStanding(
                    schools.find((school) => school.id === (sessionConfig.school_id || s.school_id))?.programme_standing,
                );
                const hostApplied = applyHostAssessmentToReportScores({
                    rows: scopedCbt,
                    examinationFallback,
                    evaluationFallback,
                    mapIntoSixBox: statsAuthority !== 'host_school',
                });
                const savedHostPapers = hostPapersFromMetrics(existingMetrics);
                // Server-side CBT & exam evidence fallback (bypasses browser RLS gaps on cbt_sessions/cbt_exams)
                let serverPulledPapers = hostApplied.papers;
                if (
                    (!hostApplied.papers.first_test || !hostApplied.papers.second_test || !hostApplied.papers.examination) &&
                    s.id &&
                    !s.id.startsWith('manual-') &&
                    !s.id.startsWith('students-')
                ) {
                    try {
                        const syncRes = await fetch('/api/reports/sync-evidence', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                studentIds: [s.id],
                                classId: targetClassId || undefined,
                                courseId: evidenceCourseId || undefined,
                                schoolId: sessionConfig.school_id || s.school_id || undefined,
                            }),
                        });
                        if (syncRes.ok) {
                            const syncJson = await syncRes.json().catch(() => ({}));
                            const ev = syncJson?.data?.[s.id];
                            if (ev) {
                                serverPulledPapers = mergeHostPaperMarks(
                                    {
                                        first_test: ev.first_test ? { earned: ev.first_test.earned, max: ev.first_test.max, percent: ev.first_test.percent } : null,
                                        second_test: ev.second_test ? { earned: ev.second_test.earned, max: ev.second_test.max, percent: ev.second_test.percent } : null,
                                        examination: ev.examination ? { earned: ev.examination.earned, max: ev.examination.max, percent: ev.examination.percent } : null,
                                    },
                                    hostApplied.papers,
                                );
                            }
                        }
                    } catch { /* best-effort fallback */ }
                }
                // Saved progress report marks are always the single source of truth;
                // CBT sessions only fill papers that haven't been saved on this report yet.
                const hostPapers = mergeHostPaperMarks(serverPulledPapers, savedHostPapers);
                const savedActiveList = Array.isArray((existingMetrics as any)?.active_papers)
                    ? parseActiveHostPapers(existingMetrics)
                    : null;
                setPaperMaxOverrides({
                    ...(savedHostPapers.first_test?.max ? { first_test: savedHostPapers.first_test.max } : {}),
                    ...(savedHostPapers.second_test?.max ? { second_test: savedHostPapers.second_test.max } : {}),
                    ...(savedHostPapers.examination?.max ? { examination: savedHostPapers.examination.max } : {}),
                });
                if (savedActiveList && savedActiveList.length === 1 && savedActiveList[0] === 'examination') {
                    setHostPaperScope('exam_only');
                } else if (savedActiveList && savedActiveList.length === 1) {
                    setHostPaperScope('one_test_only');
                } else if (savedActiveList && savedActiveList.length === 2 && savedActiveList.includes('examination')) {
                    setHostPaperScope('one_test_exam');
                } else {
                    setHostPaperScope('auto');
                }
                const hostTotal = hostSchoolTotal(hostPapers, savedActiveList ?? inferRecordedHostPapers(hostPapers));
                const hostPaperExamIds = mergeHostPaperExamIds(
                    pickHostPaperExamIds(
                        filterCbtExamsByAcademicTerm(
                            (examRes.data || []) as any[],
                            targetTermId,
                            termBounds,
                            { includeUntagged: true },
                        ),
                        { classId: targetClassId, courseId: evidenceCourseId },
                    ),
                    pickHostPaperExamIds(
                        scopedCbt.map((row: any) => ({
                            id: row?.cbt_exams?.id,
                            title: row?.cbt_exams?.title,
                            metadata: row?.cbt_exams?.metadata,
                            class_id: row?.cbt_exams?.class_id,
                            course_id: row?.cbt_exams?.course_id,
                            end_time: row?.end_time,
                        })),
                        { classId: targetClassId, courseId: evidenceCourseId },
                    ),
                );
                const writtenExamPcts = ((writtenExamRes?.data ?? []) as any[])
                    .filter((w: any) => {
                        const ex = Array.isArray(w.exams) ? w.exams[0] : w.exams;
                        const exactClassMatch = Boolean(targetClassId && ex?.class_id && ex.class_id === targetClassId);
                        if (!exactClassMatch) {
                            if (evidenceCourseId && ex?.course_id && ex.course_id !== evidenceCourseId) return false;
                            if (targetClassId && ex?.class_id && ex.class_id !== targetClassId) return false;
                        }
                        // Guard against prior-academic-year written exam attempts bleeding into this term
                        if (w.created_at) {
                            const attemptMs = Date.parse(w.created_at);
                            const minIso = termBounds?.start_date || sessionBoundary.sessionStartIso;
                            if (Number.isFinite(attemptMs) && minIso) {
                                const minMs = Date.parse(minIso);
                                if (Number.isFinite(minMs) && attemptMs < minMs) return false;
                            }
                        }
                        return true;
                    })
                    .map((w: any) => {
                        if (typeof w.percentage === 'number' && !Number.isNaN(w.percentage)) return Math.round(w.percentage);
                        if (typeof w.score === 'number' && typeof w.total_points === 'number' && w.total_points > 0) {
                            return Math.round((w.score / w.total_points) * 100);
                        }
                        return null;
                    })
                    .filter((v): v is number => v !== null);
                const writtenExamBest = writtenExamPcts.length > 0 ? Math.max(...writtenExamPcts) : 0;
                const cbtScore = Math.max(hostApplied.theory, writtenExamBest);
                const pendingCbtRows = scopedCbt.filter((row: any) => !isScoreReadyCbt(row));
                const pendingCbt = pendingCbtRows.length;
                const firstPendingRow = pendingCbtRows.find((row: any) => row?.id && row?.cbt_exams?.id) ?? null;
                const asgnGrades = subRes.data?.filter((x: any) => x.grade != null).map(assignmentPctOf) as number[] || [];
                const assignmentAvg = asgnGrades.length > 0
                    ? Math.round(asgnGrades.reduce((a, b) => a + b, 0) / asgnGrades.length)
                    : 0;
                const totalAsgn = allAssignments.data?.length || 0;
                const gradedAsgn = subRes.data?.length || 0;
                const assignmentPct = totalAsgn > 0 ? Math.round((gradedAsgn / totalAsgn) * 100) : 0;
                // Evaluation score = best CBT score where exam_type = 'evaluation'
                const evalScore = hostApplied.assessment;
                const projectCount = (labRes.data?.length || 0) + (portfolioRes.data?.length || 0);

                setStudentStats({
                    attendance: attRes.data?.length || 0,
                    totalSessions: sessionIds.length,
                    assignments: gradedAsgn,
                    totalAssignments: totalAsgn,
                    cbtScore,
                    assignmentAvg,
                    evalScore,
                    assignmentPct,
                    projects: projectCount,
                    pendingCbt,
                    pendingCbtSessionId: firstPendingRow?.id ? String(firstPendingRow.id) : null,
                    pendingCbtExamId: firstPendingRow?.cbt_exams?.id ? String(firstPendingRow.cbt_exams.id) : null,
                    pendingCbtTitle: firstPendingRow?.cbt_exams?.title ? String(firstPendingRow.cbt_exams.title) : null,
                    firstTest: hostPapers.first_test?.percent ?? null,
                    secondTest: hostPapers.second_test?.percent ?? null,
                    examination: hostPapers.examination?.percent ?? null,
                    hostTotal: hostTotal?.percent ?? null,
                    hostPapers,
                    hostTotalMark: hostTotal,
                    hostPaperExamIds,
                });

                // Statistics assist the teacher, but Write never converts activity
                // counts into marks. Academic Auto-fill owns evidence calculation;
                // a new typed report deliberately starts blank.
            } catch { /* silent fail */ } finally {
                setFetchingStats(false);
            }
        } catch (error) {
            ++selectionVersion.current;
            skipAutoPickRef.current = true;
            setSelectedStudent(null);
            setExistingReport(null);
            snapForm.current = null;
            setIsDirty(false);
            setStep('pick');
            setError(error instanceof Error ? error.message : 'Your saved report could not be opened. Please choose the student again.');
        } finally {
            openingReport.current = false;
            setOpeningStudentName(null);
            setLoadingHistory(false);
            isHydrating.current = false;
        }
    }

    const effectiveWeighting = resolveEffectiveScoreWeights(gradingSchemes, {
        schoolId: sessionConfig.school_id || (selectedStudent as any)?.school_id || profile?.school_id || null,
        courseId: sessionConfig.course_id || null,
        termId: sessionConfig.term_id || null,
    });
    const weightPct = (key: keyof typeof effectiveWeighting.weights) => scoreWeightPercent(effectiveWeighting.weights, key);
    const reportScoreAuthority = scoreAuthorityFromStanding(
        schools.find((school) => school.id === (sessionConfig.school_id || (selectedStudent as any)?.school_id))?.programme_standing,
    );

    const isAutomaticDraft = existingReport?.calculation_mode === 'automatic' && !existingReport?.is_published;

    useEffect(() => {
        if (!existingReport?.id) return;
        if (autoFillEditConfirmedRef.current && autoFillEditConfirmedRef.current !== existingReport.id) {
            autoFillEditConfirmedRef.current = null;
        }
    }, [existingReport?.id]);

    const guardAutomaticScoreEdit = useCallback((apply: () => void, fieldKey?: keyof typeof form) => {
        if (!isAutomaticDraft) {
            apply();
            return;
        }
        // If the field is currently unset, filling it is adding missing evidence, not destroying existing auto-fill
        if (fieldKey && isUnsetScore(form[fieldKey])) {
            apply();
            return;
        }
        if (autoFillEditConfirmedRef.current === existingReport?.id) {
            apply();
            return;
        }
        pendingScoreEditRef.current = apply;
        setAutoFillEditPromptOpen(true);
    }, [existingReport?.id, isAutomaticDraft, form]);

    const confirmAutomaticScoreEdit = useCallback(() => {
        if (existingReport?.id) autoFillEditConfirmedRef.current = existingReport.id;
        setAutoFillEditPromptOpen(false);
        setExistingReport((prev) => (prev ? { ...prev, calculation_mode: 'manual' } : prev));
        pendingScoreEditRef.current?.();
        pendingScoreEditRef.current = null;
    }, [existingReport?.id]);

    const cancelAutomaticScoreEdit = useCallback(() => {
        setAutoFillEditPromptOpen(false);
        pendingScoreEditRef.current = null;
    }, []);

    // Smart proportional academic weighting: 1, 2, or 3+ academic scores compute cleanly out of 100,
    // while Attendance stays as a separate Habit Indicator and never dilutes the academic grade.
    const derivedStandardResult = deriveProgressReportResult({
        theory_score: parseOptionalScore(form.theory_score),
        practical_score: parseOptionalScore(form.practical_score),
        attendance_score: parseOptionalScore(form.attendance_score),
        participation_score: parseOptionalScore(form.participation_score),
        engagement_metrics: {
            classwork_score: parseOptionalScore(form.classwork_score),
            assessment_score: parseOptionalScore(form.assessment_score),
        },
    }, effectiveWeighting.weights, { academicOnly: true });
    const rawOverallScore = derivedStandardResult.overallScore;

    const effectiveActiveHostPapers: HostAssessmentKind[] = (() => {
        if (hostPaperScope === 'exam_only') return ['examination'];
        if (hostPaperScope === 'one_test_only') {
            return studentStats.hostPapers.second_test && !studentStats.hostPapers.first_test
                ? ['second_test']
                : ['first_test'];
        }
        if (hostPaperScope === 'one_test_exam') {
            return studentStats.hostPapers.second_test && !studentStats.hostPapers.first_test
                ? ['second_test', 'examination']
                : ['first_test', 'examination'];
        }
        if (hostPaperScope === 'three_papers') return [...ALL_HOST_ASSESSMENT_KINDS];
        const recorded = inferRecordedHostPapers(studentStats.hostPapers);
        return recorded.length > 0 ? recorded : [...ALL_HOST_ASSESSMENT_KINDS];
    })();
    const visibleHostPaperKinds: HostAssessmentKind[] =
        hostPaperScope === 'auto' || hostPaperScope === 'three_papers'
            ? [...ALL_HOST_ASSESSMENT_KINDS]
            : effectiveActiveHostPapers;
    const effectiveHostTotalMark = hostSchoolTotal(studentStats.hostPapers, effectiveActiveHostPapers);
    const effectiveHostTotalPct = effectiveHostTotalMark?.percent ?? null;

    const hasEnteredHostPapers = inferRecordedHostPapers(studentStats.hostPapers).length > 0;
    const useActualPaperBoard = reportScoreAuthority === 'host_school' || hasEnteredHostPapers;

    const overallScore = useActualPaperBoard
        ? (effectiveHostTotalPct ?? 0)
        : rawOverallScore;

    const standardScoreKeys = [
        'theory_score',
        'classwork_score',
        'practical_score',
        'attendance_score',
        'participation_score',
        'assessment_score',
    ] as const;

    const filledScoresCount = useActualPaperBoard
        ? effectiveActiveHostPapers.filter((k) => studentStats.hostPapers[k] != null).length
        : standardScoreKeys.filter((k) => !isUnsetScore(form[k])).length;

    const totalScoresCount = useActualPaperBoard
        ? effectiveActiveHostPapers.length
        : Math.max(1, filledScoresCount || 6);
    const isAllScoresFilled = useActualPaperBoard
        ? hostPapersComplete(studentStats.hostPapers, effectiveActiveHostPapers)
        : filledScoresCount > 0;
    const isPartiallyFilled = filledScoresCount > 0 && !isAllScoresFilled;
    const hostPaperRows = visibleHostPaperKinds.map((kind) => {
        const examId = studentStats.hostPaperExamIds[kind];
        return {
            kind,
            label: hostPaperLabel(kind),
            mark: studentStats.hostPapers[kind],
            suggestedMax: SUGGESTED_HOST_PAPER_MAX[kind],
            examId,
            href: hostPaperEntryHref({
                kind,
                examId,
                classId: sessionConfig.class_id,
                courseId: sessionConfig.course_id,
                programId: sessionProgramId,
                schoolId: sessionConfig.school_id,
                studentId: selectedStudent?.id,
                from: 'write',
            }),
            action: hostPaperEntryLabel(examId),
        };
    });

    // Inline updater for 1st Test, 2nd Test, and Examination right inside Result Builder
    const updateInlineHostPaper = (kind: HostAssessmentKind, earnedRaw: string, maxOverride?: number) => {
        guardAutomaticScoreEdit(() => {
            const currentMark = studentStats.hostPapers[kind];
            const ceiling = maxOverride ?? currentMark?.max ?? paperMaxOverrides[kind] ?? SUGGESTED_HOST_PAPER_MAX[kind];
            const trimmed = earnedRaw.trim();
            const nextMark = trimmed === '' ? null : markFromEarned(Number(trimmed), ceiling);
            const nextPapers: HostPaperMarks = {
                ...studentStats.hostPapers,
                [kind]: nextMark,
            };
            const nextTotal = hostSchoolTotal(nextPapers);
            setStudentStats((prev) => ({
                ...prev,
                hostPapers: nextPapers,
                firstTest: nextPapers.first_test?.percent ?? null,
                secondTest: nextPapers.second_test?.percent ?? null,
                examination: nextPapers.examination?.percent ?? null,
                hostTotal: nextTotal?.percent ?? null,
                hostTotalMark: nextTotal,
            }));
            if (reportScoreAuthority !== 'host_school') {
                if (kind === 'examination') {
                    setForm((f) => ({
                        ...f,
                        theory_score: nextMark ? String(nextMark.percent) : '',
                    }));
                } else {
                    const t1 = nextPapers.first_test;
                    const t2 = nextPapers.second_test;
                    const earnedSum = (t1?.earned ?? 0) + (t2?.earned ?? 0);
                    const maxSum = (t1 ? t1.max : 0) + (t2 ? t2.max : 0);
                    const testPct = maxSum > 0 ? Math.round((earnedSum / maxSum) * 100) : null;
                    setForm((f) => ({
                        ...f,
                        assessment_score: testPct !== null ? String(testPct) : '',
                    }));
                }
            }
            setIsDirty(true);
        });
    };

    const combinedTestAvg = (() => {
        const t1 = studentStats.firstTest;
        const t2 = studentStats.secondTest;
        if (t1 != null && t2 != null) return Math.round((t1 + t2) / 2);
        if (t1 != null) return t1;
        if (t2 != null) return t2;
        return studentStats.evalScore > 0 ? studentStats.evalScore : null;
    })();

    const smartExamScore = studentStats.examination != null
        ? studentStats.examination
        : studentStats.cbtScore > 0
            ? studentStats.cbtScore
            : null;

    // ── WAEC grade code (A1–F9) for display and save ─────────────────────────
    const overallGradeObj = reportGrade(overallScore); // kept for Standard report card
    const overallGradeLetter = overallGradeObj.g;      // e.g. "A", "B" etc.
    // WAEC code for ModernReportCard:
    const waecCode = getWAECGrade(overallScore).code;
    const growthRecommendations = buildGrowthRecommendations({
        studentName: form.student_name,
        courseName: sessionConfig.course_name,
        currentModule: form.student_current_module || sessionConfig.current_module,
        nextModule: form.student_next_module || sessionConfig.next_module,
        theory: parseScoreForDisplay(form.theory_score),
        classwork: parseScoreForDisplay(form.classwork_score),
        practical: parseScoreForDisplay(form.practical_score),
        assignments: parseScoreForDisplay(form.attendance_score),
        attendance: parseScoreForDisplay(form.participation_score),
        assessment: parseScoreForDisplay(form.assessment_score),
        assignmentCompletion: studentStats.totalAssignments > 0 ? studentStats.assignmentPct : undefined,
    });

    // Preemptive AI Narrative Generation
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || loading || saving || generating) return;

        // Only run if either field needs drafting
        const needsStrengths = !form.key_strengths.trim();
        const needsGrowth = !form.areas_for_growth.trim();

        if (!needsStrengths && !needsGrowth) return;

        // Ensure at least one valid score is present before drafting feedback
        const hasScores = filledScoresCount > 0 && overallScore > 0;
        if (!hasScores) return;

        const triggerPreemptiveAI = async () => {
            const currentStudentId = selectedStudent.id;
            try {
                setGenerating(needsStrengths ? 'key_strengths' : 'areas_for_growth');
                const res = await apiFetch('/api/ai/generate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        type: 'report-feedback',
                        topic: sessionConfig.current_module || sessionConfig.course_name || 'STEM & Coding',
                        courseName: sessionConfig.course_name || '',
                        studentName: form.student_name || 'The Student',
                        gender: form.gender || null,
                        gradeLevel: form.section_class || 'General Academic',
                        theoryScore: reportScoreAuthority === 'host_school' ? (studentStats.examination ?? overallScore) : parseScoreForDisplay(form.theory_score),
                        classworkScore: parseScoreForDisplay(form.classwork_score),
                        practicalScore: parseScoreForDisplay(form.practical_score),
                        attendanceScore: parseScoreForDisplay(form.attendance_score),
                        participationScore: parseScoreForDisplay(form.participation_score),
                        assessmentScore: reportScoreAuthority === 'host_school' ? (combinedTestAvg ?? overallScore) : parseScoreForDisplay(form.assessment_score),
                        overallScore,
                        overallGrade: waecCode,
                        proficiencyLevel: form.proficiency_level,
                        participationGrade: form.participation_grade || '',
                        projectsGrade: form.projects_grade || '',
                        homeworkGrade: form.homework_grade || '',
                        recommendations: growthRecommendations.slice(0, 2).map(r => r.text),
                    }),
                });

                if (res.ok) {
                    const result = await res.json();
                    const aiData = result.data || {};
                    const rawStrengths = aiData.key_strengths || '';
                    const rawGrowth = aiData.areas_for_growth || '';

                    setForm(f => {
                        if (selectedStudent.id !== currentStudentId) return f;
                        const updates: Partial<typeof f> = {};
                        if (needsStrengths && !f.key_strengths.trim() && rawStrengths) {
                            updates.key_strengths = compactStrengthText(limitStudentNameMentions(rawStrengths, f.student_name));
                        }
                        if (needsGrowth && !f.areas_for_growth.trim() && rawGrowth) {
                            updates.areas_for_growth = compactGrowthText(limitStudentNameMentions(rawGrowth, f.student_name));
                        }
                        return { ...f, ...updates };
                    });
                }
            } catch (err) {
                console.error('Preemptive AI comment generation failed', err);
                if (needsGrowth) {
                    setForm(f => f.areas_for_growth.trim() ? f : {
                        ...f,
                        areas_for_growth: compactGrowthText(composeGrowthRecommendations(growthRecommendations.slice(0, 2))),
                    });
                }
            } finally {
                setGenerating(null);
            }
        };

        const timer = setTimeout(triggerPreemptiveAI, 1500);
        return () => clearTimeout(timer);
    }, [selectedStudent?.id, step, form.theory_score, form.practical_score, form.classwork_score, form.assessment_score, form.attendance_score, form.participation_score, overallScore, overallGradeLetter]);

    const returnToResultsHref = useMemo(() => {
        const p = new URLSearchParams();
        if (selectedStudent?.id) p.set('student', selectedStudent.id);
        else if (prefStudentId) p.set('student', prefStudentId);
        if (existingReport?.id) p.set('report', existingReport.id);
        if (sessionConfig.report_term) p.set('term', sessionConfig.report_term);
        if (sessionConfig.report_period) p.set('year', sessionConfig.report_period);
        if (sessionConfig.class_id) p.set('class_id', sessionConfig.class_id);
        if (sessionConfig.school_id) p.set('school_id', sessionConfig.school_id);
        const qs = p.toString();
        return qs ? `/dashboard/results?${qs}` : '/dashboard/results';
    }, [selectedStudent?.id, prefStudentId, existingReport?.id, sessionConfig.report_term, sessionConfig.report_period, sessionConfig.class_id, sessionConfig.school_id]);

    const returnToPrepareHref = useMemo(() => {
        const p = new URLSearchParams();
        if (selectedStudent?.id) p.set('student', selectedStudent.id);
        else if (prefStudentId) p.set('student', prefStudentId);
        if (sessionConfig.class_id) p.set('class_id', sessionConfig.class_id);
        else if (prefClassId) p.set('class_id', prefClassId);
        if (sessionConfig.course_id) p.set('course_id', sessionConfig.course_id);
        const qs = p.toString();
        return qs ? `/dashboard/academic/results?${qs}` : '/dashboard/academic/results';
    }, [selectedStudent?.id, prefStudentId, sessionConfig.class_id, prefClassId, sessionConfig.course_id]);

    const scoreValue = (value: string) => Number.parseFloat(value);
    const scoreReady = (value: string) => !isUnsetScore(value) && Number.isFinite(scoreValue(value)) && scoreValue(value) >= 0 && scoreValue(value) <= 100;
    const optionalScoreBad = (value: string) => !isUnsetScore(value) && !scoreReady(value);
    const publishQualityIssues = (() => {
        const issues: string[] = [];
        if (reportScoreAuthority === 'host_school' && !hostPapersComplete(studentStats.hostPapers, effectiveActiveHostPapers)) {
            const labelList = effectiveActiveHostPapers.map((k) => hostPaperLabel(k)).join(' and ');
            issues.push(`Enter ${labelList} mark${effectiveActiveHostPapers.length === 1 ? '' : 's'} before publishing.`);
        }
        const isManual = selectedStudent?.id?.startsWith('manual-') || selectedStudent?.id?.startsWith('students-');
        const hasSchoolPeriod = isSchoolSection(sessionConfig.school_section)
            ? !!(sessionConfig.report_term && sessionConfig.report_period && hasChosenClass && sessionConfig.course_id)
            : !!sessionConfig.course_duration;

        if (!selectedStudent) issues.push('Select a portal student.');
        if (isManual) issues.push('Use a portal-linked student, not a manual/pre-portal entry.');
        if (!form.student_name.trim()) issues.push('Student name is required.');
        if (!(form.section_class || sessionConfig.section_class || selectedStudent?.section_class)) issues.push('Class/section is required.');
        if (!sessionConfig.school_section) issues.push('Choose a report context.');
        if (!hasSchoolPeriod && isSchoolSection(sessionConfig.school_section)) {
            if (!sessionConfig.report_term || !sessionConfig.report_period) issues.push('Term and academic year are required.');
            if (!hasChosenClass) issues.push('Section/class is required.');
            if (!sessionConfig.course_id) issues.push('Course is required.');
        }
        if (!hasSchoolPeriod && !isSchoolSection(sessionConfig.school_section)) issues.push('Cohort duration is required.');
        if (!sessionConfig.course_id || !sessionConfig.course_name.trim()) issues.push('Course is required.');
        if (!sessionConfig.instructor_name.trim()) issues.push('Instructor name is required.');
        if (!sessionConfig.report_date) issues.push('Report date is required.');
        if (reportScoreAuthority !== 'host_school' && optionalScoreBad(form.theory_score)) issues.push('Examination score must be 0-100.');
        if (optionalScoreBad(form.classwork_score)) issues.push('Classwork score must be 0-100.');
        if (optionalScoreBad(form.practical_score)) issues.push('Practical score must be 0-100.');
        if (optionalScoreBad(form.attendance_score)) issues.push('Assignment score must be 0-100.');
        if (optionalScoreBad(form.participation_score)) issues.push('Attendance score must be 0-100.');
        if (reportScoreAuthority !== 'host_school' && optionalScoreBad(form.assessment_score)) issues.push('Test / CA score must be 0-100.');
        if (reportScoreAuthority !== 'host_school' && filledScoresCount === 0) {
            issues.push('Enter at least one Test, Examination, or Coursework score before publishing.');
        }
        if (!form.key_strengths.trim()) issues.push('Key strengths comment is required.');
        if (!form.areas_for_growth.trim()) issues.push('Areas for growth comment is required.');
        return issues;
    })();
    const reportIsPublished = Boolean(existingReport?.is_published);
    const canPublishReport = !reportIsPublished && publishQualityIssues.length === 0;

    // ── Save report ───────────────────────────────────────────────────────────
    const handleSave = async (publish = false) => {
        if (openingReport.current) return false;
        if (!selectedStudent) return false;
        if (existingReport?.is_published) {
            setError('This report is published and locked. Open Publish & Share, unpublish it, then return to Write to make corrections.');
            return false;
        }
        if (publish) setPublishing(true); else setSaving(true);
        setError(''); setSuccess('');

        const isManual = selectedStudent.id?.startsWith('manual-') || selectedStudent.id?.startsWith('students-');
        if (isManual) {
            setError('This student needs a portal account before a progress report can be saved.');
            setSaving(false);
            setPublishing(false);
            return false;
        }
        if (publish && publishQualityIssues.length > 0) {
            setError(`Cannot publish yet: ${publishQualityIssues[0]}`);
            setSaving(false);
            setPublishing(false);
            return false;
        }

        try {
            const payload = {
                student_id: selectedStudent.id,
                school_id: sessionConfig.school_id || (selectedStudent as any).school_id || profile?.school_id || null,
                course_id: sessionConfig.course_id || null,
                student_name: form.student_name,
                gender: form.gender || null,
                school_name: sessionConfig.school_name || (selectedStudent as any).school_name || null,
                section_class: form.section_class || sessionConfig.section_class || (selectedStudent as any).section_class || null,
                // CLASS (grade) — isolated from SECTION (section_class/cohort), inferred cleanly when unset.
                student_grade:
                    resolveReportClassIdentity({
                        studentGrade: profileGrade || (selectedStudent as any).grade || (selectedStudent as any).grade_level,
                        sectionClass: form.section_class || sessionConfig.section_class || (selectedStudent as any).section_class,
                    }).classLabel || null,
                course_name: sessionConfig.course_name,
                report_date: sessionConfig.report_date,
                report_term: sessionConfig.report_term,
                report_period: sessionConfig.report_period || null,
                term_id: sessionConfig.term_id || null,
                instructor_name: sessionConfig.instructor_name,
                current_module: form.student_current_module || sessionConfig.current_module || null,
                next_module: form.student_next_module || sessionConfig.next_module || null,
                learning_milestones: sessionConfig.learning_milestones,
                course_duration: sessionConfig.course_duration || null,
                theory_score: reportScoreAuthority === 'host_school' ? null : parseOptionalScore(form.theory_score),
                practical_score: parseOptionalScore(form.practical_score),
                attendance_score: parseOptionalScore(form.attendance_score),
                participation_grade: form.participation_grade,
                projects_grade: form.projects_grade,
                homework_grade: form.homework_grade,
                overall_grade: waecCode,
                overall_score: overallScore,
                key_strengths: compactStrengthText(limitStudentNameMentions(form.key_strengths, form.student_name)) || null,
                areas_for_growth: compactGrowthText(limitStudentNameMentions(form.areas_for_growth, form.student_name)) || null,
                has_certificate: forceCertificate || overallScore >= 45,
                certificate_text: overallScore >= 45
                    ? `This document officially recognizes that ${form.student_name} has successfully completed the intensive study programme in ${sessionConfig.course_name || 'the enrolled course'}.`
                    : null,
                course_completed: overallScore >= 45 ? `Completed — ${sessionConfig.report_term}` : null,
                proficiency_level: form.proficiency_level as 'beginner' | 'intermediate' | 'advanced',
                photo_url: form.photo_url || null,
                // Payment / school section fields
                school_section: sessionConfig.school_section || null,
                fee_label: sessionConfig.fee_label || null,
                fee_amount: sessionConfig.fee_amount || null,
                fee_status: form.fee_status || null,
                show_payment_notice: form.show_payment_notice,
                participation_score: parseOptionalScore(form.participation_score),
                engagement_metrics: {
                    classwork_score: parseOptionalScore(form.classwork_score),
                    assessment_score: reportScoreAuthority === 'host_school' ? null : parseOptionalScore(form.assessment_score),
                    score_authority: reportScoreAuthority,
                    programme_standing: reportScoreAuthority === 'host_school' ? 'compulsory' : 'optional',
                    examScore: studentStats.cbtScore,
                    testAvg: studentStats.assignmentAvg,
                    assignmentCompletion: studentStats.assignmentPct,
                    projectsCompleted: studentStats.projects,
                    ...(useActualPaperBoard
                        ? hostAssessmentMetricFields(studentStats.hostPapers, effectiveActiveHostPapers)
                        : { active_components: derivedStandardResult.activeComponents }),
                },
            };

            const res = await apiFetch('/api/progress-reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...payload,
                    existing_id: existingReport?.id ?? null,
                    expected_updated_at: existingReport?.updated_at ?? null,
                    // Keep a deliberately chosen prior session instead of rolling it to
                    // live. Without this the builder writes up a finished term correctly
                    // right up to the day the calendar turns over, then silently refiles
                    // it into the new session — the Third Term reports a school writes in
                    // September would land in First Term of the next year.
                    allow_backfill: isStaleAcademicSession(payload.report_term, payload.report_period) || Boolean(prefReportId),
                }),
            });
            const j = await res.json();
            if (!res.ok) throw new Error(j.error || 'Failed to save');
            const savedReportId = j.data?.id ?? existingReport?.id;
            const savedVerificationCode = j.data?.verification_code ?? existingReport?.verification_code ?? null;
            const savedUpdatedAt = j.data?.updated_at ?? existingReport?.updated_at ?? null;
            setExistingReport(prev => ({
                ...(prev ?? {}),
                ...payload,
                id: savedReportId,
                verification_code: savedVerificationCode,
                updated_at: savedUpdatedAt,
                calculation_mode: 'manual',
            } as unknown as StudentReport));
            if (!publish && !reportedIds.has(selectedStudent.id)) {
                setDraftedIds(current => new Set(current).add(selectedStudent.id));
            }

            let deliveryStatus: string | null = null;
            if (publish && savedReportId && !isManual) {
                const publishRes = await apiFetch(`/api/progress-reports/${savedReportId}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        is_published: true,
                        expected_updated_at: savedUpdatedAt,
                    }),
                });
                const publishJson = await publishRes.json().catch(() => ({}));
                if (!publishRes.ok) {
                    throw new Error(publishJson.error || 'The report draft was saved, but publication did not complete. Please try Publish again.');
                }
                deliveryStatus = publishJson.delivery?.status ?? null;
                setExistingReport(prev => ({
                    ...(prev ?? {}),
                    ...(publishJson.data ?? {}),
                    is_published: true,
                } as StudentReport));
                setReportedIds(current => new Set(current).add(selectedStudent.id));
                setDraftedIds(current => {
                    const next = new Set(current);
                    next.delete(selectedStudent.id);
                    return next;
                });
            }

            setSuccessMsg(
                publish
                    ? deliveryStatus === 'delivery_failed'
                        ? 'Report published, but family alert recovery could not be recorded. Use the Results sharing tools or contact an administrator.'
                        : deliveryStatus === 'recovery_required' || deliveryStatus === 'partial'
                            ? 'Report published. One or more family alerts are safely queued for recovery.'
                            : 'Report published — visible to the student and family alerts queued.'
                    : 'Draft saved!',
            );
            if (publish) setForm(f => ({ ...f, is_published: true }));
            snapForm.current = { ...form, is_published: publish ? true : form.is_published };
            setIsDirty(false);
            if (publish) setHasPreviewedCurrentReport(true);
            return true;
        } catch (err: any) {
            setError(err.message ?? 'Failed to save');
            return false;
        } finally {
            setSaving(false); setPublishing(false);
        }
    };

    const returnToRoster = async () => {
        if (openingReport.current || saving || publishing) return;
        ++selectionVersion.current;
        if (isDirty) {
            const saved = await handleSave(false);
            if (!saved) return;
            setSuccessMsg(fromPrepare ? 'Draft saved — back to Auto-fill' : fromResults ? 'Draft saved — back to Publish' : 'Draft saved — back to roster');
        }
        if (fromPrepare) {
            router.push(returnToPrepareHref);
            return;
        }
        if (fromResults) {
            router.push(returnToResultsHref);
            return;
        }
        skipAutoPickRef.current = true;
        setSelectedStudent(null);
        setExistingReport(null);
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setCurrentStudentIdx(-1);
        setStep('pick');
        setEditSearch('');
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('student');
            url.searchParams.delete('report');
            window.history.replaceState(null, '', `${url.pathname}${url.search}`);
        }
    };

    const reusePastReportRemarks = (past: StudentReport) => {
        const strengths = past.key_strengths || '';
        const growth = past.areas_for_growth || '';
        const nextMod = past.next_module || '';
        const curMod = past.current_module || '';

        setForm(f => ({
            ...f,
            key_strengths: strengths || f.key_strengths,
            areas_for_growth: growth || f.areas_for_growth,
            student_next_module: nextMod || f.student_next_module,
            student_current_module: curMod || f.student_current_module,
        }));
        setIsDirty(true);
        setSuccessMsg(`Remarks from ${past.report_term || 'previous term'}${past.report_period ? ` (${past.report_period})` : ''} copied into current draft.`);
        setShowHistoryPanel(false);
        if (viewingHistoryReport) setViewingHistoryReport(null);
    };

    function prepareNextClass() {
        if (openingReport.current) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        ++selectionVersion.current;
        const finishedClassName = sessionConfig.section_class;
        sessionStudents.current = [];
        setSelectedStudent(null);
        setExistingReport(null);
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setQuickTableOpen(false);
        setPaperMaxOverrides({});
        setHostPaperScope('auto');
        setImportedClassEntries(null);
        setParentNotifySummary(null);
        setClassFilter('');
        setGradeFilter('');
        setSearch('');
        setEditSearch('');
        setOverrideFilters(false);
        setSessionProgramId('');
        setCourseConfirmationKey('');
        setSessionDone(false);
        setResumedSession(false);
        setSessionExpanded(true);
        skipAutoPickRef.current = false;
        setSessionConfig(current => ({
            ...current,
            class_id: '',
            section_class: '',
            course_id: '',
            course_name: '',
            current_module: '',
            next_module: '',
            learning_milestones: [],
        }));
        if (typeof window !== 'undefined') {
            window.history.replaceState(null, '', '/dashboard/reports/builder');
        }
        setStep('session');
        setSuccessMsg(finishedClassName
            ? `${finishedClassName} closed. Select your next class.`
            : 'Select a class to continue.');
    }

    /** Completely clears cached browser seat and resets to the current term/session so a teacher can start afresh cleanly. */
    function startFreshSession() {
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        ++selectionVersion.current;
        if (typeof window !== 'undefined' && profile?.id) {
            try {
                localStorage.removeItem(writerSessionStorageKey(profile.id));
            } catch {
                /* ignore storage restrictions */
            }
        }
        sessionStudents.current = [];
        setSelectedStudent(null);
        setExistingReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setQuickTableOpen(false);
        setClassFilter('');
        setGradeFilter('');
        setSearch('');
        setEditSearch('');
        setOverrideFilters(false);
        setSessionProgramId('');
        setCourseConfirmationKey('');
        setPeriodUnlocked(false);
        setSessionDone(false);
        setResumedSession(false);
        setSessionExpanded(false);
        setError('');
        setStorageWarning(null);
        skipAutoPickRef.current = false;
        setSessionConfig({
            school_id: '',
            school_name: '',
            class_id: '',
            term_id: '',
            section_class: '',
            course_id: '',
            course_name: '',
            instructor_name: profile?.full_name || '',
            report_term: getCurrentTermLabel(),
            report_period: getCurrentAcademicYear(),
            report_date: new Date().toISOString().split('T')[0],
            current_module: '',
            next_module: '',
            learning_milestones: [],
            school_section: 'school',
            course_duration: '',
            show_payment_notice: false,
            fee_label: 'Term Fee',
            fee_amount: '',
        });
        setStep('session');
        router.replace('/dashboard/reports/builder', { scroll: false });
        setSuccessMsg('Started fresh for the current term. Tap any class below to begin.');
    }
    // ── Save & move to next student ───────────────────────────────────────────
    async function saveAndNext(publish = false) {
        if (isDirty || publish) {
            const saved = await handleSave(publish);
            if (!saved) return;
        }
        const navList = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
        const nextIdx = currentStudentIdx + 1;
        if (nextIdx < navList.length) {
            await selectStudent(navList[nextIdx] as PortalUser, nextIdx);
            if (typeof window !== 'undefined') { window.scrollTo({ top: 0, behavior: 'smooth' }); }
        } else {
            prepareNextClass();
        }
    }

    // ── AI generate ───────────────────────────────────────────────────────────
    const handleAIGenerate = async (field: 'key_strengths' | 'areas_for_growth' | 'participation_grade' | 'projects_grade' | 'homework_grade') => {
        setGenerating(field);
        setError('');
        try {
            const { attendance, totalSessions, assignments, totalAssignments } = studentStats;
            const attPct = totalSessions > 0 ? (attendance / totalSessions) * 100 : 0;
            const assigPct = totalAssignments > 0 ? (assignments / totalAssignments) * 100 : 0;

            // Technical qualifiers are logic-based for accuracy
            if (['participation_grade', 'projects_grade', 'homework_grade'].includes(field)) {
                await new Promise(r => setTimeout(r, 600)); // Brief delay for UX

                let prefix = '';
                const currentText = (form as any)[field] || '';
                if (currentText && currentText !== 'Good' && !currentText.includes('Completed') && !currentText.includes('Attended')) {
                    prefix = `${currentText} — `;
                } else if (field !== 'participation_grade' && sessionConfig.current_module) {
                    prefix = `${sessionConfig.current_module} — `;
                }

                const responses: Record<string, string> = {
                    participation_grade: `${prefix}${attendance}/${totalSessions} Meetings Attended (${attPct >= 80 ? 'Excellent' : attPct >= 60 ? 'Active' : 'Moderate'})`,
                    projects_grade: `${prefix}${assignments}/${totalAssignments} Lab Tasks Completed (${assigPct >= 90 ? 'Outstanding' : assigPct >= 70 ? 'Proficient' : 'Developing'})`,
                    homework_grade: `${prefix}${Math.round(assigPct)}% Assignment Completion Rate — ${assigPct >= 80 ? 'Reliable' : 'Inconsistent'}`,
                };
                setForm(f => ({ ...f, [field]: (responses as any)[field] }));
                setSuccessMsg(`Realistic ${(field as string).replace('_grade', '')} generated!`);
                return;
            }

            // Qualitative evaluation uses actual AI with a concise fallback system
            const evaluationField = field as 'key_strengths' | 'areas_for_growth';
            const topic = sessionConfig.current_module || sessionConfig.course_name || 'the course';
            const perfWord = overallScore >= 80 ? 'excellent' : overallScore >= 65 ? 'very good' : overallScore >= 50 ? 'satisfactory' : 'fair';
            const fallbackThemes = {
                key_strengths: [
                    `${form.student_name} has demonstrated ${perfWord} performance this term and shows consistent enthusiasm in ${topic} activities. Their positive attitude towards learning is commendable.`,
                    `${form.student_name} shows a sound understanding of ${topic} and completes tasks with care and commitment. We are pleased with the steady progress made this term.`,
                    `This term, ${form.student_name} has worked diligently in ${topic} and shown notable improvement. Their practical engagement and classroom conduct stand out positively.`,
                ],
                areas_for_growth: [
                    `${form.student_name} is encouraged to spend more time practising ${topic} concepts at home to build greater confidence. Regular review of class notes will make a meaningful difference.`,
                    `We encourage ${form.student_name} to ask questions whenever topics are unclear and to engage more actively during lessons. Consistent effort in assignments will support stronger overall results.`,
                    `${form.student_name} will benefit from focusing on accuracy and attention to detail in ${topic} work. With continued dedication, we look forward to even better outcomes next term.`,
                ]
            };

            const getWarehouseFallback = (type: 'key_strengths' | 'areas_for_growth') => {
                const p = generatePredictiveComments({
                    studentName: form.student_name,
                    gender: form.gender,
                    topic: sessionConfig.current_module || sessionConfig.course_name,
                    courseName: sessionConfig.course_name,
                    overallScore,
                    theoryScore: reportScoreAuthority === 'host_school' ? (studentStats.examination ?? overallScore) : parseScoreForDisplay(form.theory_score),
                    classworkScore: parseScoreForDisplay(form.classwork_score),
                    practicalScore: parseScoreForDisplay(form.practical_score),
                    attendanceScore: parseScoreForDisplay(form.attendance_score),
                    participationScore: parseScoreForDisplay(form.participation_score),
                    assessmentScore: reportScoreAuthority === 'host_school' ? (combinedTestAvg ?? overallScore) : parseScoreForDisplay(form.assessment_score),
                    qualifiers: {
                        classwork: form.participation_grade,
                        projects: form.projects_grade,
                        homework: form.homework_grade,
                    },
                    recommendations: growthRecommendations.slice(0, 2).map(r => r.text),
                });
                return p[type];
            };

            try {
                // Resolve program name from loaded courses
                const currentCourse = courses.find((c: any) => c.id === sessionConfig.course_id);
                const programName = (currentCourse as any)?.programs?.name ?? '';

                const res = await apiFetch('/api/ai/generate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        type: 'report-feedback',
                        topic: sessionConfig.current_module || sessionConfig.course_name || 'STEM & Coding',
                        courseName: sessionConfig.course_name || '',
                        studentName: form.student_name || 'The Student',
                        gender: form.gender || null,
                        gradeLevel: form.section_class || 'General Academic',
                        // All 6 WAEC components
                        theoryScore: reportScoreAuthority === 'host_school' ? (studentStats.examination ?? overallScore) : parseScoreForDisplay(form.theory_score),
                        classworkScore: parseScoreForDisplay(form.classwork_score),
                        practicalScore: parseScoreForDisplay(form.practical_score),
                        attendanceScore: parseScoreForDisplay(form.attendance_score),
                        participationScore: parseScoreForDisplay(form.participation_score),
                        assessmentScore: reportScoreAuthority === 'host_school' ? (combinedTestAvg ?? overallScore) : parseScoreForDisplay(form.assessment_score),
                        overallScore,
                        overallGrade: waecCode,
                        proficiencyLevel: form.proficiency_level,
                        // Teacher-selected qualifiers — ground AI output in real observations
                        participationGrade: form.participation_grade || '',
                        projectsGrade: form.projects_grade || '',
                        homeworkGrade: form.homework_grade || '',
                        recommendations: growthRecommendations.slice(0, 2).map(r => r.text),
                    }),
                });

                if (!res.ok) throw new Error('AI Service unavailable');
                const result = await res.json();
                const aiData = result.data || {};

                const strengthsText = compactStrengthText(limitStudentNameMentions(aiData.key_strengths || getWarehouseFallback('key_strengths'), form.student_name));
                const growthText = compactGrowthText(limitStudentNameMentions(aiData.areas_for_growth || getWarehouseFallback('areas_for_growth'), form.student_name));

                setForm(f => {
                    const companionField = evaluationField === 'key_strengths' ? 'areas_for_growth' : 'key_strengths';
                    const companionText = evaluationField === 'key_strengths' ? growthText : strengthsText;
                    return {
                        ...f,
                        [evaluationField]: evaluationField === 'key_strengths' ? strengthsText : growthText,
                        // If companion comment is empty, fill it in as well so one generation populates both
                        ...(!f[companionField]?.trim() && companionText ? { [companionField]: companionText } : {}),
                    };
                });
                setSuccessMsg(`${evaluationField === 'key_strengths' ? 'Strengths' : 'Growth'} comment drafted. Review before publishing.`);
            } catch (err) {
                console.warn('AI failed, using high-quality fallback:', err);
                setForm(f => ({ ...f, [evaluationField]: f[evaluationField] || getWarehouseFallback(evaluationField) }));
                setSuccessMsg(`${evaluationField === 'key_strengths' ? 'Strengths' : 'Growth'} comment drafted from fallback bank.`);
            }
        } catch (err: any) {
            setError(err.message ?? 'Generation failed');
        } finally {
            setGenerating(null);
        }
    };

    // ── Generate All — one-click auto-fill all qualifier + AI fields ─────────
    const handleGenerateAll = async () => {
        setGeneratingAll(true);
        try {
            const { attendance, totalSessions, assignments, totalAssignments } = studentStats;
            const attPct = totalSessions > 0 ? (attendance / totalSessions) * 100 : 0;
            const assigPct = totalAssignments > 0 ? (assignments / totalAssignments) * 100 : 0;
            const currentText = sessionConfig.current_module ? `${sessionConfig.current_module} — ` : '';
            setForm(f => ({
                ...f,
                participation_grade: f.participation_grade || `${attendance}/${totalSessions} Meetings Attended (${attPct >= 80 ? 'Excellent' : attPct >= 60 ? 'Active' : 'Moderate'})`,
                projects_grade: f.projects_grade || `${currentText}${assignments}/${totalAssignments} Lab Tasks Completed (${assigPct >= 90 ? 'Outstanding' : assigPct >= 70 ? 'Proficient' : 'Developing'})`,
                homework_grade: f.homework_grade || `${Math.round(assigPct)}% Assignment Completion Rate — ${assigPct >= 80 ? 'Reliable' : 'Inconsistent'}`,
            }));
            // Single call populates both strengths and areas for growth
            await handleAIGenerate('key_strengths');
            setSuccessMsg('All fields generated!');
        } catch { /* silent */ } finally {
            setGeneratingAll(false);
        }
    };

    // ── Photo upload ──────────────────────────────────────────────────────────
    const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !selectedStudent) return;
        setUploading(true); setError('');
        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('studentName', selectedStudent.full_name || 'student');

            const res = await apiFetch('/api/upload/report-photo', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) {
                const errJson = await res.json();
                throw new Error(errJson.error || 'Upload failed');
            }

            const json = await res.json();
            setForm(f => ({ ...f, photo_url: json.url }));
            setSuccessMsg('Photo uploaded!');
        } catch (err: any) {
            setError('Upload failed: ' + err.message);
        } finally {
            setUploading(false);
        }
    };

    // ── PDF download ──────────────────────────────────────────────────────────
    async function downloadPDF() {
        if (!pdfRef.current) { setError('Open Live Preview first, then download.'); return; }
        setIsGeneratingPdf(true); setError('');
        try {
            const name = form.student_name.replace(/\s+/g, '_') || 'Student';
            const term = sessionConfig.report_term || 'Term';
            await generateReportPDF(pdfRef.current, `Report_${name}_${term}.pdf`);
        } catch (err: any) {
            setError('PDF failed: ' + (err?.message ?? 'Try opening Live Preview first.'));
        } finally {
            setIsGeneratingPdf(false);
        }
    }

    const noAutoFillEvidence = existingReport ? automaticResultHasNoEvidence(existingReport) : false;
    const formHasAnyScore = [
        form.theory_score,
        form.classwork_score,
        form.practical_score,
        form.attendance_score,
        form.participation_score,
        form.assessment_score,
    ].some((value) => !isUnsetScore(value))
        || (useActualPaperBoard && effectiveHostTotalPct != null);
    const previewShowsScores = !noAutoFillEvidence || formHasAnyScore;

    const previewData: any = {
        ...sessionConfig,
        ...form,
        id: existingReport?.id || 'Preview',
        verification_code: existingReport?.verification_code || (form as any).verification_code || undefined,
        template_id: modernTemplateId,
        calculation_mode: existingReport?.calculation_mode ?? null,
        calculation_snapshot: existingReport?.calculation_snapshot ?? null,
        theory_score: reportScoreAuthority === 'host_school' ? null : (previewShowsScores ? parseOptionalScore(form.theory_score) : null),
        practical_score: previewShowsScores ? parseOptionalScore(form.practical_score) : null,
        attendance_score: previewShowsScores ? parseOptionalScore(form.attendance_score) : null,
        participation_score: previewShowsScores ? parseOptionalScore(form.participation_score) : null,
        overall_score: previewShowsScores ? overallScore : null,
        overall_grade: previewShowsScores ? waecCode : null,
        engagement_metrics: {
            classwork_score: previewShowsScores ? parseOptionalScore(form.classwork_score) : null,
            assessment_score: reportScoreAuthority === 'host_school' ? null : (previewShowsScores ? parseOptionalScore(form.assessment_score) : null),
            score_authority: reportScoreAuthority,
            programme_standing: reportScoreAuthority === 'host_school' ? 'compulsory' : 'optional',
            score_weights: effectiveWeighting.weights,
            active_components: derivedStandardResult.activeComponents,
            grading_scheme_id: effectiveWeighting.scheme?.id ?? null,
            grading_scheme_name: effectiveWeighting.scheme?.name ?? 'Rillcod balanced evidence model',
            ...(useActualPaperBoard ? hostAssessmentMetricFields(studentStats.hostPapers, effectiveActiveHostPapers) : {}),
        },
        has_certificate: forceCertificate || overallScore >= 45,
        certificate_text: (forceCertificate || overallScore >= 45)
            ? `This document officially recognizes that ${form.student_name} has successfully completed the intensive study programme in ${sessionConfig.course_name || 'the enrolled course'}.`
            : undefined,
        section_class: form.section_class || sessionConfig.section_class || undefined,
        student_grade:
            resolveReportClassIdentity({
                studentGrade: profileGrade || (selectedStudent as any)?.grade || (selectedStudent as any)?.grade_level,
                sectionClass: form.section_class || sessionConfig.section_class || (selectedStudent as any)?.section_class,
            }).classLabel || undefined,
        school_name: sessionConfig.school_name || undefined,
        fee_status: form.fee_status || undefined,
        fee_label: sessionConfig.fee_label || undefined,
        fee_amount: sessionConfig.fee_amount || undefined,
        school_section: sessionConfig.school_section || undefined,
        // Per-student module overrides take precedence over session-level defaults
        current_module: form.student_current_module || sessionConfig.current_module || undefined,
        next_module: form.student_next_module || sessionConfig.next_module || undefined,
    };
    // Defer heavy card re-renders so typing/sliders don't freeze the UI
    const deferredPreviewData = useDeferredValue(previewData);

    // ── Guards ────────────────────────────────────────────────────────────────
    if (authLoading || profileLoading || loading) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
    );

    // Ensure isStaff is definitely defined and checked
    if (profile && !isStaff) return (
        <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 mobile-page-root">
            <ExclamationTriangleIcon className="w-12 h-12 text-amber-600 dark:text-amber-400 mb-4" />
            <h1 className="text-xl font-bold text-foreground mb-2">Access Restricted</h1>
            <p className="text-muted-foreground text-sm text-center max-w-md">
                You do not have permission to create or edit progress reports.
                Please visit <Link href="/dashboard/results" className="text-primary font-bold hover:underline">Publish</Link> to view and print reports.
            </p>
            <Link href="/dashboard/results" className="mt-4 inline-flex items-center gap-2 px-6 py-3 bg-primary hover:bg-primary text-white font-bold rounded-xl transition-all shadow-lg shadow-primary/20">
                <EyeIcon className="w-4 h-4" /> Go to Publish
            </Link>
        </div>
    );

    // ── Session summary bar (shown in pick/edit steps) ────────────────────────
    const SessionSummaryBar = () => (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
            <button
                onClick={() => setSessionExpanded(e => !e)}
                className="flex w-full items-center gap-2 px-3 py-2 transition-colors hover:bg-muted"
            >
                <Cog6ToothIcon className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                <div className="min-w-0 flex-1 text-left">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-primary">Session · tap to change</p>
                    <p className="mt-0 truncate text-[11px] text-muted-foreground">
                        <span className="font-bold text-foreground">{sessionConfig.report_term}</span>
                        {isSchoolSection(sessionConfig.school_section) && sessionConfig.report_period && <span className="font-bold text-foreground"> · {sessionConfig.report_period}</span>}
                        {sessionConfig.school_name && ` · ${sessionConfig.school_name}`}
                        {sessionConfig.section_class && ` · ${sessionConfig.section_class}`}
                        {sessionConfig.course_name && ` · ${sessionConfig.course_name}`}
                        {sessionConfig.current_module && ` · Module: ${sessionConfig.current_module}`}
                        {` · ${sessionConfig.instructor_name}`}
                    </p>
                </div>
                {sessionExpanded
                    ? <ChevronUpIcon className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                    : <ChevronDownIcon className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />}
            </button>

            {sessionExpanded && (
                <div className="border-t border-border p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Instructor Name">
                            <input value={sessionConfig.instructor_name}
                                onChange={e => setSessionConfig(s => ({ ...s, instructor_name: e.target.value }))}
                                className={INPUT} placeholder="Your full name" />
                        </Field>
                        <Field label="Report Date">
                            <input type="date" value={sessionConfig.report_date}
                                onChange={e => setSessionConfig(s => ({ ...s, report_date: e.target.value }))}
                                className={INPUT} />
                        </Field>
                        {isSchoolSection(sessionConfig.school_section) ? (
                            // Term & Academic Year live in the step-1 lock — read-only here to avoid a duplicate editor.
                            <Field label="Term & Academic Year">
                                <ReportingPeriodLock term={sessionConfig.report_term} period={sessionConfig.report_period}
                                    set={setSessionConfig} unlocked={false} setUnlocked={() => { }} readOnly />
                            </Field>
                        ) : (
                            <DurationField value={sessionConfig.course_duration} set={setSessionConfig} alsoSetTerm />
                        )}
                        <ProgramCourseFields programs={programs} courses={courses} programId={sessionProgramId} setProgramId={setSessionProgramId} courseId={sessionConfig.course_id} set={setSessionConfig} programLocked={!!sessionConfig.class_id} courseLocked={!!sessionConfig.class_id && profile?.role !== 'admin'} />
                        <Field label="School">
                            <p className="py-2 text-sm font-medium text-foreground">{sessionConfig.school_name || 'Not selected'}</p>
                        </Field>
                        <Field label="Section">
                            <p className="py-2 text-sm font-medium text-foreground">{sessionConfig.section_class || 'Not selected'}</p>
                            <button type="button" onClick={() => {
                                if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                                setIsDirty(false);
                                prepareNextClass();
                                setSuccessMsg('Choose the school and class for your next reports.');
                            }} className="min-h-11 rounded-lg border border-border px-3 text-sm font-medium text-foreground">Change school or class</button>
                        </Field>
                        <SessionModuleFields config={sessionConfig} set={setSessionConfig} idPrefix="mod-bar" suggestions={getSuggestionsForCourse()} />

                    </div>

                    {/* Learning Milestones editor */}
                    <div className="relative">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                                Learning Milestones
                                <span className="ml-1.5 text-[11px] text-primary/60 font-normal normal-case">({sessionConfig.learning_milestones.length} added)</span>
                            </label>
                            <button type="button" onClick={() => setShowMilestoneSuggestions(v => !v)}
                                className="flex items-center gap-1.5 px-3 py-1 bg-primary/10 border border-primary/20 text-primary text-[10px] font-black uppercase tracking-widest hover:bg-primary/20 transition-all">
                                <SparklesIcon className="w-3 h-3" /> Suggest from Course
                            </button>
                        </div>

                        {/* AI-based milestone suggestions dropdown */}
                        {showMilestoneSuggestions && (
                            <div className="mb-3 bg-card border border-primary/20 p-3">
                                <p className="text-[11px] font-black text-primary/60 uppercase tracking-widest mb-2">
                                    Suggested milestones for <strong className="text-primary">{sessionConfig.course_name || 'your course'}</strong>
                                    <span className="text-muted-foreground/40 ml-1">· click to add</span>
                                </p>
                                <div className="space-y-1">
                                    {getMilestoneSuggestions(sessionConfig.course_name).map((sug, i) => {
                                        const alreadyAdded = sessionConfig.learning_milestones.includes(sug);
                                        return (
                                            <button key={i} type="button" disabled={alreadyAdded}
                                                onClick={() => {
                                                    if (!alreadyAdded) setSessionConfig(s => ({ ...s, learning_milestones: [...s.learning_milestones, sug] }));
                                                }}
                                                className={`w-full flex items-center gap-2 px-3 py-2 text-left text-[11px] border transition-all ${alreadyAdded ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-600/50 dark:text-emerald-400/50 cursor-default' : 'bg-muted/20 border-border text-muted-foreground hover:border-primary/30 hover:bg-primary/5 hover:text-foreground'}`}>
                                                {alreadyAdded
                                                    ? <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                                                    : <PlusIcon className="w-3.5 h-3.5 flex-shrink-0 text-primary/50" />
                                                }
                                                {sug}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <div className="flex gap-2 mb-2">
                            <input
                                value={milestoneInput}
                                onChange={e => setMilestoneInput(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' && milestoneInput.trim()) {
                                        e.preventDefault();
                                        setSessionConfig(s => ({ ...s, learning_milestones: [...s.learning_milestones, milestoneInput.trim()] }));
                                        setMilestoneInput('');
                                    }
                                }}
                                placeholder="Type a custom milestone and press Enter…"
                                className={INPUT}
                            />
                            <button type="button" disabled={!milestoneInput.trim()}
                                onClick={() => {
                                    if (!milestoneInput.trim()) return;
                                    setSessionConfig(s => ({ ...s, learning_milestones: [...s.learning_milestones, milestoneInput.trim()] }));
                                    setMilestoneInput('');
                                }}
                                className="px-4 py-2 bg-primary hover:bg-primary disabled:opacity-30 text-foreground text-xs font-bold rounded-xl transition-colors flex-shrink-0">
                                Add
                            </button>
                        </div>
                        {sessionConfig.learning_milestones.length > 0 ? (
                            <div className="space-y-1">
                                {sessionConfig.learning_milestones.map((m, i) => (
                                    <div key={i} className="flex items-start gap-2 bg-primary/10 border border-primary/20 px-3 py-2 text-[11px] text-primary font-semibold">
                                        <span className="flex-1 leading-snug">{m}</span>
                                        <button type="button"
                                            onClick={() => setSessionConfig(s => ({ ...s, learning_milestones: s.learning_milestones.filter((_, idx) => idx !== i) }))}
                                            className="text-primary/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors flex-shrink-0 mt-0.5" aria-label="Remove milestone">
                                            <XMarkIcon className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-[10px] text-muted-foreground italic">No milestones added yet — use "Suggest from Course" or type above.</p>
                        )}
                    </div>

                    {/* Award Certificate override toggle */}
                    <div className="flex items-center gap-4 px-1 pt-1">
                        <button type="button" onClick={() => setForceCertificate(v => !v)}
                            className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 ${forceCertificate ? 'bg-amber-500' : 'bg-muted'}`}>
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-card rounded-full shadow transition-transform ${forceCertificate ? 'translate-x-4' : 'translate-x-0'}`} />
                        </button>
                        <div>
                            <p className="text-sm text-muted-foreground font-semibold">Award Certificate of Achievement</p>
                            <p className="text-[10px] text-muted-foreground">Force-show the Academic Excellence Award on this report (auto-shown when score ≥ 45%)</p>
                        </div>
                    </div>

                    <div className="flex justify-end">
                        <button onClick={() => setSessionExpanded(false)}
                            className="px-4 py-2 bg-primary hover:bg-primary text-white text-xs font-bold rounded-xl transition-colors">
                            <CheckIcon className="w-3.5 h-3.5 inline mr-1" /> Done — Collapse
                        </button>
                    </div>
                </div>
            )}
        </div>
    );

    const activeNavList = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;

    return (
        <div className={`min-h-screen bg-background text-foreground ${MOBILE_PAGE_BOTTOM}`}>
            <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6 py-3 sm:py-5 space-y-3 sm:space-y-4">

                {/* Mobile hero — shown on Step 0/1 (picking class/student) to avoid duplicate headers in editor */}
                {!selectedStudent && (
                    <div className="md:hidden">
                        <MobilePageHero
                            badge="Write"
                            title={
                                sessionDone
                                    ? 'Pick a student'
                                    : 'Write'
                            }
                            description={
                                !sessionDone
                                    ? 'Choose school and class.'
                                    : 'Tap a student to start.'
                            }
                            icon={DocumentTextIcon}
                            actions={
                                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                                    {sessionConfig.class_id && (
                                        <Link
                                            href={`/dashboard/classes/${sessionConfig.class_id}`}
                                            className={`${MOBILE_TOUCH_BTN} border border-border bg-card text-foreground font-bold`}
                                        >
                                            <ArrowLeftIcon className="h-3.5 w-3.5" />
                                            <span>Back to Class</span>
                                        </Link>
                                    )}
                                    <Link
                                        href={fromPrepare ? returnToPrepareHref : returnToResultsHref}
                                        className={`${MOBILE_TOUCH_BTN} border border-primary/40 bg-primary/10 text-primary font-bold`}
                                    >
                                        <ArrowLeftIcon className="h-3.5 w-3.5" />
                                        <span>{fromPrepare ? "Auto-fill" : "Results Roster"}</span>
                                    </Link>
                                    {(sessionDone || sessionConfig.class_id) && (
                                        <button
                                            type="button"
                                            onClick={startFreshSession}
                                            className={`${MOBILE_TOUCH_BTN} border border-border bg-card text-muted-foreground hover:text-foreground font-bold`}
                                        >
                                            <ArrowPathIcon className="h-3.5 w-3.5" />
                                            <span>Start Fresh</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setShowSettings(true)}
                                        className={`${MOBILE_TOUCH_BTN} border border-border bg-card text-muted-foreground`}
                                    >
                                        <Cog6ToothIcon className="h-3.5 w-3.5" /> Branding
                                    </button>
                                </div>
                            }
                        />
                    </div>
                )}

                {/* ── Page header (desktop) — compact, no duplicate back link when 3-step strip is visible ── */}
                {!selectedStudent && (
                    <div className="hidden md:flex items-center justify-between gap-2">
                        <h1 className="truncate text-base font-extrabold sm:text-lg">
                            {sessionDone ? `${sessionConfig.section_class || 'Class'} · Write Reports` : 'Write Reports'}
                        </h1>
                        <div className="flex items-center gap-2 shrink-0">
                            {sessionConfig.class_id && (
                                <Link
                                    href={`/dashboard/classes/${sessionConfig.class_id}`}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-foreground hover:bg-muted"
                                >
                                    <ArrowLeftIcon className="h-3.5 w-3.5" />
                                    <span>Back to Class</span>
                                </Link>
                            )}
                            {(sessionDone || sessionConfig.class_id) && (
                                <button
                                    type="button"
                                    onClick={startFreshSession}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                                    title="Clear saved class/term selection and start afresh"
                                >
                                    <ArrowPathIcon className="h-3.5 w-3.5" />
                                    <span>Start Fresh</span>
                                </button>
                            )}
                            <button type="button" onClick={() => setShowSettings(true)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-muted-foreground hover:bg-muted">
                                <Cog6ToothIcon className="h-3.5 w-3.5" />
                                <span>Branding</span>
                            </button>
                        </div>
                    </div>
                )}

                {!selectedStudent && (
                    <LearnerReportFlowStrip
                        current="write"
                        compact={sessionDone}
                        studentId={prefStudentId}
                        classId={sessionConfig.class_id}
                        courseId={sessionConfig.course_id}
                        schoolId={sessionConfig.school_id}
                        term={sessionConfig.report_term}
                        period={sessionConfig.report_period}
                        reportId={existingReport?.id}
                        from={fromPrepare ? 'prepare' : fromResults ? 'results' : undefined}
                    />
                )}
                {storageWarning && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-muted-foreground">
                        <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                        <p className="min-w-0 flex-1">{storageWarning}</p>
                        <button type="button" onClick={() => setStorageWarning(null)} className="flex-shrink-0 text-muted-foreground/60 hover:text-foreground" aria-label="Dismiss browser storage warning">
                            <XMarkIcon className="h-4 w-4" />
                        </button>
                    </div>
                )}
                {error && !selectedStudent && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                        <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
                        <p className="min-w-0 flex-1">{error}</p>
                        <button type="button" onClick={() => setError('')} className="flex-shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss report writer error">
                            <XMarkIcon className="h-4 w-4" />
                        </button>
                    </div>
                )}
                {existingReport?.is_published ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
                        <p className="min-w-0 flex-1 text-foreground">
                            <strong>Published report.</strong> Unlock to edit scores or comments right here, or open Publish &amp; Share.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={unlockingPublished}
                                onClick={() => void unlockPublishedReportInline()}
                                className="inline-flex min-h-9 items-center justify-center rounded-lg bg-primary px-3 font-black text-primary-foreground hover:opacity-90 disabled:opacity-50"
                            >
                                {unlockingPublished ? 'Unlocking…' : 'Unlock to Edit'}
                            </button>
                            <Link href={returnToResultsHref} className="inline-flex min-h-9 items-center justify-center rounded-lg bg-amber-600 px-3 font-black text-black">
                                Open Publish &amp; Share
                            </Link>
                        </div>
                    </div>
                ) : null}
                {!sessionDone && isStaleAcademicSession(sessionConfig.report_term, sessionConfig.report_period) ? (
                    <ReportSessionContextBanner
                        context="write"
                        workingSession={{
                            term: sessionConfig.report_term,
                            period: sessionConfig.report_period,
                        }}
                        classSession={classSessionFromTerms(activeSessionClass?.academic_terms)}
                        reportSession={sessionFromReport(existingReport)}
                    />
                ) : null}

                {/* Session setup — focused 1-step class picker first; secondary tools stay folded */}
                {!sessionDone && (
                    <div className="space-y-3 pb-[calc(var(--app-sticky-actions-height)+0.75rem)] md:pb-0">

                        {/* 1. Pick Your Class — primary, uncluttered */}
                        <div className="bg-card shadow-sm border-2 border-primary/25 rounded-2xl p-4 sm:p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                                <div>
                                    <h2 className="text-sm font-black text-foreground">Choose Your Class</h2>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        Tap a class below to load its students and start writing reports.
                                    </p>
                                </div>
                                {sessionConfig.school_id ? (
                                    <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[10px] font-black text-primary">{reportPathwayLabel}</span>
                                ) : null}
                                {sessionConfig.class_id ? (
                                    sessionConfig.course_name ? (
                                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-black text-emerald-700 dark:text-emerald-300">
                                            Course: {sessionConfig.course_name}
                                        </span>
                                    ) : (
                                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-300">
                                            Choose course below
                                        </span>
                                    )
                                ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <label htmlFor="setup-term" className="text-xs font-bold text-muted-foreground">Results for</label>
                                <select
                                    id="setup-term"
                                    value={`${sessionConfig.report_term}|${sessionConfig.report_period}`}
                                    onChange={(e) => {
                                        const [term, period] = e.target.value.split('|');
                                        if (term && period) void switchWorkingSessionInline(term, period);
                                    }}
                                    className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground"
                                >
                                    {!builderQuickSessions.some((q) => q.termLabel === sessionConfig.report_term && q.periodLabel === sessionConfig.report_period) && (
                                        <option value={`${sessionConfig.report_term}|${sessionConfig.report_period}`}>{sessionConfig.report_term} {sessionConfig.report_period}</option>
                                    )}
                                    {builderQuickSessions.map((q) => (
                                        <option key={q.label} value={`${q.termLabel}|${q.periodLabel}`}>
                                            {q.termLabel} {q.periodLabel}{q.isLive ? ' (this term)' : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {isPastBuilderSession && pastTermClassPicker}

                            {teacherClasses.length > 0 && !isPastBuilderSession && (
                                <div className="flex flex-wrap gap-2">
                                    {teacherClasses.slice(0, 14).map((c: any) => {
                                        const active = sessionConfig.class_id === c.id;
                                        const confirmedCnt = Number(c.confirmed_students ?? 0);
                                        const unconfirmedCnt = Number(c.unconfirmed_students ?? 0);
                                        const chipCourse = resolveClassCourseInherited(c, courses);
                                        return (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onClick={() => {
                                                    selectReportSection(c.id);
                                                    const linked = resolveClassCourseInherited(c, courses);
                                                    if (linked?.id && (sessionConfig.instructor_name || profile?.full_name)) {
                                                        sessionStudents.current = [];
                                                        setOverrideFilters(false);
                                                        setSearch('');
                                                        skipAutoPickRef.current = true;
                                                        setSessionDone(true);
                                                        setSessionExpanded(false);
                                                        setClassFilter(c.name);
                                                        setStep('pick');
                                                    }
                                                }}
                                                className={`px-3.5 py-2 rounded-xl text-left text-xs font-bold border transition-all touch-manipulation ${active
                                                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                                                    : 'bg-background text-foreground border-border hover:border-primary/50 hover:bg-primary/5'
                                                    }`}
                                            >
                                                <span className="inline-flex items-center gap-1.5">
                                                    <span>{c.name}</span>
                                                    <span className="opacity-80">
                                                        ({confirmedCnt > 0 ? confirmedCnt : unconfirmedCnt > 0 ? `${unconfirmedCnt}*` : '0'})
                                                    </span>
                                                </span>
                                                {chipCourse?.title && (
                                                    <span className={`block text-[10px] font-semibold mt-0.5 truncate max-w-[180px] ${active ? 'text-primary-foreground/85' : 'text-muted-foreground'}`}>
                                                        {chipCourse.title}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                                            {/* 1-Tap Course Picker: shown immediately when a class is selected without a pinned course */}
                            {sessionConfig.class_id && !sessionConfig.course_id && courses.length > 0 && (() => {
                                const progCourses = coursesForProgramme(courses, sessionProgramId);
                                const quickCourses = progCourses.length > 0 ? progCourses : courses;
                                const activeProgramName = programs.find((p) => p.id === sessionProgramId)?.name;
                                return (
                                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-3.5 space-y-2.5">
                                        <div>
                                            <p className="text-xs font-black text-foreground">
                                                Pick the course for {sessionConfig.section_class || 'this class'} to open its students
                                            </p>
                                            <p className="text-[11px] text-muted-foreground">
                                                {activeProgramName
                                                    ? `Programme: ${activeProgramName} — tap a course below to start grading right away.`
                                                    : 'Tap the course you are grading below to open the class roster right away.'}
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {quickCourses.slice(0, 12).map((c) => (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    onClick={() => {
                                                        const nextPid = c.program_id || sessionProgramId || programs[0]?.id || '';
                                                        if (nextPid) setSessionProgramId(nextPid);
                                                        const suggestedMilestones = getMilestoneSuggestions(c.title || '').slice(0, 2);
                                                        setSessionConfig((s) => ({
                                                            ...s,
                                                            instructor_name: s.instructor_name || profile?.full_name || 'Instructor',
                                                            school_section: s.school_section || 'school',
                                                            course_id: c.id,
                                                            course_name: c.title || '',
                                                            learning_milestones: suggestedMilestones,
                                                        }));
                                                        setCourseConfirmationKey([
                                                            sessionConfig.school_id || '',
                                                            sessionConfig.class_id || '',
                                                            nextPid || '',
                                                            c.id,
                                                        ].join(':'));
                                                        sessionStudents.current = [];
                                                        setOverrideFilters(false);
                                                        setSearch('');
                                                        skipAutoPickRef.current = true;
                                                        setSessionDone(true);
                                                        setSessionExpanded(false);
                                                        setClassFilter(sessionConfig.section_class || '');
                                                        setStep('pick');
                                                    }}
                                                    className="inline-flex min-h-10 items-center rounded-xl border border-primary/35 bg-card px-3.5 py-2 text-xs font-black text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground transition-colors touch-manipulation"
                                                >
                                                    {c.title}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Manual School / Class / Subject selectors fold away once a class + course are selected */}
                            <details
                                className="group rounded-xl border border-border bg-muted/15"
                                open={!sessionConfig.class_id || !sessionConfig.course_id}
                            >
                                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-bold text-muted-foreground hover:text-foreground marker:content-none">
                                    <span className="truncate">
                                        {sessionConfig.class_id && sessionConfig.course_id
                                            ? `${sessionConfig.school_name || 'School'} · ${sessionConfig.section_class || 'Class'} · ${sessionConfig.course_name || 'Subject'}`
                                            : 'Select school, class & subject'}
                                    </span>
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary shrink-0">
                                        Change <ChevronDownIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                                    </span>
                                </summary>
                                <div className="space-y-3 border-t border-border p-3.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <Field label="School">
                                            <ReportSchoolPicker schools={schools} value={sessionConfig.school_id} selectedName={sessionConfig.school_name}
                                                onChange={school => {
                                                    if (school.id === sessionConfig.school_id) return;
                                                    setClassFilter('');
                                                    setGradeFilter('');
                                                    setSessionProgramId('');
                                                    setCourseConfirmationKey('');
                                                    setSessionConfig(s => ({ ...s, school_name: school.name, school_id: school.id, class_id: '', term_id: '', section_class: '', course_id: '', course_name: '', current_module: '', next_module: '', learning_milestones: [] }));
                                                }}
                                            />
                                        </Field>
                                        <Field label="Class / section">
                                            <select
                                                aria-label="Select class or section"
                                                value={sessionConfig.class_id || ''}
                                                onChange={e => selectReportSection(e.target.value)}
                                                disabled={!sessionConfig.school_name && teacherClasses.filter(c => !sessionConfig.school_id || c.school_id === sessionConfig.school_id).length === 0}
                                                className={`${INPUT} min-h-11 text-sm`}>
                                                <option value="">— Select class / section —</option>
                                                {teacherClasses
                                                    .filter(c => !sessionConfig.school_id || c.school_id === sessionConfig.school_id)
                                                    .map(c => (
                                                        <option key={c.id} value={c.id}>
                                                            {formatClassRowOptionLabel(c)}
                                                        </option>
                                                    ))}
                                            </select>
                                        </Field>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border pt-3">
                                        <ProgramCourseFields programs={programs} courses={courses} programId={sessionProgramId} setProgramId={setSessionProgramId} courseId={sessionConfig.course_id} set={setSessionConfig} prominent programLocked={!!sessionConfig.class_id} courseLocked={!!sessionConfig.class_id && profile?.role !== 'admin'} />
                                    </div>
                                </div>
                            </details>
                        </div>

                        {/* Term & Instructor — compact 1-line summary (auto-filled; expand only if changing) */}
                        <details
                            className="group overflow-hidden rounded-xl border border-border bg-card shadow-sm"
                            open={!sessionConfig.instructor_name.trim() || (!sessionConfig.report_term && isSchoolSection(sessionConfig.school_section))}
                        >
                            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 marker:content-none">
                                <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                    <span className="font-black text-foreground">Term &amp; Teacher:</span>
                                    <span className="text-muted-foreground font-semibold">
                                        {[
                                            sessionConfig.report_term || sessionConfig.course_duration || 'Current Term',
                                            sessionConfig.report_period,
                                            sessionConfig.instructor_name || 'Enter teacher name',
                                        ].filter(Boolean).join(' · ')}
                                    </span>
                                </div>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary shrink-0">
                                    Edit <ChevronDownIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                                </span>
                            </summary>
                            <div className="border-t border-border p-4 sm:p-5 space-y-4">
                                <div className="grid grid-cols-2 gap-2">
                                    {([
                                        { value: 'school', label: 'School term' },
                                        { value: 'bootcamp', label: 'Course / cohort' },
                                    ] as const).map(option => (
                                        <button key={option.value} type="button"
                                            onClick={() => setSessionConfig(s => ({
                                                ...s,
                                                school_section: option.value,
                                                ...(isSchoolSection(option.value)
                                                    ? { report_term: s.report_term || getCurrentTermLabel(), report_period: s.report_period || getCurrentAcademicYear() }
                                                    : {}),
                                            }))}
                                            className={`min-h-10 rounded-xl border px-3 py-2 text-xs font-black transition-colors ${sessionConfig.school_section === option.value || (option.value === 'school' && isSchoolSection(sessionConfig.school_section)) ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-background text-muted-foreground hover:bg-muted'}`}>
                                            {option.label}
                                        </button>
                                    ))}
                                </div>

                                {!sessionConfig.school_section ? null : isSchoolSection(sessionConfig.school_section) ? (
                                    <ReportingPeriodLock term={sessionConfig.report_term} period={sessionConfig.report_period}
                                        set={setSessionConfig} unlocked={periodUnlocked} setUnlocked={setPeriodUnlocked} />
                                ) : (
                                    <DurationField value={sessionConfig.course_duration} set={setSessionConfig} prominent placeholder alsoSetTerm />
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border pt-3">
                                    <Field label="Instructor Name *">
                                        <input
                                            aria-label="Instructor name"
                                            value={sessionConfig.instructor_name}
                                            onChange={e => setSessionConfig(s => ({ ...s, instructor_name: e.target.value }))}
                                            className={`${INPUT} min-h-11`} placeholder="Your full name" />
                                    </Field>
                                    <Field label="Report Date *">
                                        <input
                                            type="date"
                                            aria-label="Report date"
                                            value={sessionConfig.report_date}
                                            onChange={e => setSessionConfig(s => ({ ...s, report_date: e.target.value }))}
                                            className={`${INPUT} min-h-11`} />
                                    </Field>
                                </div>
                            </div>
                        </details>

                        {/* Continue recent work & quick search — folded out of the way so selection stays calm */}
                        <details className="group overflow-hidden rounded-xl border border-border bg-card">
                            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 bg-muted/15 px-4 py-2.5 marker:content-none">
                                <span id="recent-report-work-heading" className="text-xs font-bold text-muted-foreground">
                                    Continue recent work · Find an older report {recentReports.length > 0 ? `(${recentReports.length})` : ''}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                    Optional <ChevronDownIcon className="h-4 w-4 transition-transform group-open:rotate-180" />
                                </span>
                            </summary>
                            <div className="border-t border-border p-3.5 sm:p-4 space-y-3">
                                <div className="relative">
                                    <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                    <input
                                        type="search"
                                        aria-label="Find any student or saved report"
                                        value={globalRecordQuery}
                                        onChange={(e) => setGlobalRecordQuery(e.target.value)}
                                        placeholder="Search any student or saved report…"
                                        className="min-h-10 w-full rounded-xl border border-border bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                    />
                                    {globalRecordQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setGlobalRecordQuery('')}
                                            aria-label="Clear quick search"
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                                        >
                                            <XMarkIcon className="h-4 w-4" />
                                        </button>
                                    )}
                                </div>

                                {globalRecordQuery.trim().length >= 2 ? (
                                    <div className="space-y-2.5 rounded-xl border border-border bg-muted/15 p-2.5">
                                        {searchingGlobalRecords ? (
                                            <p className="py-3 text-center text-xs text-muted-foreground">Searching saved reports…</p>
                                        ) : (() => {
                                            const qLower = globalRecordQuery.trim().toLowerCase();
                                            const matchedStudentsQuick = students
                                                .filter((s: any) =>
                                                    s.full_name?.toLowerCase().includes(qLower) ||
                                                    s.email?.toLowerCase().includes(qLower) ||
                                                    String(s.section_class || '').toLowerCase().includes(qLower) ||
                                                    String(s.grade_level || s.grade || '').toLowerCase().includes(qLower),
                                                )
                                                .slice(0, 8);
                                            if (globalRecordMatches.length === 0 && matchedStudentsQuick.length === 0) {
                                                return <p className="py-3 text-center text-xs text-muted-foreground">No matching reports or students found.</p>;
                                            }
                                            return (
                                                <div className="space-y-3">
                                                    {globalRecordMatches.length > 0 && (
                                                        <div className="space-y-1.5">
                                                            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                                                                Saved Reports ({globalRecordMatches.length})
                                                            </p>
                                                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                                                {globalRecordMatches.slice(0, 9).map((report) => (
                                                                    <button
                                                                        key={report.id}
                                                                        type="button"
                                                                        onClick={() => void openSavedReportDirectly(report)}
                                                                        className="flex flex-col justify-between rounded-xl border border-border bg-card p-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5"
                                                                    >
                                                                        <div>
                                                                            <p className="truncate text-xs font-black text-foreground">{report.student_name || 'Student'}</p>
                                                                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                                                                {[report.section_class, report.course_name].filter(Boolean).join(' · ') || 'Report'}
                                                                            </p>
                                                                            <p className="mt-0.5 truncate text-[10px] font-semibold text-primary">
                                                                                {[report.report_term, report.report_period].filter(Boolean).join(' · ')}
                                                                            </p>
                                                                        </div>
                                                                        <div className="mt-2 flex items-center justify-between gap-2">
                                                                            <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${report.is_published ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}>
                                                                                {report.is_published ? 'Published' : 'Draft'}
                                                                                {report.overall_score != null ? ` · ${Math.round(Number(report.overall_score))}%` : ''}
                                                                            </span>
                                                                            <span className="text-[11px] font-black text-primary">Open →</span>
                                                                        </div>
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                    {matchedStudentsQuick.length > 0 && (
                                                        <div className="space-y-1.5">
                                                            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                                                                Students ({matchedStudentsQuick.length})
                                                            </p>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {matchedStudentsQuick.map((stu: any) => (
                                                                    <button
                                                                        key={stu.id}
                                                                        type="button"
                                                                        onClick={() => void openStudentDirectly(stu as PortalUser)}
                                                                        className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-left text-xs font-bold text-foreground hover:border-primary/40 hover:bg-primary/5"
                                                                    >
                                                                        <span>{stu.full_name}</span>
                                                                        <span className="text-[10px] text-muted-foreground">
                                                                            {[stu.grade_level || stu.grade, stu.section_class].filter(Boolean).join(' · ')}
                                                                        </span>
                                                                        <span className="text-[10px] font-black text-primary">Open →</span>
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                ) : recentReports.length > 0 && !prefStudentId && !prefReportId ? (
                                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                        {recentReports.slice(0, 8).map((report) => {
                                            const destination = learnerReportHref(report.is_published ? 'publish' : 'write', {
                                                studentId: report.student_id,
                                                reportId: report.id,
                                                classId: report.class_id,
                                                courseId: report.course_id,
                                                schoolId: report.school_id,
                                                term: report.report_term,
                                                period: report.report_period,
                                                from: 'results',
                                            });
                                            return (
                                                <Link
                                                    key={report.id}
                                                    href={destination}
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        void openSavedReportDirectly(report);
                                                    }}
                                                    className="group flex min-h-20 flex-col justify-between rounded-xl border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-primary/5"
                                                >
                                                    <span className="min-w-0">
                                                        <span className="block truncate text-sm font-black text-foreground">{report.student_name || 'Student report'}</span>
                                                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{[report.section_class, report.course_name].filter(Boolean).join(' · ') || report.school_name || 'Progress report'}</span>
                                                        <span className="mt-0.5 block truncate text-[11px] font-semibold text-primary/80">{[report.report_term, report.report_period].filter(Boolean).join(' · ')}</span>
                                                    </span>
                                                    <span className="mt-2 flex items-center justify-between gap-2">
                                                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${report.is_published ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}>
                                                            {report.is_published ? 'Published' : 'Draft'}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 text-xs font-black text-primary">
                                                            {report.is_published ? 'Open' : 'Open draft'} <ChevronRightIcon className="h-3.5 w-3.5" />
                                                        </span>
                                                    </span>
                                                </Link>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-xs text-muted-foreground">No recent drafts yet — pick your class above to start.</p>
                                )}
                            </div>
                        </details>

                        {/* Single consolidated optional drawer — Modules, Learning Milestones & Payment notice */}
                        <details className="group overflow-hidden rounded-xl border border-border bg-card">
                            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 bg-muted/15 px-4 py-2.5 marker:content-none">
                                <h3 className="text-xs font-bold text-muted-foreground">Class options · Modules, Milestones &amp; Payment notice</h3>
                                <span className="ml-auto text-[10px] text-muted-foreground">Optional · shown on every card</span>
                                <ChevronDownIcon className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
                            </summary>
                            <div className="space-y-4 border-t border-border p-4">
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                    <SessionModuleFields config={sessionConfig} set={setSessionConfig} idPrefix="mod-step" suggestions={getSuggestionsForCourse()} />
                                </div>
                                <div className="space-y-2 border-t border-border pt-3">
                                    <p className="text-xs font-bold text-foreground">Learning milestones</p>
                                    <div className="flex gap-2">
                                        <input
                                            aria-label="Add a class learning milestone"
                                            value={milestoneInput}
                                            onChange={e => setMilestoneInput(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter' && milestoneInput.trim()) {
                                                    e.preventDefault();
                                                    setSessionConfig(s => ({ ...s, learning_milestones: [...s.learning_milestones, milestoneInput.trim()] }));
                                                    setMilestoneInput('');
                                                }
                                            }}
                                            placeholder="e.g. Completed Python Basics module"
                                            className={INPUT}
                                        />
                                        <button
                                            type="button"
                                            disabled={!milestoneInput.trim()}
                                            onClick={() => {
                                                if (!milestoneInput.trim()) return;
                                                setSessionConfig(s => ({ ...s, learning_milestones: [...s.learning_milestones, milestoneInput.trim()] }));
                                                setMilestoneInput('');
                                            }}
                                            className="px-4 py-2 bg-primary hover:opacity-90 disabled:opacity-30 text-primary-foreground text-xs font-bold rounded-xl transition-opacity flex-shrink-0"
                                        >
                                            + Add
                                        </button>
                                    </div>
                                    {sessionConfig.learning_milestones.length > 0 ? (
                                        <div className="flex flex-wrap gap-2 pt-1">
                                            {sessionConfig.learning_milestones.map((m, i) => (
                                                <div key={i} className="flex items-center gap-1.5 rounded-lg bg-primary/10 border border-primary/20 px-3 py-1.5 text-[11px] text-primary font-semibold">
                                                    <span>{m}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setSessionConfig(s => ({ ...s, learning_milestones: s.learning_milestones.filter((_, idx) => idx !== i) }))}
                                                        className="text-primary/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                                                        aria-label="Remove"
                                                    >
                                                        <XMarkIcon className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                                <div className="space-y-3 border-t border-border pt-3">
                                    <p className="text-xs font-bold text-foreground">Payment notice</p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <Field label="Fee Label">
                                            <input
                                                aria-label="Class fee label"
                                                value={sessionConfig.fee_label}
                                                onChange={e => setSessionConfig(s => ({ ...s, fee_label: e.target.value }))}
                                                className={`${INPUT} min-h-11`}
                                                placeholder="e.g. Coding Club Fee" />
                                        </Field>
                                        <Field label="Fee Amount (₦)">
                                            <input
                                                aria-label="Class fee amount"
                                                type="number"
                                                value={sessionConfig.fee_amount}
                                                onChange={e => setSessionConfig(s => ({ ...s, fee_amount: e.target.value }))}
                                                className={`${INPUT} min-h-11`}
                                                placeholder="e.g. 15000" />
                                        </Field>
                                    </div>
                                    <div className="flex items-center gap-4 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => setSessionConfig(s => ({ ...s, show_payment_notice: !s.show_payment_notice }))}
                                            className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 ${sessionConfig.show_payment_notice ? 'bg-primary' : 'bg-muted'}`}
                                        >
                                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-card rounded-full shadow transition-transform ${sessionConfig.show_payment_notice ? 'translate-x-4' : 'translate-x-0'}`} />
                                        </button>
                                        <div>
                                            <p className="text-sm text-muted-foreground font-semibold">Show Next Term Payment Notice</p>
                                            <p className="text-[10px] text-muted-foreground">Prints Rillcod payment details on each report</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </details>

                        {(() => {
                            const ctx = sessionConfig.school_section;
                            const periodReady = !!ctx && (isSchoolSection(ctx)
                                ? !!(sessionConfig.report_term && sessionConfig.report_period && hasChosenClass && sessionProgramId && sessionConfig.course_id)
                                : !!(sessionConfig.course_duration && sessionProgramId && sessionConfig.course_id));
                            const missing = !ctx
                                ? 'Choose report timing above'
                                : !sessionConfig.school_name && !hasChosenClass
                                    ? 'Select school and class / section above'
                                    : !hasChosenClass
                                        ? 'Select a class / section from the dropdown'
                                        : !sessionProgramId
                                            ? 'Pick a programme first, then the course'
                                            : !sessionConfig.course_id
                                                ? 'Select or wait for the course to load for this class'
                                                : !isSchoolSection(ctx) && !sessionConfig.course_duration
                                                    ? 'Set the cohort duration above'
                                                    : !sessionConfig.report_term || !sessionConfig.report_period
                                                        ? 'Set the term and academic year above'
                                                        : '';
                            return (
                                <>
                                    {!periodReady && (
                                        <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 mb-2">
                                            <ExclamationTriangleIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                                            <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80 font-semibold">{missing} before continuing.</p>
                                        </div>
                                    )}
                                    <button
                                        disabled={!periodReady}
                                        onClick={() => {
                                            sessionStudents.current = [];
                                            setOverrideFilters(false);
                                            setSearch('');
                                            skipAutoPickRef.current = true;
                                            if (sessionConfig.course_id) {
                                                setCourseConfirmationKey([
                                                    sessionConfig.school_id || '',
                                                    sessionConfig.class_id || 'cohort',
                                                    sessionProgramId,
                                                    sessionConfig.course_id,
                                                ].join(':'));
                                            }
                                            setSessionDone(true);
                                            setSessionExpanded(false);
                                            setClassFilter(sessionConfig.section_class);
                                            setStep('pick');
                                        }}
                                        className="w-full py-4 bg-primary hover:bg-primary text-white font-black text-base rounded-xl transition-all shadow-lg shadow-primary/30 flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none">
                                        <UserGroupIcon className="w-5 h-5" /> Choose student
                                    </button>
                                </>
                            );
                        })()}
                    </div>
                )}

                {/* ══════════════════════════════════════════════════════════════
                    STEP 1: Pick a student
                ══════════════════════════════════════════════════════════════ */}
                {sessionDone && !selectedStudent && (
                    <div className="space-y-4 pb-[calc(var(--app-sticky-actions-height)+0.75rem)] md:pb-0">
                        <div ref={classProgressRef} className="scroll-mt-24 rounded-xl border border-border bg-card p-3 sm:p-5">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                    <h2 className="truncate text-base font-black text-foreground">{sessionConfig.section_class || 'Selected class'}</h2>
                                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{sessionConfig.course_name} · {sessionConfig.report_term} · {sessionConfig.report_period}</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {classRoster.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const firstNeed =
                                                    classRoster.find((s: any) => !reportedIds.has(s.id) && !draftedIds.has(s.id)) ??
                                                    classRoster.find((s: any) => !reportedIds.has(s.id)) ??
                                                    classRoster[0];
                                                if (firstNeed) {
                                                    const idx = filteredStudents.findIndex((s) => s.id === firstNeed.id);
                                                    void selectStudent(firstNeed as PortalUser, idx >= 0 ? idx : 0);
                                                }
                                            }}
                                            className="min-h-10 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90"
                                        >
                                            Grade Next Student →
                                        </button>
                                    )}
                                    {teacherClasses.length > 1 && (
                                        <select
                                            aria-label="Switch class in Result Builder"
                                            value={sessionConfig.class_id || ''}
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                void switchClassSmart(e.target.value);
                                            }}
                                            className="min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground"
                                        >
                                            <option value="" disabled>Switch class…</option>
                                            {teacherClasses.map((c: any) => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSessionExpanded(true);
                                            setSessionDone(false);
                                        }}
                                        className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                                    >
                                        Class Settings
                                    </button>
                                </div>
                            </div>

                            {/* Compact Smart Term Bar — one clean selector + 1-tap toggle to previous/current term */}
                            {isSchoolSection(sessionConfig.school_section) && (() => {
                                const liveSession = builderQuickSessions[0];
                                const prevSession = builderQuickSessions[1];
                                const onLive = Boolean(
                                    liveSession &&
                                    liveSession.termLabel === sessionConfig.report_term &&
                                    liveSession.periodLabel === sessionConfig.report_period,
                                );
                                return (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/25 px-3 py-2">
                                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-muted-foreground">
                                            <ClockIcon className="h-3.5 w-3.5 text-primary" />
                                            Term:
                                        </span>
                                        <select
                                            aria-label="Switch reporting term in Result Builder"
                                            value={sessionConfig.report_term}
                                            onChange={(e) => void switchWorkingSessionInline(e.target.value, sessionConfig.report_period)}
                                            className="min-h-8 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground"
                                        >
                                            {TERM_OPTIONS.map((t) => (
                                                <option key={t} value={t}>{t}</option>
                                            ))}
                                        </select>
                                        <select
                                            aria-label="Switch academic year in Result Builder"
                                            value={sessionConfig.report_period}
                                            onChange={(e) => void switchWorkingSessionInline(sessionConfig.report_term, e.target.value)}
                                            className="min-h-8 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground"
                                        >
                                            {sessionConfig.report_period && !ACADEMIC_YEAR_OPTIONS.includes(sessionConfig.report_period) ? (
                                                <option value={sessionConfig.report_period}>{sessionConfig.report_period}</option>
                                            ) : null}
                                            {ACADEMIC_YEAR_OPTIONS.map((y) => (
                                                <option key={y} value={y}>{y}</option>
                                            ))}
                                        </select>
                                        {onLive && prevSession ? (
                                            <button
                                                type="button"
                                                onClick={() => void switchWorkingSessionInline(prevSession.termLabel, prevSession.periodLabel)}
                                                className="min-h-8 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                                            >
                                                ← {prevSession.termLabel}
                                            </button>
                                        ) : !onLive && liveSession ? (
                                            <button
                                                type="button"
                                                onClick={() => void switchWorkingSessionInline(liveSession.termLabel, liveSession.periodLabel)}
                                                className="min-h-8 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-black text-primary-foreground hover:opacity-90"
                                            >
                                                Current ({liveSession.termLabel})
                                            </button>
                                        ) : null}
                                        {onLive && (
                                            <span className="ml-auto hidden sm:inline-flex items-center rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                                Mid-term joiners scored on completed papers only
                                            </span>
                                        )}
                                    </div>
                                );
                            })()}

                            {isPastBuilderSession && <div className="mt-3">{pastTermClassPicker}</div>}

                            {/* Keep student term confirmation strictly in My Classes — only show a quiet roster link if this class currently has 0 students */}
                            {classRoster.length === 0 && sessionConfig.class_id && !isPastBuilderSession && (
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
                                    <span className="font-semibold text-muted-foreground">
                                        No active students in this class for {sessionBoundary.periodLabel} yet.
                                    </span>
                                    <Link
                                        href={`/dashboard/classes/${sessionConfig.class_id}?operation=roster`}
                                        className="rounded-lg bg-primary px-3 py-1.5 font-black text-primary-foreground hover:opacity-90"
                                    >
                                        Manage Roster in My Classes
                                    </Link>
                                </div>
                            )}
                            {classRoster.length > 0 && (
                                <details className="mt-3 pt-3 border-t border-border group">
                                    <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-bold text-muted-foreground hover:text-foreground py-1">
                                        <span className="inline-flex items-center gap-1.5">
                                            <PrinterIcon className="h-3.5 w-3.5 text-primary" />
                                            Sheets &amp; Score Import (Broadsheet, Blank Sheet, Upload)
                                        </span>
                                        <span className="text-[10px] transition-transform group-open:rotate-180">▼</span>
                                    </summary>
                                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const db2 = createClient();
                                                const ids = classRoster.map((s: any) => s.id).filter(Boolean);
                                                const reportById: Record<string, any> = {};
                                                if (ids.length > 0) {
                                                    let q = db2
                                                        .from('student_progress_reports')
                                                        .select('student_id, course_name, report_term, theory_score, practical_score, attendance_score, participation_score, overall_score, overall_grade, engagement_metrics, is_published, instructor_name, updated_at')
                                                        .in('student_id', ids)
                                                        .order('is_published', { ascending: false })
                                                        .order('updated_at', { ascending: false });
                                                    if (sessionConfig.report_term) q = q.eq('report_term', sessionConfig.report_term);
                                                    if (sessionConfig.report_period) q = q.eq('report_period', sessionConfig.report_period);
                                                    const { data: rows } = await q;
                                                    (rows ?? []).forEach((r: any) => { if (!reportById[r.student_id]) reportById[r.student_id] = r; });
                                                }
                                                printClassMasterBroadsheet({
                                                    students: classRoster.map((s: any) => ({
                                                        id: s.id,
                                                        full_name: s.full_name || 'Student',
                                                        student_grade: (s as any).grade || (s as any).grade_level || reportById[s.id]?.student_grade || null,
                                                        class_label: s.section_class || sessionConfig.section_class || null,
                                                        school_name: sessionConfig.school_name || null,
                                                        report: reportById[s.id] ?? null,
                                                    })),
                                                    term: sessionConfig.report_term,
                                                    academicYear: sessionConfig.report_period,
                                                    className: sessionConfig.section_class,
                                                    courseName: sessionConfig.course_name,
                                                    schoolName: sessionConfig.school_name,
                                                    instructorName: sessionConfig.instructor_name,
                                                    scoringMode: reportScoreAuthority === 'host_school' ? 'host_papers' : 'rillcod_weighted',
                                                });
                                            }}
                                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-black text-primary hover:bg-primary/20 transition-colors"
                                        >
                                            <PrinterIcon className="h-4 w-4" /> Class Broadsheet (PDF)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => printBlankClassMarkSheet({
                                                students: classRoster.map((s: any) => ({
                                                    id: s.id,
                                                    full_name: s.full_name || 'Student',
                                                    grade: (s as any).grade,
                                                    section_class: s.section_class,
                                                })),
                                                className: sessionConfig.section_class,
                                                courseName: sessionConfig.course_name,
                                                schoolName: sessionConfig.school_name,
                                                term: sessionConfig.report_term,
                                                academicYear: sessionConfig.report_period,
                                                instructorName: sessionConfig.instructor_name,
                                                scoringMode: reportScoreAuthority === 'host_school' ? 'host_papers' : 'rillcod_weighted',
                                                paperScheme: {
                                                    scope: hostPaperScope,
                                                    firstTestMax: studentStats.hostPapers.first_test?.max ?? paperMaxOverrides.first_test ?? (hostPaperScope === 'one_test_exam' ? 30 : 20),
                                                    secondTestMax: studentStats.hostPapers.second_test?.max ?? paperMaxOverrides.second_test ?? 20,
                                                    examMax: studentStats.hostPapers.examination?.max ?? paperMaxOverrides.examination ?? (hostPaperScope === 'exam_only' ? 100 : hostPaperScope === 'one_test_exam' ? 70 : 60),
                                                },
                                            })}
                                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                                        >
                                            <DocumentTextIcon className="h-4 w-4 text-indigo-500" /> Blank Mark Sheet (PDF)
                                        </button>
                                        <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors">
                                            <ArrowUpTrayIcon className="h-4 w-4" /> Import Scores (.PDF / .TXT)
                                            <input
                                                type="file"
                                                accept=".pdf,.txt,application/pdf,text/plain"
                                                className="sr-only"
                                                onChange={async (e) => {
                                                    const file = e.target.files?.[0];
                                                    e.target.value = '';
                                                    if (!file) return;
                                                    try {
                                                        const rawText = file.name.toLowerCase().endsWith('.pdf')
                                                            ? await extractPdfText(file)
                                                            : await file.text();
                                                        const matched = parseMarkSheetTextForRoster(
                                                            rawText,
                                                            classRoster.map((s: any) => ({ id: s.id, full_name: s.full_name || '' })),
                                                        );
                                                        if (matched.length === 0) {
                                                            setError('No student names and 0–100 scores matched this class roster in the uploaded file.');
                                                            return;
                                                        }
                                                        if (sessionConfig.class_id && classRoster.length > 0) {
                                                            setImportedClassEntries(matched);
                                                            setQuickTableOpen(true);
                                                            setSuccessMsg(`Imported scores for ${matched.length} student${matched.length === 1 ? '' : 's'} into the Quick Class Score Sheet! Review and click Save or Publish All.`);
                                                            return;
                                                        }
                                                        const firstMatch = matched[0];
                                                        const targetStudent = classRoster.find((s: any) => s.id === firstMatch.studentId);
                                                        if (targetStudent) {
                                                            await selectStudent(targetStudent as PortalUser, 0);
                                                            setForm(f => ({
                                                                ...f,
                                                                ...(firstMatch.theory_score != null ? { theory_score: String(firstMatch.theory_score) } : {}),
                                                                ...(firstMatch.classwork_score != null ? { classwork_score: String(firstMatch.classwork_score) } : {}),
                                                                ...(firstMatch.practical_score != null ? { practical_score: String(firstMatch.practical_score) } : {}),
                                                                ...(firstMatch.participation_score != null ? { participation_score: String(firstMatch.participation_score) } : {}),
                                                                ...(firstMatch.attendance_score != null ? { attendance_score: String(firstMatch.attendance_score) } : {}),
                                                                ...(firstMatch.assessment_score != null ? { assessment_score: String(firstMatch.assessment_score) } : {}),
                                                                ...(firstMatch.key_strengths ? { key_strengths: firstMatch.key_strengths } : {}),
                                                            }));
                                                            setSuccessMsg(`Imported scores for ${firstMatch.studentName} (${matched.length} student row${matched.length !== 1 ? 's' : ''} detected in file). Review and click Save!`);
                                                        }
                                                    } catch (err: any) {
                                                        setError(err?.message || 'Could not read the uploaded score file.');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>
                                </details>
                            )}
                        </div>

                        {/* Student grid — clean, focused, no duplicate bars */}
                        <div className="rounded-xl border border-border bg-card p-3 shadow-sm sm:p-5">
                            {hasChosenClass && !overrideFilters && classRoster.length > 0 && (
                                <div className="mb-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <p className="text-xs font-black text-foreground">
                                                Class Progress: {classPublishedCount} of {classRoster.length} Published
                                                {classDraftCount > 0 ? ` · ${classDraftCount} Draft${classDraftCount === 1 ? '' : 's'}` : ''}
                                                {classRemainingCount > 0 ? ` · ${classRemainingCount} Remaining` : ' · All Done!'}
                                            </p>
                                            <div className="mt-1.5 h-1.5 w-48 sm:w-64 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className="h-full rounded-full bg-primary transition-all"
                                                    style={{ width: `${Math.round((classPublishedCount / Math.max(1, classRoster.length)) * 100)}%` }}
                                                />
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setQuickTableOpen(true)}
                                                    className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-black transition-all touch-manipulation ${quickTableOpen
                                                        ? 'bg-emerald-700 text-white shadow-sm'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                        }`}
                                                >
                                                    Fast Class Sheet
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setQuickTableOpen(false)}
                                                    className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-black transition-all touch-manipulation ${!quickTableOpen
                                                        ? 'bg-primary text-primary-foreground shadow-sm'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                        }`}
                                                >
                                                    Student Cards
                                                </button>
                                            </div>
                                            {classPublishedCount > 0 && sessionConfig.class_id && sessionConfig.report_term && sessionConfig.report_period && (
                                                <button
                                                    type="button"
                                                    disabled={notifyingParents}
                                                    onClick={async () => {
                                                        if (notifyingParents) return;
                                                        setNotifyingParents(true);
                                                        setParentNotifySummary(null);
                                                        try {
                                                            const res = await apiFetch('/api/progress-reports/notify-parents', {
                                                                method: 'POST',
                                                                headers: { 'Content-Type': 'application/json' },
                                                                body: JSON.stringify({
                                                                    classId: sessionConfig.class_id,
                                                                    term: sessionConfig.report_term,
                                                                    period: sessionConfig.report_period,
                                                                }),
                                                            });
                                                            const j = await res.json().catch(() => ({}));
                                                            if (!res.ok) {
                                                                setParentNotifySummary(j.error || 'Could not notify parents.');
                                                            } else {
                                                                const parts: string[] = [];
                                                                if (j.emailQueued) parts.push(`${j.emailQueued} email${j.emailQueued === 1 ? '' : 's'}`);
                                                                if (j.whatsappQueued) parts.push(`${j.whatsappQueued} WhatsApp`);
                                                                if (j.inAppCreated) parts.push(`${j.inAppCreated} portal alert${j.inAppCreated === 1 ? '' : 's'}`);
                                                                const channelText = parts.length > 0 ? ` (${parts.join(', ')})` : '';
                                                                const missingText = j.noContacts > 0
                                                                    ? ` · ${j.noContacts} student${j.noContacts === 1 ? '' : 's'} missing parent contact`
                                                                    : '';
                                                                setParentNotifySummary(
                                                                    j.notified > 0
                                                                        ? `✓ Queued parent alerts for ${j.notified} published report${j.notified === 1 ? '' : 's'}${channelText}${missingText}.`
                                                                        : j.message || `No parent contacts found for the ${classPublishedCount} published report${classPublishedCount === 1 ? '' : 's'}.`,
                                                                );
                                                            }
                                                        } catch {
                                                            setParentNotifySummary('Network error while notifying parents. Please try again.');
                                                        } finally {
                                                            setNotifyingParents(false);
                                                        }
                                                    }}
                                                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-50 touch-manipulation"
                                                >
                                                    <span>{notifyingParents ? 'Notifying Parents…' : `Notify Parents (${classPublishedCount})`}</span>
                                                </button>
                                            )}
                                            {(() => {
                                                const nextPending = classRoster.find((stu) => !reportedIds.has(stu.id));
                                                if (!nextPending) return null;
                                                const nextIdx = filteredStudents.findIndex((stu) => stu.id === nextPending.id);
                                                return (
                                                    <button
                                                        type="button"
                                                        onClick={() => void selectStudent(nextPending as PortalUser, nextIdx >= 0 ? nextIdx : 0)}
                                                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-95 transition-opacity touch-manipulation"
                                                    >
                                                        <span>{classPublishedCount === 0 ? 'Grade One-by-One' : `Next Ungraded (${classRoster.length - classPublishedCount} left)`} →</span>
                                                    </button>
                                                );
                                            })()}
                                        </div>
                                    </div>
                                    {parentNotifySummary && (
                                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                                            <span>{parentNotifySummary}</span>
                                            <button
                                                type="button"
                                                onClick={() => setParentNotifySummary(null)}
                                                className="shrink-0 text-[11px] font-black underline opacity-80 hover:opacity-100"
                                            >
                                                Dismiss
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {hasChosenClass && !overrideFilters && quickTableOpen && classRoster.length > 0 && (
                                <QuickClassScoreTable
                                    students={classRoster as any}
                                    scoreAuthority={reportScoreAuthority}
                                    weights={effectiveWeighting.weights}
                                    sessionConfig={{
                                        school_id: sessionConfig.school_id || '',
                                        school_name: sessionConfig.school_name || '',
                                        class_id: sessionConfig.class_id || '',
                                        section_class: sessionConfig.section_class || '',
                                        course_id: sessionConfig.course_id || '',
                                        course_name: sessionConfig.course_name || '',
                                        report_term: sessionConfig.report_term || '',
                                        report_period: sessionConfig.report_period || '',
                                        term_id: sessionConfig.term_id || '',
                                        report_date: sessionConfig.report_date || '',
                                        instructor_name: sessionConfig.instructor_name || '',
                                        school_section: sessionConfig.school_section || 'school',
                                        course_duration: sessionConfig.course_duration || '',
                                        current_module: sessionConfig.current_module || '',
                                        next_module: sessionConfig.next_module || '',
                                        learning_milestones: sessionConfig.learning_milestones || [],
                                        show_payment_notice: Boolean(sessionConfig.show_payment_notice),
                                    }}
                                    importedEntries={importedClassEntries}
                                    onClearImported={() => setImportedClassEntries(null)}
                                    onOpenStudent={(stu) => {
                                        const idx = filteredStudents.findIndex((x) => x.id === stu.id);
                                        void selectStudent(stu as PortalUser, idx >= 0 ? idx : 0);
                                    }}
                                    onBatchSaved={({ publishedIds, draftedIds: newDraftIds, message }) => {
                                        if (publishedIds.length > 0) {
                                            setReportedIds((prev) => {
                                                const next = new Set(prev);
                                                publishedIds.forEach((id) => next.add(id));
                                                return next;
                                            });
                                            setDraftedIds((prev) => {
                                                const next = new Set(prev);
                                                publishedIds.forEach((id) => next.delete(id));
                                                return next;
                                            });
                                        }
                                        if (newDraftIds.length > 0) {
                                            setDraftedIds((prev) => {
                                                const next = new Set(prev);
                                                newDraftIds.forEach((id) => next.add(id));
                                                return next;
                                            });
                                        }
                                        setSuccessMsg(message);
                                    }}
                                />
                            )}
                            {!(hasChosenClass && !overrideFilters && quickTableOpen && classRoster.length > 0) && (
                            <>
                            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <h2 className="flex items-center gap-2 font-bold text-foreground">
                                        <UserGroupIcon className="h-5 w-5 text-primary" /> Students ({filteredStudents.length})
                                    </h2>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="flex rounded-xl border border-border bg-muted/40 p-0.5">
                                        {([
                                            { id: 'all', label: 'All' },
                                            { id: 'none', label: 'Not started' },
                                            { id: 'draft', label: 'Drafts' },
                                            { id: 'has', label: 'Published' },
                                        ] as const).map(tab => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setPickReportFilter(tab.id)}
                                                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${pickReportFilter === tab.id
                                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                                    : 'text-muted-foreground hover:text-foreground'
                                                    }`}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => { setOverrideFilters(v => !v); if (!overrideFilters) setClassFilter(''); else setClassFilter(sessionConfig.section_class); setSearch(''); }}
                                        className={`min-h-9 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${overrideFilters
                                            ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                            : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                                            }`}
                                    >
                                        {overrideFilters ? '✓ Showing All School Students' : 'Search All School'}
                                    </button>
                                </div>
                            </div>

                            {/* Single clean search bar */}
                            <div className="mb-4">
                                <input aria-label="Search students"
                                    type="search" placeholder="Search student by name, email or grade…"
                                    value={search} onChange={e => setSearch(e.target.value)}
                                    className="min-h-11 w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none" />
                            </div>

                            {/* Clean Student Grid (single alphabetical grid when a class is selected; grouped only in school-wide view) */}
                            {(() => {
                                const schoolScopedFiltered = filteredStudents;
                                if (schoolScopedFiltered.length === 0) {
                                    return (
                                        <div className="space-y-3 py-8 text-center">
                                            <p className="text-sm font-bold text-foreground">No students shown for this filter.</p>
                                            <p className="mx-auto max-w-md text-xs text-muted-foreground">
                                                Click <strong>Search All School</strong> above to find students outside this class, or check <strong>Classes</strong> to confirm your class roster.
                                            </p>
                                        </div>
                                    );
                                }
                                let globalIdx = 0;
                                const withIdx = schoolScopedFiltered.map(s => ({ s, idx: globalIdx++ }));
                                const hasSelectedClass = hasChosenClass && !overrideFilters;
                                const sortedGroups: Array<[string, Array<{ s: any; idx: number }>]> = hasSelectedClass
                                    ? [[sessionConfig.section_class || 'Class Roster', withIdx as any]]
                                    : (() => {
                                        const groups: Record<string, Array<{ s: any; idx: number }>> = {};
                                        withIdx.forEach(({ s, idx }) => {
                                            const key = (s as any).section_class || 'Unassigned';
                                            if (!groups[key]) groups[key] = [];
                                            groups[key].push({ s, idx });
                                        });
                                        return Object.entries(groups).sort(([a], [b]) => {
                                            if (a === 'Unassigned') return 1;
                                            if (b === 'Unassigned') return -1;
                                            return a.localeCompare(b);
                                        });
                                    })();
                                return (
                                    <div className="space-y-5">
                                        {sortedGroups.map(([groupName, items]) => (
                                            <div key={groupName}>
                                                {!hasSelectedClass && (
                                                    <div className="mb-2 flex items-center gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-primary/80">{groupName}</span>
                                                        <span className="rounded-full bg-card px-2 py-0.5 text-[11px] text-muted-foreground shadow-sm">{items.length}</span>
                                                        <div className="h-px flex-1 bg-border" />
                                                    </div>
                                                )}
                                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                                    {items.map(({ s, idx }) => (
                                                        <div key={s.id} className="group relative">
                                                            <button onClick={() => selectStudent(s as PortalUser, idx)}
                                                                className="w-full rounded-xl border border-border bg-card p-3 text-left shadow-sm transition-all hover:border-primary/50 hover:bg-primary/5 sm:p-3.5">
                                                                <div className="flex items-center gap-3">
                                                                    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-black text-primary">
                                                                        {s.full_name ? s.full_name[0] : '?'}
                                                                    </div>
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                                            <p className="truncate text-sm font-bold text-foreground">{s.full_name ?? 'Unnamed'}</p>
                                                                            {((s as any).grade || (s as any).grade_level) && (
                                                                                <span className="shrink-0 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-black uppercase text-sky-700 dark:text-sky-300">
                                                                                    {(s as any).grade || (s as any).grade_level}
                                                                                </span>
                                                                            )}
                                                                            {reportedIds.has(s.id) ? (
                                                                                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-400">Published</span>
                                                                            ) : draftedIds.has(s.id) ? (
                                                                                <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-amber-800 dark:text-amber-400">Draft</span>
                                                                            ) : (
                                                                                <span className="shrink-0 rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">Not started</span>
                                                                            )}
                                                                            {reportedIds.has(s.id) && Number((s as any)._term_drafts ?? 0) > 0 && (
                                                                                <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-amber-800 dark:text-amber-400">+ {(s as any)._term_drafts} draft</span>
                                                                            )}
                                                                        </div>
                                                                        <p className="truncate text-xs text-muted-foreground">{s.email || s.school_name}</p>
                                                                        {(s as any)._moved_to && (
                                                                            <p className="truncate text-[11px] font-medium text-sky-700 dark:text-sky-300">
                                                                                Was in {(s as any).section_class} · now {(s as any)._moved_to}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                    <span className="ml-auto flex-shrink-0 font-mono text-[10px] text-muted-foreground">#{idx + 1}</span>
                                                                </div>
                                                            </button>
                                                            {canWipeStudents && (
                                                                <button
                                                                    type="button"
                                                                    title="Permanently wipe — removes auth login and all records"
                                                                    disabled={wipingStudentId === s.id}
                                                                    onClick={(e) => { e.stopPropagation(); void wipeStudentFromBuilder(s as PortalUser); }}
                                                                    className="absolute right-2 top-2 flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-rose-600/40 bg-rose-600/10 p-2.5 text-rose-600 dark:text-rose-400 opacity-100 transition-all hover:bg-rose-600/20 disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100"
                                                                >
                                                                    {wipingStudentId === s.id
                                                                        ? <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-rose-500 border-t-transparent" />
                                                                        : <TrashIcon className="h-3.5 w-3.5" />}
                                                                </button>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                );
                            })()}
                            </>
                            )}
                        </div>
                    </div>
                )}

                {/* ══════════════════════════════════════════════════════════════
                    STEP 2: Edit per-student report
                ══════════════════════════════════════════════════════════════ */}
                {openingStudentName && (
                    <div role="status" aria-live="polite" className="rounded-xl border border-indigo-200 bg-indigo-50 p-5 text-indigo-900">
                        Opening {openingStudentName}’s report…
                    </div>
                )}
                {sessionDone && selectedStudent && !openingStudentName && (
                    <div className="space-y-3 pb-[calc(var(--app-sticky-actions-height)+0.25rem)] md:pb-0">
                        {/* Sticky Active Student & Score Context Strip — docks to top on mobile & desktop so you never lose sight of whom & what you are scoring */}
                        <BuilderContextStrip
                            studentName={form.student_name || selectedStudent?.full_name || 'Student'}
                            grade={(selectedStudent as any)?.grade_level || (selectedStudent as any)?.grade || profileGrade}
                            courseName={sessionConfig.course_name}
                            moduleName={form.student_current_module || sessionConfig.current_module}
                            overallScore={overallScore}
                            overallGrade={waecCode}
                            isDirty={isDirty}
                            isPublished={Boolean(existingReport?.is_published)}
                            filledScoresCount={filledScoresCount}
                            totalScoresCount={totalScoresCount}
                            studentIndex={currentStudentIdx}
                            totalStudents={activeNavList.length}
                            saving={saving || publishing}
                            onReturn={() => void returnToRoster()}
                            returnLabel={fromPrepare ? 'Auto-fill' : fromResults ? 'Back to Results' : 'Class List'}
                            onPrev={currentStudentIdx > 0 ? async () => {
                                if (saving || publishing || currentStudentIdx <= 0) return;
                                if (isDirty) {
                                    const saved = await handleSave(false);
                                    if (!saved) return;
                                }
                                await selectStudent(activeNavList[currentStudentIdx - 1] as PortalUser, currentStudentIdx - 1);
                                if (typeof window !== 'undefined') { window.scrollTo({ top: 0, behavior: 'smooth' }); }
                                setEditSearch('');
                            } : undefined}
                            onNext={currentStudentIdx < activeNavList.length - 1 ? async () => {
                                await saveAndNext(false);
                                setEditSearch('');
                            } : undefined}
                        />
                        {courseSyncNotice && (
                            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                                <p className="min-w-0 flex-1">{courseSyncNotice}</p>
                                <button type="button" onClick={() => setCourseSyncNotice(null)} className="flex-shrink-0 text-muted-foreground/50 hover:text-foreground">
                                    <XMarkIcon className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}
                        {duplicateWarning === 'published' && !existingReport?.is_published && (
                            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-950 dark:text-amber-200">
                                <p className="min-w-0 flex-1 font-semibold">
                                    This report is already published. Unlock it here to make changes, or open Publish &amp; Share.
                                </p>
                                <button
                                    type="button"
                                    disabled={unlockingPublished}
                                    onClick={() => void unlockPublishedReportInline()}
                                    className="flex-shrink-0 rounded-lg bg-primary px-2.5 py-1.5 font-black text-primary-foreground hover:opacity-90 disabled:opacity-50"
                                >
                                    {unlockingPublished ? 'Unlocking…' : 'Unlock to Edit'}
                                </button>
                                <Link href={returnToResultsHref} className="flex-shrink-0 rounded-lg bg-amber-600 px-2.5 py-1.5 font-black text-black">Open Publish</Link>
                            </div>
                        )}
                        {duplicateWarning === 'new-term' && (
                            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                                <p className="min-w-0 flex-1">
                                    Starting a fresh {sessionConfig.report_term} report. The previous one ({duplicateDetail}) stays in Publish.
                                </p>
                                <button type="button" onClick={() => setDuplicateWarning(null)} className="flex-shrink-0 text-muted-foreground/50 hover:text-foreground">
                                    <XMarkIcon className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}
                        {duplicateWarning === 'cross-session' && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-muted-foreground">
                                <p className="min-w-0 flex-1">
                                    Pre-filled scores are from a different course ({duplicateDetail}). Review before saving.
                                </p>
                                <button type="button" onClick={() => setDuplicateWarning(null)} className="flex-shrink-0 text-muted-foreground/50 hover:text-foreground">
                                    <XMarkIcon className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}

                        {/* ── Smart Switcher & Learner Utility Strip ── */}
                        <div className="rounded-xl border border-border bg-card p-2.5 sm:p-3 shadow-sm space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        disabled={saving || publishing}
                                        onClick={() => {
                                            skipAutoPickRef.current = true;
                                            setSelectedStudent(null);
                                            setStep('pick');
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-10 sm:min-h-9 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold text-foreground transition-colors disabled:opacity-50"
                                        title="View all members of this class"
                                    >
                                        <UserGroupIcon className="h-3.5 w-3.5 text-primary" />
                                        <span>Class List ({classRoster.length || activeNavList.length})</span>
                                    </button>
                                    {activeNavList.length > 1 && (
                                        <select
                                            aria-label="Jump to student in this class"
                                            disabled={saving || publishing}
                                            value={selectedStudent?.id || ''}
                                            onChange={(e) => {
                                                const targetId = e.target.value;
                                                const idx = activeNavList.findIndex((stu) => stu.id === targetId);
                                                if (idx < 0) return;
                                                void (async () => {
                                                    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                                                    await selectStudent(activeNavList[idx] as PortalUser, idx);
                                                    setEditSearch('');
                                                })();
                                            }}
                                            className="min-h-10 sm:min-h-9 max-w-[210px] rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground cursor-pointer disabled:opacity-50"
                                        >
                                            {activeNavList.map((stu) => {
                                                const mark = reportedIds.has(stu.id) ? '✓' : draftedIds.has(stu.id) ? '✎' : '○';
                                                return (
                                                    <option key={stu.id} value={stu.id}>
                                                        {mark} {stu.full_name}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    )}
                                    {(() => {
                                        const nextUngradedIdx = activeNavList.findIndex(
                                            (stu, idx) => idx !== currentStudentIdx && !reportedIds.has(stu.id),
                                        );
                                        if (nextUngradedIdx < 0) return null;
                                        return (
                                            <button
                                                type="button"
                                                disabled={saving || publishing}
                                                onClick={() => {
                                                    void (async () => {
                                                        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                                                        await selectStudent(activeNavList[nextUngradedIdx] as PortalUser, nextUngradedIdx);
                                                        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
                                                        setEditSearch('');
                                                    })();
                                                }}
                                                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-10 sm:min-h-9 rounded-xl bg-primary/10 border border-primary/30 text-xs font-black text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                                                title={`Jump to next ungraded student: ${activeNavList[nextUngradedIdx]?.full_name || ''}`}
                                            >
                                                <span>Next Ungraded →</span>
                                            </button>
                                        );
                                    })()}
                                    {teacherClasses.length > 1 && (
                                        <select
                                            aria-label="Switch class while editing"
                                            disabled={saving || publishing}
                                            value={sessionConfig.class_id || ''}
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                void switchClassSmart(e.target.value);
                                            }}
                                            className="min-h-10 sm:min-h-9 max-w-[180px] rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground cursor-pointer disabled:opacity-50"
                                        >
                                            <option value="" disabled>Switch class…</option>
                                            {teacherClasses.map((c: any) => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                    )}
                                    <Link
                                        href={learnerReportHref('publish', {
                                            studentId: selectedStudent?.id,
                                            classId: sessionConfig.section_class || sessionConfig.class_id,
                                            schoolId: sessionConfig.school_id,
                                            term: sessionConfig.report_term,
                                            period: sessionConfig.report_period,
                                        })}
                                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-10 sm:min-h-9 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors"
                                        title="Open Published Report View"
                                    >
                                        <span>Report View</span>
                                    </Link>
                                    {existingReport?.id && (
                                        <button
                                            type="button"
                                            disabled={saving || publishing}
                                            onClick={() => setShowMoveTermModal(true)}
                                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-10 sm:min-h-9 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-black text-amber-900 dark:text-amber-200 transition-colors disabled:opacity-50"
                                            title="Filed under the wrong term? Move this saved result to another term or academic year"
                                        >
                                            <span>Move term…</span>
                                        </button>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                    {isSchoolSection(sessionConfig.school_section) && (
                                        <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/20 px-2 py-1">
                                            <select
                                                aria-label="Active report term"
                                                disabled={saving || publishing}
                                                value={sessionConfig.report_term}
                                                onChange={(e) => void switchWorkingSessionInline(e.target.value, sessionConfig.report_period)}
                                                className="bg-transparent text-xs font-black text-foreground outline-none cursor-pointer"
                                            >
                                                {TERM_OPTIONS.map((t) => (
                                                    <option key={t} value={t} className="bg-card">{t}</option>
                                                ))}
                                            </select>
                                            <span className="text-muted-foreground">·</span>
                                            <select
                                                aria-label="Active report academic year"
                                                disabled={saving || publishing}
                                                value={sessionConfig.report_period}
                                                onChange={(e) => void switchWorkingSessionInline(sessionConfig.report_term, e.target.value)}
                                                className="bg-transparent text-xs font-black text-foreground outline-none cursor-pointer"
                                            >
                                                {sessionConfig.report_period && !ACADEMIC_YEAR_OPTIONS.includes(sessionConfig.report_period) ? (
                                                    <option value={sessionConfig.report_period} className="bg-card">{sessionConfig.report_period}</option>
                                                ) : null}
                                                {ACADEMIC_YEAR_OPTIONS.map((y) => (
                                                    <option key={y} value={y} className="bg-card">{y}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setShowHistoryPanel(prev => !prev)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-10 sm:min-h-9 rounded-xl border text-xs font-bold transition-colors ${showHistoryPanel
                                            ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                            : studentHistoryReports.length > 0
                                                ? "bg-primary/10 border-primary/30 text-primary hover:bg-primary/20"
                                                : "bg-muted/30 border-border text-muted-foreground hover:bg-muted"
                                            }`}
                                        title="View learner's past term reports and reuse remarks"
                                    >
                                        <ClockIcon className="h-3.5 w-3.5" />
                                        <span>Report history</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${showHistoryPanel ? "bg-white/20 text-white" : "bg-primary/20 text-primary"
                                            }`}>
                                            {studentHistoryReports.length}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowSettings(true)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-10 sm:min-h-9 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                                        title="Configure report branding & logo"
                                    >
                                        <Cog6ToothIcon className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Branding</span>
                                    </button>
                                </div>
                            </div>
                            <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-1.5 text-[11px]" aria-live="polite">
                                <span className="font-black text-foreground">Next: </span>
                                <span className="text-muted-foreground">
                                    {reportIsPublished
                                        ? 'Review or share this published record.'
                                        : publishQualityIssues[0] || 'Ready to publish this report.'}
                                </span>
                            </div>

                            {/* Expanded Learner History Panel */}
                            {showHistoryPanel && (
                                <div className="pt-3 border-t border-border space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                        <div className="flex items-center gap-2">
                                            <ClockIcon className="h-4 w-4 text-primary shrink-0" />
                                            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                                                Previous reports
                                            </h3>
                                        </div>
                                        <span className="text-[11px] text-muted-foreground">
                                            Switch directly to any past term, preview it, or reuse its written feedback
                                        </span>
                                    </div>

                                    {loadingHistory ? (
                                        <div className="py-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                                            <ArrowPathIcon className="h-4 w-4 animate-spin text-primary" />
                                            Loading past records...
                                        </div>
                                    ) : studentHistoryReports.length === 0 ? (
                                        <div className="py-4 text-center rounded-xl border border-dashed border-border bg-muted/10 text-xs text-muted-foreground">
                                            No previous term reports found for this student. This may be their first term on file.
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                                            {studentHistoryReports.map((report) => {
                                                const isCurrentReport = report.id === existingReport?.id;
                                                const score = report.overall_score != null ? Math.round(Number(report.overall_score)) : null;
                                                const grade = report.overall_grade || (score != null ? reportGrade(score).g : null);
                                                return (
                                                    <div
                                                        key={report.id}
                                                        className={`p-3 rounded-xl border transition-all ${isCurrentReport
                                                            ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                                                            : "border-border bg-card hover:border-primary/30"
                                                            }`}
                                                    >
                                                        <div className="flex items-start justify-between gap-2 mb-1.5">
                                                            <div className="min-w-0 flex-1">
                                                                <span className="text-xs font-black text-foreground block truncate">
                                                                    {report.report_term || 'Term'} {report.report_period ? `· ${report.report_period}` : ''}
                                                                </span>
                                                                <p className="text-[11px] text-muted-foreground truncate">
                                                                    {report.course_name || report.section_class || 'Course'}
                                                                </p>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                                {score != null && (
                                                                    <span className="px-2 py-0.5 rounded-md bg-muted text-[11px] font-black text-foreground whitespace-nowrap">
                                                                        {score}% {grade ? `· ${grade}` : ''}
                                                                    </span>
                                                                )}
                                                                {report.is_published ? (
                                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                                                        Published
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-500/10 text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                                                        Draft
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {report.key_strengths || report.areas_for_growth ? (
                                                            <div className="space-y-1 bg-muted/20 p-2 rounded-lg mb-2 text-[11px]">
                                                                {report.key_strengths && (
                                                                    <p className="text-muted-foreground line-clamp-2 italic">
                                                                        <strong className="not-italic text-foreground">Strengths:</strong> "{report.key_strengths}"
                                                                    </p>
                                                                )}
                                                                {report.areas_for_growth && (
                                                                    <p className="text-muted-foreground line-clamp-1 italic">
                                                                        <strong className="not-italic text-foreground">Growth:</strong> "{report.areas_for_growth}"
                                                                    </p>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <p className="text-[10px] text-muted-foreground/60 italic mb-2">
                                                                No remarks recorded on this report.
                                                            </p>
                                                        )}

                                                        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1.5 border-t border-border/50">
                                                            <button
                                                                type="button"
                                                                onClick={() => setViewingHistoryReport(report)}
                                                                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-9 rounded-xl border border-border bg-muted/40 hover:bg-muted active:bg-muted/80 text-xs font-bold text-foreground transition-colors touch-manipulation"
                                                            >
                                                                <EyeIcon className="h-3.5 w-3.5 text-muted-foreground" />
                                                                <span>Preview</span>
                                                            </button>
                                                            {!isCurrentReport && !report.is_published && report.report_term && report.report_period ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setShowHistoryPanel(false);
                                                                        void switchWorkingSessionInline(
                                                                            report.report_term!,
                                                                            report.report_period!,
                                                                            report.id,
                                                                        );
                                                                    }}
                                                                    className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground hover:opacity-90"
                                                                >
                                                                    Switch &amp; Edit
                                                                </button>
                                                            ) : null}
                                                            {!isCurrentReport && report.student_id ? (
                                                                <Link
                                                                    href={learnerReportHref(report.is_published ? 'publish' : 'write', {
                                                                        studentId: report.student_id,
                                                                        reportId: report.id,
                                                                        classId: report.class_id,
                                                                        courseId: report.course_id,
                                                                        schoolId: report.school_id,
                                                                        term: report.report_term,
                                                                        period: report.report_period,
                                                                        from: 'results',
                                                                    })}
                                                                    onClick={(e) => {
                                                                        e.preventDefault();
                                                                        setShowHistoryPanel(false);
                                                                        void openSavedReportDirectly(report);
                                                                    }}
                                                                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                                                                >
                                                                    {report.is_published ? 'Open record' : 'Open draft'}
                                                                </Link>
                                                            ) : null}
                                                            {(report.key_strengths || report.areas_for_growth) && !isCurrentReport && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => reusePastReportRemarks(report)}
                                                                    className="inline-flex items-center gap-1 px-3 py-1.5 min-h-9 rounded-xl border border-primary/30 bg-primary/10 hover:bg-primary/20 active:bg-primary/30 text-xs font-bold text-primary transition-colors touch-manipulation"
                                                                    title="Copy feedback &amp; recommendations into current editor form"
                                                                >
                                                                    <DocumentDuplicateIcon className="h-3.5 w-3.5" />
                                                                    <span>Reuse Remarks</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Setup — collapsed so teachers land on scores immediately */}
                        <Section
                            title="Student Profile &amp; Template (Optional)"
                            description={
                                suggestedModule
                                    ? 'Module tip ready — expand to apply · class, design, identity'
                                    : 'Template style, photo, class section & modules (defaults active)'
                            }
                            priority="secondary"
                            collapsible
                            defaultOpen={false}
                        >
                            <div className="space-y-3">
                                <p className="text-xs font-bold text-foreground">Report Design</p>
                                <div className="flex bg-muted/30 border border-border p-1 rounded-xl overflow-hidden">
                                    {(['standard', 'modern', 'printable'] as const).map((s) => (
                                        <button key={s} type="button" onClick={() => setReportStyle(s)}
                                            className={`flex-1 min-h-11 py-2 text-[10px] font-black uppercase transition-all ${reportStyle === s ? 'bg-primary text-white shadow-lg' : 'text-muted-foreground hover:text-foreground'}`}>
                                            {s}
                                        </button>
                                    ))}
                                </div>
                                {reportStyle === 'modern' && (
                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { id: 'industrial', name: 'Industrial', color: 'bg-slate-900', border: 'border-primary' },
                                            { id: 'executive', name: 'Executive', color: 'bg-[#FDFBF2]', border: 'border-slate-800' },
                                            { id: 'futuristic', name: 'Futuristic', color: 'bg-[#050510]', border: 'border-cyan-500' },
                                        ].map((t) => (
                                            <button key={t.id} type="button" onClick={() => setModernTemplateId(t.id as any)}
                                                className={cn('flex min-h-11 flex-col items-center justify-center py-3 border rounded-xl transition-all', modernTemplateId === t.id ? 'border-primary bg-primary/10' : 'border-border bg-muted/20')}>
                                                <div className={cn('w-8 h-8 mb-1 relative overflow-hidden', t.color)}>
                                                    <div className={cn('absolute inset-0.5 border-[0.5px] opacity-40', t.border)} />
                                                </div>
                                                <span className="text-[10px] font-black uppercase text-foreground">{t.name}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div className="space-y-3 border-t border-border/50 pt-4">
                                <p className="text-xs font-bold text-foreground">Student Identity</p>
                                <div className="flex flex-col sm:flex-row items-start gap-4">
                                    <div className="relative">
                                        <div className="w-24 h-24 rounded-xl bg-card border-2 border-dashed border-border flex items-center justify-center overflow-hidden">
                                            {form.photo_url ? <img src={form.photo_url} className="w-full h-full object-cover" alt="Student" /> : <UserGroupIcon className="w-8 h-8 text-muted-foreground" />}
                                            {uploading && <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><ArrowPathIcon className="w-6 h-6 animate-spin text-foreground" /></div>}
                                        </div>
                                        <label className="absolute -bottom-2 -right-2 bg-primary p-2.5 rounded-xl border border-border cursor-pointer">
                                            <ArrowUpTrayIcon className="w-4 h-4 text-foreground" />
                                            <input type="file" className="hidden" accept="image/*" onChange={handlePhotoUpload} />
                                        </label>
                                    </div>
                                    <div className="flex-1 space-y-3 w-full">
                                        <Field label="Full Name">
                                            <div className="flex flex-col sm:flex-row gap-2">
                                                <input value={form.student_name} onChange={e => setForm(f => ({ ...f, student_name: e.target.value }))} className={`${INPUT} min-h-11`} />
                                                <button type="button" onClick={saveStudentProfile} disabled={savingProfile}
                                                    className="min-h-11 rounded-xl border border-primary/30 bg-primary/10 px-3 text-xs font-black text-primary disabled:opacity-50">
                                                    {savingProfile ? 'Saving…' : 'Save to profile'}
                                                </button>
                                            </div>
                                        </Field>
                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                            <div className="p-3 bg-muted/20 border border-border rounded-xl">
                                                <p className="text-[10px] font-bold text-muted-foreground uppercase mb-0.5">School</p>
                                                <p className="text-sm font-semibold text-muted-foreground truncate">{sessionConfig.school_name || '—'}</p>
                                            </div>
                                            <div className="p-3 bg-muted/20 border border-border rounded-xl">
                                                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Class</label>
                                                <select value={profileGrade} onChange={e => setProfileGrade(e.target.value)} className="w-full min-h-10 bg-transparent text-sm">
                                                    <option value="" className="bg-background">Select —</option>
                                                    {Array.from(new Set([...(profileGrade && !(SINGLE_GRADES as readonly string[]).includes(profileGrade) ? [profileGrade] : []), ...SINGLE_GRADES])).map(g => <option key={g} value={g} className="bg-background">{g}</option>)}
                                                </select>
                                            </div>
                                            <div className="p-3 bg-muted/20 border border-border rounded-xl">
                                                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Class / Section</label>
                                                <select aria-label="Report class or section" value={form.section_class} onChange={e => setForm(f => ({ ...f, section_class: e.target.value }))} className="w-full min-h-10 bg-transparent text-sm">
                                                    <option value="" className="bg-background">Select —</option>
                                                    {teacherClasses
                                                        .filter(c => !sessionConfig.school_id || c.school_id === sessionConfig.school_id)
                                                        .map(c => <option key={`cls-${c.id}`} value={c.name} className="bg-background">{c.name}</option>)}
                                                    {distinctClasses
                                                        .filter(c => !teacherClasses.some(tc => tc.name === c))
                                                        .map(c => <option key={`dist-${c}`} value={c} className="bg-background">{c}</option>)}
                                                    {CLASS_PRESETS
                                                        .filter(c => !teacherClasses.some(tc => tc.name === c) && !distinctClasses.includes(c))
                                                        .map(c => <option key={`pre-${c}`} value={c} className="bg-background">{c}</option>)}
                                                </select>
                                            </div>
                                            <div className="p-3 bg-muted/20 border border-border rounded-xl">
                                                <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">Gender</label>
                                                <select value={form.gender} onChange={e => setForm(f => ({ ...f, gender: e.target.value as '' | 'male' | 'female' }))} className="w-full min-h-10 bg-transparent text-sm">
                                                    <option value="" className="bg-background">—</option>
                                                    <option value="male" className="bg-background">Male</option>
                                                    <option value="female" className="bg-background">Female</option>
                                                </select>
                                            </div>
                                        </div>
                                        {(sessionConfig.fee_label || sessionConfig.fee_amount) && (
                                            <Field label={`Payment Status${sessionConfig.fee_label ? ` — ${sessionConfig.fee_label}` : ''}`}>
                                                <select value={form.fee_status} onChange={e => setForm(f => ({ ...f, fee_status: e.target.value as any }))} className={`${INPUT} min-h-11`}>
                                                    <option value="">— Not specified —</option>
                                                    <option value="paid">Paid</option>
                                                    <option value="outstanding">Outstanding</option>
                                                    <option value="partial">Partial</option>
                                                    <option value="sponsored">Sponsored</option>
                                                    <option value="waived">Waived</option>
                                                </select>
                                            </Field>
                                        )}
                                        <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/10 px-3 py-2.5">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const next = !form.show_payment_notice;
                                                    setForm(f => ({ ...f, show_payment_notice: next }));
                                                    setSessionConfig(s => ({ ...s, show_payment_notice: next }));
                                                }}
                                                className={`relative h-6 w-10 flex-shrink-0 rounded-full transition-colors ${form.show_payment_notice ? 'bg-primary' : 'bg-muted'}`}
                                                aria-pressed={form.show_payment_notice}
                                            >
                                                <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-card shadow transition-transform ${form.show_payment_notice ? 'translate-x-4' : 'translate-x-0'}`} />
                                            </button>
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-foreground">Next-term payment notice</p>
                                                <p className="text-[10px] text-muted-foreground">Print bank details on this report</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="space-y-3 border-t border-border/50 pt-4">
                                <p className="text-xs font-bold text-foreground">Module progress</p>
                                {suggestedModule && (
                                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-muted-foreground">
                                        <p className="min-w-0 flex-1">
                                            From last report: <strong className="text-foreground">{suggestedModule.current}</strong>
                                            {suggestedModule.next && <> → <strong className="text-foreground">{suggestedModule.next}</strong></>}
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSessionConfig(s => ({ ...s, current_module: suggestedModule.current, next_module: suggestedModule.next }));
                                                setForm(f => ({
                                                    ...f,
                                                    student_current_module: suggestedModule.current,
                                                    student_next_module: suggestedModule.next,
                                                }));
                                                setSuggestedModule(null);
                                            }}
                                            className="min-h-9 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300"
                                        >
                                            Apply
                                        </button>
                                        <button type="button" onClick={() => setSuggestedModule(null)} className="flex-shrink-0 text-muted-foreground/50 hover:text-foreground" aria-label="Dismiss">
                                            <XMarkIcon className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                )}
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Field label="Current Module">
                                        <input list="stu-cur-mod-list" value={form.student_current_module || sessionConfig.current_module}
                                            onChange={e => setForm(f => {
                                                const val = e.target.value;
                                                const sugg = getSuggestionsForCourse();
                                                const idx = sugg.modules.indexOf(val);
                                                const autoNext = idx >= 0 ? sugg.next[idx] : '';
                                                return { ...f, student_current_module: val, ...(autoNext && !f.student_next_module ? { student_next_module: autoNext } : {}) };
                                            })}
                                            className={`${INPUT} min-h-11`} placeholder={sessionConfig.current_module || 'Current module'} />
                                        <datalist id="stu-cur-mod-list">{getSuggestionsForCourse().modules.map(m => <option key={m} value={m} />)}</datalist>
                                    </Field>
                                    <Field label="Next Module">
                                        <input list="stu-nxt-mod-list" value={form.student_next_module || sessionConfig.next_module}
                                            onChange={e => setForm(f => ({ ...f, student_next_module: e.target.value }))}
                                            className={`${INPUT} min-h-11`} placeholder={sessionConfig.next_module || 'Next module'} />
                                        <datalist id="stu-nxt-mod-list">{getSuggestionsForCourse().next.map(m => <option key={m} value={m} />)}</datalist>
                                    </Field>
                                </div>
                            </div>
                            <div className="border-t border-border/50 pt-4">
                                <SessionSummaryBar />
                            </div>
                        </Section>

                        {/* Alerts */}
                        {error && (
                            <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">
                                <ExclamationTriangleIcon className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                                <p className="text-rose-600 dark:text-rose-400 text-xs font-semibold">{error}</p>
                                <button onClick={() => setError('')} className="ml-auto text-rose-600/50 dark:text-rose-400/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors flex-shrink-0">
                                    <XMarkIcon className="w-4 h-4" />
                                </button>
                            </div>
                        )}
                        {success && (
                            <div className="flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
                                <CheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                                <p className="text-emerald-600 dark:text-emerald-400 text-xs font-semibold">{success}</p>
                            </div>
                        )}

                        {/* Per-student form — spacious 7/5 desktop split, clean single-column mobile */}
                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">

                            {/* Left column (7/12): Scores & Learning Habits */}
                            <div className="space-y-3 xl:col-span-7">

                                {/* Scores */}
                                <EvidenceEditorPanel title="Scores & Performance">
                                    {fetchingStats ? (
                                        <ScorePanelSkeleton />
                                    ) : (
                                        <div className="space-y-3">
                                            {/* Single clean top strip: Live Score + Pull Recorded + Finger-Safe Lock */}
                                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/25 px-3 py-2.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-lg font-black tabular-nums text-foreground leading-none">
                                                        {previewShowsScores ? (
                                                            useActualPaperBoard && effectiveHostTotalMark
                                                                ? formatHostTotalWithPercent(effectiveHostTotalMark)
                                                                : `${overallScore}/100 (${overallScore.toFixed(2)}%)`
                                                        ) : '—'}
                                                    </span>
                                                    {previewShowsScores ? (
                                                        isPartiallyFilled ? (
                                                            <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300">
                                                                Draft ({filledScoresCount}/{totalScoresCount})
                                                            </span>
                                                        ) : (
                                                            <span className="rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 text-xs font-black text-primary">
                                                                {waecCode} · {overallScore >= 45 ? 'Pass' : 'Below Pass'}
                                                            </span>
                                                        )
                                                    ) : (
                                                        <span className="text-[11px] font-semibold text-muted-foreground">Enter scores below</span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={scoresLocked}
                                                        onClick={() => {
                                                            guardAutomaticScoreEdit(() => {
                                                                let filledAny = false;
                                                                setStudentStats((prev) => {
                                                                    const nextPapers: HostPaperMarks = { ...prev.hostPapers };
                                                                    const t1Cap = paperMaxOverrides.first_test ?? SUGGESTED_HOST_PAPER_MAX.first_test;
                                                                    const exCap = paperMaxOverrides.examination ?? SUGGESTED_HOST_PAPER_MAX.examination;
                                                                    if (!nextPapers.first_test && prev.evalScore > 0) {
                                                                        nextPapers.first_test = markFromEarned(Math.round((prev.evalScore * t1Cap) / 100), t1Cap);
                                                                        filledAny = true;
                                                                    }
                                                                    if (!nextPapers.examination && prev.cbtScore > 0) {
                                                                        nextPapers.examination = markFromEarned(Math.round((prev.cbtScore * exCap) / 100), exCap);
                                                                        filledAny = true;
                                                                    }
                                                                    const nextTotal = hostSchoolTotal(nextPapers);
                                                                    return {
                                                                        ...prev,
                                                                        hostPapers: nextPapers,
                                                                        firstTest: nextPapers.first_test?.percent ?? null,
                                                                        secondTest: nextPapers.second_test?.percent ?? null,
                                                                        examination: nextPapers.examination?.percent ?? null,
                                                                        hostTotal: nextTotal?.percent ?? null,
                                                                        hostTotalMark: nextTotal,
                                                                    };
                                                                });
                                                                const autoExam = smartExamScore != null ? String(smartExamScore) : '';
                                                                const autoTest = combinedTestAvg != null ? String(combinedTestAvg) : '';
                                                                const autoClasswork = studentStats.assignmentAvg > 0 ? String(studentStats.assignmentAvg) : '';
                                                                const autoAssign = studentStats.totalAssignments > 0 ? String(studentStats.assignmentPct) : '';
                                                                const autoAttend = studentStats.totalSessions > 0 ? String(Math.round((studentStats.attendance / studentStats.totalSessions) * 100)) : '';
                                                                setForm((f) => {
                                                                    const nextExam = isUnsetScore(f.theory_score) && autoExam ? autoExam : f.theory_score;
                                                                    const nextTest = isUnsetScore(f.assessment_score) && autoTest ? autoTest : f.assessment_score;
                                                                    const nextClasswork = isUnsetScore(f.classwork_score) && autoClasswork ? autoClasswork : f.classwork_score;
                                                                    const nextAssign = isUnsetScore(f.attendance_score) && autoAssign ? autoAssign : f.attendance_score;
                                                                    const nextAttend = isUnsetScore(f.participation_score) && autoAttend ? autoAttend : f.participation_score;
                                                                    if (nextExam !== f.theory_score || nextTest !== f.assessment_score || nextClasswork !== f.classwork_score || nextAssign !== f.attendance_score || nextAttend !== f.participation_score) {
                                                                        filledAny = true;
                                                                    }
                                                                    return {
                                                                        ...f,
                                                                        ...(reportScoreAuthority !== 'host_school' ? {
                                                                            theory_score: nextExam,
                                                                            assessment_score: nextTest,
                                                                        } : {}),
                                                                        classwork_score: nextClasswork,
                                                                        attendance_score: nextAssign,
                                                                        participation_score: nextAttend,
                                                                    };
                                                                });
                                                                if (filledAny) {
                                                                    setIsDirty(true);
                                                                    setSuccessMsg('Pulled recorded exam, test, classwork & attendance marks!');
                                                                } else {
                                                                    setSuccessMsg('No new recorded CBT or assignment marks found for this term — enter scores directly below.');
                                                                }
                                                            });
                                                        }}
                                                        className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-black text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-45"
                                                    >
                                                        <SparklesIcon className="h-3.5 w-3.5" />
                                                        Pull Recorded
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setScoresLocked((v) => !v)}
                                                        className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors touch-manipulation ${
                                                            scoresLocked
                                                                ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                                                                : 'border-border bg-card text-foreground hover:bg-muted'
                                                        }`}
                                                    >
                                                        <span>{scoresLocked ? '🔒 Locked' : '🔓 Lock'}</span>
                                                    </button>
                                                </div>
                                            </div>

                                            {studentStats.pendingCbt > 0 && (
                                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
                                                    <p className="font-bold text-amber-900 dark:text-amber-200">
                                                        {studentStats.pendingCbt} CBT script{studentStats.pendingCbt === 1 ? '' : 's'} awaiting Theory grading
                                                    </p>
                                                    <Link
                                                        href={
                                                            studentStats.pendingCbtExamId && studentStats.pendingCbtSessionId
                                                                ? `/dashboard/cbt/${studentStats.pendingCbtExamId}/sessions/${studentStats.pendingCbtSessionId}/grade`
                                                                : '/dashboard/cbt'
                                                        }
                                                        className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-700 hover:bg-amber-800 px-2.5 py-1 text-[11px] font-black text-white transition-colors"
                                                    >
                                                        Grade Theory →
                                                    </Link>
                                                </div>
                                            )}

                                            <fieldset disabled={scoresLocked} className={scoresLocked ? 'space-y-3 opacity-75' : 'space-y-3'}>
                                                {/* 1. CORE ACADEMIC PAPERS — Actual marks (e.g. 15/20, 18/20, 50/60) with touch sliders */}
                                                <div className="overflow-hidden rounded-xl border border-primary/25 bg-card">
                                                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border bg-primary/[0.04] px-3 py-1.5">
                                                        <span className="text-[10px] font-black uppercase tracking-wider text-foreground">
                                                            Core Academic Papers (Actual Marks · /100)
                                                        </span>
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            {HOST_PAPER_SCALE_PRESETS.map((preset) => {
                                                                const presetScope =
                                                                    preset.papers.length === 3
                                                                        ? 'three_papers'
                                                                        : preset.papers.length === 2
                                                                            ? 'one_test_exam'
                                                                            : 'exam_only';
                                                                const activeExMax = studentStats.hostPapers.examination?.max ?? paperMaxOverrides.examination ?? 60;
                                                                const activeT1Max = studentStats.hostPapers.first_test?.max ?? paperMaxOverrides.first_test ?? 20;
                                                                const isSelected =
                                                                    (hostPaperScope === presetScope || (hostPaperScope === 'auto' && preset.id === '20_20_60' && Object.keys(paperMaxOverrides).length === 0)) &&
                                                                    activeExMax === (preset.maxByKind.examination ?? 60) &&
                                                                    (preset.papers.length === 1 || activeT1Max === (preset.maxByKind.first_test ?? 20));
                                                                return (
                                                                    <button
                                                                        key={preset.id}
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setHostPaperScope(presetScope);
                                                                            setPaperMaxOverrides(preset.maxByKind);
                                                                            setStudentStats((prev) => {
                                                                                const nextHostPapers: HostPaperMarks = {
                                                                                    first_test: null,
                                                                                    second_test: null,
                                                                                    examination: null,
                                                                                };
                                                                                for (const kind of preset.papers) {
                                                                                    const ceiling = preset.maxByKind[kind] ?? SUGGESTED_HOST_PAPER_MAX[kind];
                                                                                    const existingEarned = prev.hostPapers[kind]?.earned;
                                                                                    if (existingEarned != null) {
                                                                                        nextHostPapers[kind] = markFromEarned(Math.min(existingEarned, ceiling), ceiling);
                                                                                    }
                                                                                }
                                                                                const nextTotal = hostSchoolTotal(nextHostPapers, preset.papers);
                                                                                return {
                                                                                    ...prev,
                                                                                    hostPapers: nextHostPapers,
                                                                                    firstTest: nextHostPapers.first_test?.percent ?? null,
                                                                                    secondTest: nextHostPapers.second_test?.percent ?? null,
                                                                                    examination: nextHostPapers.examination?.percent ?? null,
                                                                                    hostTotal: nextTotal?.percent ?? null,
                                                                                    hostTotalMark: nextTotal,
                                                                                };
                                                                            });
                                                                            setIsDirty(true);
                                                                        }}
                                                                        className={`rounded-md px-2 py-0.5 text-[10px] font-black transition-colors ${isSelected
                                                                            ? 'bg-primary text-primary-foreground shadow-sm'
                                                                            : 'border border-border bg-card text-foreground hover:border-primary/50 hover:text-primary'
                                                                            }`}
                                                                    >
                                                                        {preset.label}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                    <div className={`grid grid-cols-1 gap-2 p-2.5 ${hostPaperRows.length === 1 ? 'sm:grid-cols-1' : hostPaperRows.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                                                        {hostPaperRows.map((row) => {
                                                            const pct = row.mark?.percent ?? null;
                                                            const currentMax = row.mark?.max ?? paperMaxOverrides[row.kind] ?? row.suggestedMax;
                                                            const currentEarned = row.mark ? String(row.mark.earned) : '';
                                                            const sliderVal = row.mark ? row.mark.earned : 0;
                                                            const paperColor = row.kind === 'examination' ? '#6366f1' : row.kind === 'first_test' ? '#f43f5e' : '#0ea5e9';
                                                            return (
                                                                <div key={row.kind} className="rounded-xl border border-border bg-muted/15 p-2.5 space-y-2">
                                                                    <div className="flex items-center justify-between gap-1">
                                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                                            <span className="h-2 w-2 rounded-full shrink-0" style={{ background: paperColor }} />
                                                                            <span className="truncate text-[11px] font-black uppercase tracking-wider text-foreground">
                                                                                {hostPaperRows.length === 2 && row.kind === 'first_test' ? 'Test (CA)' : row.label}
                                                                            </span>
                                                                        </div>
                                                                        <div className="flex items-center gap-1 shrink-0">
                                                                            {pct != null && (
                                                                                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-black text-primary tabular-nums">{pct}%</span>
                                                                            )}
                                                                            {row.mark && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => updateInlineHostPaper(row.kind, '', currentMax)}
                                                                                    className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                                    aria-label={`Clear ${row.label}`}
                                                                                    title={`Clear ${row.label} (skip paper)`}
                                                                                >
                                                                                    <XMarkIcon className="h-3 w-3" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                    <input
                                                                        type="range"
                                                                        min="0"
                                                                        max={currentMax}
                                                                        value={sliderVal}
                                                                        aria-label={`${row.label} slider out of ${currentMax}`}
                                                                        onChange={(e) => updateInlineHostPaper(row.kind, e.target.value, currentMax)}
                                                                        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted/50 outline-none touch-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-sm"
                                                                        style={{
                                                                            touchAction: 'none',
                                                                            background: row.mark
                                                                                ? `linear-gradient(to right, ${paperColor} ${Math.round((sliderVal / Math.max(1, currentMax)) * 100)}%, rgba(148,163,184,0.25) ${Math.round((sliderVal / Math.max(1, currentMax)) * 100)}%)`
                                                                                : 'rgba(148,163,184,0.25)',
                                                                        }}
                                                                    />
                                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                                        <input
                                                                            type="text"
                                                                            inputMode="numeric"
                                                                            enterKeyHint="next"
                                                                            data-score-input="true"
                                                                            aria-label={`${row.label} score earned`}
                                                                            value={currentEarned}
                                                                            placeholder="—"
                                                                            onWheel={(e) => e.currentTarget.blur()}
                                                                            onFocus={(e) => e.currentTarget.select()}
                                                                            onChange={(e) => {
                                                                                const raw = e.target.value.replace(/[^0-9]/g, '');
                                                                                updateInlineHostPaper(row.kind, raw, currentMax);
                                                                            }}
                                                                            onKeyDown={(e) => {
                                                                                if (e.key === 'Enter') {
                                                                                    e.preventDefault();
                                                                                    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-score-input="true"]:not(:disabled)'));
                                                                                    const idx = inputs.indexOf(e.currentTarget);
                                                                                    if (idx >= 0 && idx < inputs.length - 1) {
                                                                                        inputs[idx + 1].focus();
                                                                                        inputs[idx + 1].select();
                                                                                    }
                                                                                }
                                                                            }}
                                                                            className="h-10 min-w-0 w-full flex-1 rounded-lg border border-border bg-card text-center text-base sm:text-sm font-black focus:border-primary focus:outline-none tabular-nums touch-manipulation"
                                                                            style={{ color: row.mark ? paperColor : undefined }}
                                                                        />
                                                                        <span className="shrink-0 text-xs font-bold text-muted-foreground">/</span>
                                                                        <input
                                                                            type="text"
                                                                            inputMode="numeric"
                                                                            aria-label={`${row.label} maximum marks`}
                                                                            value={String(currentMax)}
                                                                            onWheel={(e) => e.currentTarget.blur()}
                                                                            onFocus={(e) => e.currentTarget.select()}
                                                                            onChange={(e) => {
                                                                                const rawMax = Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || row.suggestedMax);
                                                                                setPaperMaxOverrides((prev) => ({ ...prev, [row.kind]: rawMax }));
                                                                                if (currentEarned !== '') {
                                                                                    updateInlineHostPaper(row.kind, currentEarned, rawMax);
                                                                                }
                                                                            }}
                                                                            className="h-10 w-12 shrink-0 rounded-lg border border-border bg-background text-center text-sm sm:text-xs font-bold text-muted-foreground focus:border-primary focus:outline-none tabular-nums touch-manipulation"
                                                                        />
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                {/* 2. UNIFIED CLASS ACTIVITIES & LEARNING HABITS (Percentage % + Smart Qualifiers merged into one section) */}
                                                {(() => {
                                                    const qualifierFor = (qKey: 'participation_grade' | 'projects_grade' | 'homework_grade', s: number): string[] => {
                                                        if (qKey === 'participation_grade') {
                                                            if (s >= 85) return ['Active Learner', 'Consistently Attentive', 'Shows Initiative'];
                                                            if (s >= 70) return ['Improving Steadily', 'Asks Good Questions'];
                                                            if (s >= 50) return ['Needs Encouragement', 'Helps Peers'];
                                                            return ['Rarely Participates', 'Easily Distracted'];
                                                        }
                                                        if (qKey === 'projects_grade') {
                                                            if (s >= 85) return ['Strong Deliverables', 'Built & Deployed', 'Creative Solutions'];
                                                            if (s >= 70) return ['Projects Complete', 'Mostly Complete', 'Creative Solutions'];
                                                            if (s >= 50) return ['Partially Submitted', 'Requires Rework'];
                                                            return ['Needs Improvement', 'Incomplete Labs'];
                                                        }
                                                        if (s >= 85) return ['Always Submitted', 'Consistently On-time', 'Improving Pattern'];
                                                        if (s >= 70) return ['Above Average', 'Needs Catch-up'];
                                                        if (s >= 50) return ['Partially Complete', 'Improving Pattern', 'Inconsistent Effort'];
                                                        return ['Rarely Submitted', 'Below Expectation'];
                                                    };

                                                    const activityFields: Array<{
                                                        key: keyof typeof form;
                                                        label: string;
                                                        color: string;
                                                        autoValue: string | null;
                                                        qualifierKey?: 'participation_grade' | 'projects_grade' | 'homework_grade';
                                                        picks?: string[];
                                                        placeholder?: string;
                                                    }> = [
                                                        {
                                                            key: 'classwork_score',
                                                            label: 'In-Class Exercises',
                                                            color: '#06b6d4',
                                                            autoValue: studentStats.assignmentAvg > 0 ? String(studentStats.assignmentAvg) : null,
                                                            qualifierKey: 'participation_grade',
                                                            picks: CLASSWORK_PICKS,
                                                            placeholder: 'e.g. Active Learner',
                                                        },
                                                        {
                                                            key: 'practical_score',
                                                            label: 'Hands-On Practical & Projects',
                                                            color: '#8b5cf6',
                                                            autoValue: null,
                                                            qualifierKey: 'projects_grade',
                                                            picks: PROJECTS_PICKS,
                                                            placeholder: 'e.g. Strong Deliverables',
                                                        },
                                                        {
                                                            key: 'attendance_score',
                                                            label: 'Homework & Assignments',
                                                            color: '#10b981',
                                                            autoValue: studentStats.totalAssignments > 0 ? String(studentStats.assignmentPct) : null,
                                                            qualifierKey: 'homework_grade',
                                                            picks: HOMEWORK_PICKS,
                                                            placeholder: 'e.g. Always Submitted',
                                                        },
                                                        {
                                                            key: 'participation_score',
                                                            label: 'Class Attendance',
                                                            color: '#f59e0b',
                                                            autoValue: studentStats.totalSessions > 0 ? String(Math.round((studentStats.attendance / studentStats.totalSessions) * 100)) : null,
                                                        },
                                                    ];
                                                    const filledOptCount = activityFields.filter((f) => !isUnsetScore(form[f.key])).length;
                                                    const applyActivityScore = (
                                                        scoreKey: keyof typeof form,
                                                        nextVal: string,
                                                        qualifierKey?: 'participation_grade' | 'projects_grade' | 'homework_grade',
                                                    ) => {
                                                        guardAutomaticScoreEdit(() => {
                                                            setForm((f) => {
                                                                const updates: Partial<typeof f> = { [scoreKey]: nextVal };
                                                                if (qualifierKey && nextVal !== '') {
                                                                    const num = parseInt(nextVal, 10);
                                                                    if (Number.isFinite(num)) {
                                                                        updates[qualifierKey] = qualifierFor(qualifierKey, num)[0] ?? f[qualifierKey];
                                                                    }
                                                                }
                                                                return { ...f, ...updates };
                                                            });
                                                            setIsDirty(true);
                                                        }, scoreKey);
                                                    };

                                                    return (
                                                        <div className="overflow-hidden rounded-xl border border-border bg-muted/10">
                                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-1.5">
                                                                <div className="flex items-center gap-2 min-w-0">
                                                                    <span className="text-[10px] font-black uppercase tracking-wider text-foreground">
                                                                        Class Activities &amp; Learning Habits (% · Optional)
                                                                    </span>
                                                                    <span className="rounded-md bg-card border border-border px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                                                                        {filledOptCount > 0 ? `${filledOptCount}/4 on card` : 'Optional'}
                                                                    </span>
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setForm((f) => {
                                                                            const cwScore = !isUnsetScore(f.classwork_score) ? (parseFloat(String(f.classwork_score)) || 0) : overallScore;
                                                                            const prScore = !isUnsetScore(f.practical_score) ? (parseFloat(String(f.practical_score)) || 0) : overallScore;
                                                                            const hwScore = !isUnsetScore(f.attendance_score) ? (parseFloat(String(f.attendance_score)) || 0) : overallScore;
                                                                            return {
                                                                                ...f,
                                                                                participation_grade: qualifierFor('participation_grade', cwScore)[0],
                                                                                projects_grade: qualifierFor('projects_grade', prScore)[0],
                                                                                homework_grade: qualifierFor('homework_grade', hwScore)[0],
                                                                            };
                                                                        });
                                                                        setIsDirty(true);
                                                                        setSuccessMsg('Learning habits matched to current scores!');
                                                                    }}
                                                                    className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-black text-primary hover:bg-primary/20"
                                                                >
                                                                    <SparklesIcon className="h-3 w-3" />
                                                                    Smart Match Habits
                                                                </button>
                                                            </div>
                                                            <div className="grid grid-cols-1 gap-2 p-2.5 sm:grid-cols-2">
                                                                {activityFields.map(({ key, label, color, autoValue, qualifierKey, picks, placeholder }) => {
                                                                    const isUnset = isUnsetScore(form[key]);
                                                                    const val = Math.min(100, Math.max(0, parseInt(String(form[key]), 10) || 0));
                                                                    const qVal = qualifierKey ? String(form[qualifierKey] ?? '') : '';
                                                                    const refScore = !isUnset ? val : overallScore;
                                                                    const chips = qualifierKey
                                                                        ? Array.from(new Set([
                                                                            ...(qVal && picks?.includes(qVal) ? [qVal] : []),
                                                                            ...qualifierFor(qualifierKey, refScore),
                                                                        ])).slice(0, 3)
                                                                        : [];
                                                                    return (
                                                                        <div key={key} className={`rounded-xl border px-2.5 py-2 space-y-2 transition-colors ${isUnset ? 'border-border/50 bg-card/70' : 'border-border bg-card'}`}>
                                                                            <div className="flex items-center justify-between gap-1.5">
                                                                                <div className="flex min-w-0 items-center gap-1.5">
                                                                                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
                                                                                    <span className="truncate text-xs font-bold text-foreground">{label}</span>
                                                                                </div>
                                                                                {autoValue && (isUnset || String(form[key]) !== String(autoValue)) && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => applyActivityScore(key, autoValue, qualifierKey)}
                                                                                        className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-black text-primary hover:bg-primary/20"
                                                                                    >
                                                                                        Use {autoValue}%
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                                <input
                                                                                    type="range"
                                                                                    min="0"
                                                                                    max="100"
                                                                                    value={isUnset ? '0' : String(val)}
                                                                                    aria-label={`${label} percentage slider`}
                                                                                    onChange={(e) => applyActivityScore(key, e.target.value, qualifierKey)}
                                                                                    className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-muted/50 outline-none touch-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-sm"
                                                                                    style={{
                                                                                        touchAction: 'none',
                                                                                        background: isUnset
                                                                                            ? 'rgba(148,163,184,0.25)'
                                                                                            : `linear-gradient(to right, ${color} ${val}%, rgba(148,163,184,0.25) ${val}%)`,
                                                                                    }}
                                                                                />
                                                                                <input
                                                                                    type="text"
                                                                                    inputMode="numeric"
                                                                                    enterKeyHint="next"
                                                                                    pattern="[0-9]*"
                                                                                    data-score-input="true"
                                                                                    aria-label={`${label} percentage`}
                                                                                    value={isUnset ? '' : String(form[key])}
                                                                                    placeholder="—%"
                                                                                    onWheel={(e) => e.currentTarget.blur()}
                                                                                    onFocus={(e) => e.currentTarget.select()}
                                                                                    onChange={(e) => {
                                                                                        const raw = e.target.value.replace(/[^0-9]/g, '');
                                                                                        applyActivityScore(key, raw === '' ? '' : String(Math.min(100, parseInt(raw, 10))), qualifierKey);
                                                                                    }}
                                                                                    className="h-9 w-12 shrink-0 rounded-lg border border-border bg-background text-center text-sm sm:text-xs font-black focus:border-primary focus:outline-none tabular-nums touch-manipulation"
                                                                                    style={{ color: isUnset ? 'inherit' : color }}
                                                                                />
                                                                                {!isUnset && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => applyActivityScore(key, '', undefined)}
                                                                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                                        aria-label={`Clear ${label}`}
                                                                                        title={`Clear ${label} (omit from card)`}
                                                                                    >
                                                                                        <XMarkIcon className="h-3.5 w-3.5" />
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                            {qualifierKey && (
                                                                                <div className="space-y-1.5 border-t border-border/50 pt-1.5">
                                                                                    <div className="flex items-center gap-1">
                                                                                        <input
                                                                                            list={`${qualifierKey}-merged-list`}
                                                                                            value={qVal}
                                                                                            aria-label={`${label} observation note`}
                                                                                            onChange={(e) => {
                                                                                                setForm((f) => ({ ...f, [qualifierKey]: e.target.value }));
                                                                                                setIsDirty(true);
                                                                                            }}
                                                                                            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-[11px] font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                                                                            placeholder={placeholder}
                                                                                        />
                                                                                        <datalist id={`${qualifierKey}-merged-list`}>
                                                                                            {(picks ?? []).map((p) => <option key={p} value={p} />)}
                                                                                        </datalist>
                                                                                    </div>
                                                                                    <div className="flex flex-wrap gap-1">
                                                                                        {chips.map((p) => (
                                                                                            <button
                                                                                                key={p}
                                                                                                type="button"
                                                                                                onClick={() => {
                                                                                                    setForm((f) => ({ ...f, [qualifierKey]: p }));
                                                                                                    setIsDirty(true);
                                                                                                }}
                                                                                                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-all ${qVal === p
                                                                                                    ? 'border-primary bg-primary/20 text-primary'
                                                                                                    : 'border-border bg-muted/30 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                                                                                    }`}
                                                                                            >
                                                                                                {p}
                                                                                            </button>
                                                                                        ))}
                                                                                    </div>
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    );
                                                })()}
                                            </fieldset>
                                        </div>
                                    )}
                                </EvidenceEditorPanel>
                            </div>

                            {/* Right column (5/12): Remarks & Proficiency */}
                            <div className="space-y-3 xl:col-span-5">
                                {/* Proficiency level quick-set */}
                                <Section title="Proficiency Level" priority="secondary" collapsible defaultOpen={false}>
                                    <div className="grid grid-cols-3 gap-2">
                                        {PROFICIENCY_OPTIONS.map(p => (
                                            <button
                                                key={p}
                                                type="button"
                                                onClick={() => setForm(f => ({ ...f, proficiency_level: p }))}
                                                className={`min-h-11 py-2.5 text-[10px] font-black uppercase tracking-wider transition-all border rounded-xl ${form.proficiency_level === p
                                                    ? p === 'advanced' ? 'bg-emerald-600 border-emerald-500 text-black'
                                                        : p === 'intermediate' ? 'bg-primary border-primary text-white'
                                                            : 'bg-slate-600 border-slate-500 text-white'
                                                    : 'bg-card border-border text-muted-foreground hover:bg-muted'
                                                    }`}
                                            >
                                                {p === 'beginner' ? 'Beginner' : p === 'intermediate' ? 'Mid-level' : 'Advanced'}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="text-[10px] text-muted-foreground mt-1">Overall {overallScore}% — suggest: <span className="text-primary font-bold">{overallScore >= 80 ? 'Advanced' : overallScore >= 50 ? 'Intermediate' : 'Beginner'}</span></p>
                                </Section>

                                {/* Evaluation — Smart Side-by-Side Strengths & Growth Studio */}
                                <NarrativeEditorPanel title="Comments & Remarks">
                                    <div className="space-y-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider border ${form.key_strengths.trim() && form.areas_for_growth.trim()
                                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                                    }`}>
                                                    {form.key_strengths.trim() && form.areas_for_growth.trim() ? '✓ Both Ready' : 'Tap a chip or Auto-Draft'}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    disabled={filledScoresCount === 0}
                                                    onClick={() => {
                                                        const recordedLabels = reportScoreAuthority === 'host_school'
                                                            ? effectiveActiveHostPapers
                                                                .filter((k) => studentStats.hostPapers[k] != null)
                                                                .map((k) => hostPaperLabel(k))
                                                            : derivedStandardResult.activeComponents.map((k) =>
                                                                k === 'theory' ? 'Term Examination'
                                                                    : k === 'assessment' ? 'Continuous Assessment (Tests)'
                                                                        : k === 'practical' ? 'Hands-On Practical & Projects'
                                                                            : k === 'classwork' ? 'In-Class Exercises'
                                                                                : k === 'assignments' ? 'Homework & Assignments'
                                                                                    : 'Class Attendance',
                                                            );
                                                        const synced = buildSmartStudentRemarks({
                                                            studentName: form.student_name,
                                                            courseName: sessionConfig.course_name,
                                                            currentModule: form.student_current_module || sessionConfig.current_module,
                                                            nextModule: form.student_next_module || sessionConfig.next_module,
                                                            overallScore,
                                                            recordedLabels,
                                                        });
                                                        setForm((f) => ({
                                                            ...f,
                                                            key_strengths: synced.keyStrengths,
                                                            areas_for_growth: synced.areasForGrowth,
                                                            proficiency_level: overallScore >= 80 ? 'advanced' : overallScore >= 50 ? 'intermediate' : 'beginner',
                                                            participation_grade: overallScore >= 85 ? 'Active Learner' : overallScore >= 70 ? 'Improving Steadily' : overallScore >= 50 ? 'Needs Encouragement' : 'Needs Support',
                                                            projects_grade: overallScore >= 85 ? 'Strong Deliverables' : overallScore >= 70 ? 'Projects Complete' : overallScore >= 50 ? 'Partially Submitted' : 'Needs Improvement',
                                                            homework_grade: overallScore >= 85 ? 'Always Submitted' : overallScore >= 70 ? 'Above Average' : overallScore >= 50 ? 'Partially Complete' : 'Needs Catch-up',
                                                        }));
                                                        setIsDirty(true);
                                                        setSuccessMsg(`Remarks & badges synced to ${overallScore}% (${waecCode})!`);
                                                    }}
                                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-600/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-black text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-45"
                                                >
                                                    ↻ Sync Words to {overallScore}% ({waecCode})
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={generatingAll || !!generating}
                                                    onClick={() => void handleGenerateAll()}
                                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50"
                                                >
                                                    {generatingAll ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <SparklesIcon className="h-3.5 w-3.5" />}
                                                    {generatingAll ? 'Drafting both…' : 'Auto-Draft Both'}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Live Performance Judgment & Remarks Readiness Strip (theme-aware light & dark) */}
                                        {(() => {
                                            const strengthsOk = form.key_strengths.trim().length > 0;
                                            const growthOk = form.areas_for_growth.trim().length > 0;
                                            const judgment = overallScore >= 75
                                                ? { tone: 'border-emerald-600/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200', label: 'Distinction / Strong Mastery' }
                                                : overallScore >= 60
                                                    ? { tone: 'border-sky-600/35 bg-sky-500/10 text-sky-900 dark:text-sky-200', label: 'Good / Above Average' }
                                                    : overallScore >= 50
                                                        ? { tone: 'border-amber-600/35 bg-amber-500/10 text-amber-900 dark:text-amber-200', label: 'Credit / Steady Progress' }
                                                        : { tone: 'border-rose-600/35 bg-rose-500/10 text-rose-900 dark:text-rose-200', label: 'Needs Targeted Support' };
                                            return (
                                                <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${judgment.tone}`}>
                                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                        <span className="rounded-md bg-card px-2 py-0.5 font-black text-foreground border border-border tabular-nums">
                                                            {overallScore}% · {waecCode}
                                                        </span>
                                                        <span className="font-black">{judgment.label}</span>
                                                    </div>
                                                    <span className="text-[11px] font-black shrink-0">
                                                        {strengthsOk && growthOk
                                                            ? '✓ Both remarks ready'
                                                            : !strengthsOk && !growthOk
                                                                ? 'Tap Auto-Draft Both or pick chips below'
                                                                : !strengthsOk
                                                                    ? 'Missing: Key Strengths'
                                                                    : 'Missing: Areas for Growth'}
                                                    </span>
                                                </div>
                                            );
                                        })()}

                                        <div className="grid grid-cols-1 gap-3.5">
                                            {(['key_strengths', 'areas_for_growth'] as const).map(field => {
                                                const isStrength = field === 'key_strengths';
                                                const val = String((form as any)[field] || '');
                                                const hasText = val.trim().length > 0;
                                                const quickChips = isStrength
                                                    ? [
                                                        { label: 'Strong logic', text: 'Shows strong logical thinking and grasps new coding concepts quickly.' },
                                                        { label: 'Great practicals', text: 'Builds clean, working practical projects with impressive attention to detail.' },
                                                        { label: 'Active in class', text: 'Participates enthusiastically in class discussions and helps peers stay on track.' },
                                                        { label: 'Consistent effort', text: 'Demonstrates steady focus, neat work habits, and reliable effort every week.' },
                                                    ]
                                                    : [
                                                        { label: 'More practice', text: 'Consistent home practice on core exercises will boost speed and confidence.' },
                                                        { label: 'Careful debugging', text: 'Taking extra time to review and test code step-by-step will reduce avoidable errors.' },
                                                        { label: 'Exam readiness', text: 'Practising timed theory and practical questions will strengthen exam performance.' },
                                                        { label: 'Timely tasks', text: 'Submitting class tasks and revision work on schedule will unlock even higher marks.' },
                                                    ];

                                                const warehouseInput = {
                                                    studentName: form.student_name,
                                                    gender: form.gender,
                                                    topic: sessionConfig.current_module || sessionConfig.course_name,
                                                    courseName: sessionConfig.course_name,
                                                    overallScore,
                                                    theoryScore: parseScoreForDisplay(form.theory_score),
                                                    practicalScore: parseScoreForDisplay(form.practical_score),
                                                    classworkScore: parseScoreForDisplay(form.classwork_score),
                                                    attendanceScore: parseScoreForDisplay(form.attendance_score),
                                                    participationScore: parseScoreForDisplay(form.participation_score),
                                                    assessmentScore: parseScoreForDisplay(form.assessment_score),
                                                    qualifiers: {
                                                        classwork: form.participation_grade,
                                                        projects: form.projects_grade,
                                                        homework: form.homework_grade,
                                                    },
                                                    recommendations: growthRecommendations.slice(0, 2).map(r => r.text),
                                                };
                                                const suggestions = isStrength
                                                    ? getStrengthBankSuggestions(warehouseInput)
                                                    : getGrowthBankSuggestions(warehouseInput);
                                                const flavorBadges = isStrength
                                                    ? ['Technical', 'Practical', 'Diligence', 'Summary']
                                                    : ['Mastery', 'Practice', 'Confidence', 'Action'];

                                                const applyComment = (rawText: string) => {
                                                    setForm(f => ({
                                                        ...f,
                                                        [field]: isStrength
                                                            ? compactStrengthText(limitStudentNameMentions(rawText, f.student_name))
                                                            : compactGrowthText(limitStudentNameMentions(rawText, f.student_name)),
                                                    }));
                                                    setIsDirty(true);
                                                };

                                                return (
                                                    <div
                                                        key={field}
                                                        className={`rounded-2xl border border-l-4 p-3.5 sm:p-4 space-y-2.5 bg-card shadow-xs transition-colors ${isStrength
                                                            ? 'border-border border-l-emerald-600 dark:border-emerald-500/30 dark:border-l-emerald-500'
                                                            : 'border-border border-l-amber-600 dark:border-amber-500/30 dark:border-l-amber-500'
                                                            }`}
                                                    >
                                                        {/* Card Header with clear Ready / Required status */}
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div className="flex items-center gap-2 min-w-0">
                                                                <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-black ${isStrength
                                                                    ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300'
                                                                    : 'bg-amber-600/15 text-amber-900 dark:text-amber-300'
                                                                    }`}>
                                                                    {isStrength ? '★' : '↗'}
                                                                </span>
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                                                                            {isStrength ? 'Key Strengths' : 'Areas for Growth'}
                                                                        </label>
                                                                        <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider ${hasText
                                                                            ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300'
                                                                            : 'bg-amber-600/15 text-amber-900 dark:text-amber-300'
                                                                            }`}>
                                                                            {hasText ? '✓ Ready' : 'Required'}
                                                                        </span>
                                                                    </div>
                                                                    <span className="text-[11px] font-medium text-muted-foreground">
                                                                        {isStrength ? 'What the learner did well this term' : 'Clear next step for stronger mastery'}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                {hasText && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => { setForm(f => ({ ...f, [field]: '' })); setIsDirty(true); }}
                                                                        title="Clear text"
                                                                        className="min-h-8 rounded-lg border border-border bg-background px-2.5 py-1 text-[10px] font-bold text-foreground/80 hover:bg-muted hover:text-foreground"
                                                                    >
                                                                        Clear
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleAIGenerate(field)}
                                                                    disabled={!!generating}
                                                                    className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors disabled:opacity-50 touch-manipulation ${isStrength
                                                                        ? 'border-emerald-600/40 bg-emerald-600/12 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-600/20'
                                                                        : 'border-amber-600/40 bg-amber-600/12 text-amber-950 dark:text-amber-200 hover:bg-amber-600/20'
                                                                        }`}
                                                                >
                                                                    {generating === field
                                                                        ? <ArrowPathIcon className="w-3 h-3 animate-spin" />
                                                                        : <SparklesIcon className="w-3 h-3" />}
                                                                    {generating === field ? 'Drafting…' : 'AI Draft'}
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {/* 1-Tap Trait Chips — crisp light & dark contrast */}
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {quickChips.map((chip) => (
                                                                <button
                                                                    key={chip.label}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const combined = val.trim()
                                                                            ? `${val.trim().replace(/[.!?]+$/, '')}. ${chip.text}`
                                                                            : chip.text;
                                                                        applyComment(combined);
                                                                    }}
                                                                    className={`min-h-8 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors touch-manipulation ${isStrength
                                                                        ? 'border-emerald-600/35 bg-emerald-500/[0.07] text-emerald-900 dark:text-emerald-200 hover:bg-emerald-500/15'
                                                                        : 'border-amber-600/35 bg-amber-500/[0.07] text-amber-950 dark:text-amber-200 hover:bg-amber-500/15'
                                                                        }`}
                                                                >
                                                                    + {chip.label}
                                                                </button>
                                                            ))}
                                                        </div>

                                                        {/* Main Textarea — high-contrast text & clear focus ring */}
                                                        <textarea
                                                            rows={3}
                                                            value={val}
                                                            maxLength={REPORT_COMMENT_LIMIT}
                                                            onChange={e => { setForm(f => ({ ...f, [field]: e.target.value })); setIsDirty(true); }}
                                                            onBlur={e => applyComment(e.target.value)}
                                                            placeholder={isStrength ? 'Tap a chip above, pick a smart suggestion below, or type…' : 'Tap a focus chip above, pick a suggestion below, or type…'}
                                                            className={`${INPUT} min-h-[92px] resize-y text-sm font-medium leading-relaxed bg-background text-foreground placeholder:text-muted-foreground/80 focus:ring-2 ${isStrength ? 'focus:border-emerald-600 focus:ring-emerald-500/20' : 'focus:border-amber-600 focus:ring-amber-500/20'}`}
                                                        />

                                                        {/* Score-Aware Smart Suggestions + Character Counter */}
                                                        <div className="flex items-start justify-between gap-2">
                                                            {suggestions && suggestions.length > 0 ? (
                                                                <details open={!hasText} className="group flex-1 min-w-0">
                                                                    <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[10.5px] font-black uppercase tracking-wider text-primary hover:underline">
                                                                        <SparklesIcon className="h-3.5 w-3.5" /> Smart suggestions ({suggestions.length}) ▾
                                                                    </summary>
                                                                    <div className="mt-2 grid gap-1.5">
                                                                        {suggestions.slice(0, 2).map((suggestionText, sIdx) => (
                                                                            <button
                                                                                key={sIdx}
                                                                                type="button"
                                                                                onClick={() => applyComment(suggestionText)}
                                                                                className="text-left text-xs font-medium p-2.5 rounded-xl border border-border bg-background hover:bg-primary/5 hover:border-primary/50 text-foreground transition-colors leading-relaxed touch-manipulation"
                                                                            >
                                                                                <span className={`inline-block text-[9.5px] font-black px-1.5 py-0.5 rounded mr-1.5 uppercase tracking-wider border ${isStrength
                                                                                    ? 'bg-emerald-600/15 text-emerald-900 dark:text-emerald-200 border-emerald-600/30'
                                                                                    : 'bg-amber-600/15 text-amber-950 dark:text-amber-200 border-amber-600/30'
                                                                                    }`}>
                                                                                    {flavorBadges[sIdx] || 'Option'}
                                                                                </span>
                                                                                {suggestionText}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                </details>
                                                            ) : <span />}
                                                            <span className={`shrink-0 text-[10.5px] font-bold tabular-nums ${val.length >= REPORT_COMMENT_LIMIT - 20 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'
                                                                }`}>
                                                                {val.length}/{REPORT_COMMENT_LIMIT}
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </NarrativeEditorPanel>
                            </div>

                        </div>

                        {/* ── Inline Live Preview ── */}
                        <div className="bg-card border border-border rounded-xl overflow-hidden">
                            <button
                                type="button"
                                onClick={() => {
                                    const next = !livePreviewOpen;
                                    setLivePreviewOpen(next);
                                    if (next) setHasPreviewedCurrentReport(true);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors"
                            >
                                <EyeIcon className="w-4 h-4 text-primary flex-shrink-0" />
                                <div className="flex-1 text-left">
                                    <p className="text-xs font-black text-primary uppercase tracking-widest">Live Preview</p>
                                </div>
                                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg ${livePreviewOpen ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-primary/20 text-primary'
                                    }`}>
                                    {livePreviewOpen ? '✓ Live' : 'Show'}
                                </span>
                                {livePreviewOpen
                                    ? <ChevronUpIcon className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                                    : <ChevronDownIcon className="w-4 h-4 text-muted-foreground flex-shrink-0" />}
                            </button>

                            {livePreviewOpen && (
                                <div className="border-t border-border">
                                    {/* Style + template selector */}
                                    <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-muted/20 border-b border-border">
                                        <div className="flex bg-muted/30 border border-border p-0.5 rounded-lg">
                                            {(['standard', 'modern', 'printable'] as const).map(s => (
                                                <button key={s} type="button" onClick={() => setReportStyle(s)}
                                                    className={`px-3 py-1 text-[10px] font-black uppercase transition-all rounded-md ${reportStyle === s ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                                                    {s}
                                                </button>
                                            ))}
                                        </div>
                                        {reportStyle === 'modern' && (
                                            <div className="flex gap-1">
                                                {[
                                                    { id: 'industrial', label: 'Ind' },
                                                    { id: 'executive', label: 'Exec' },
                                                    { id: 'futuristic', label: 'Fut' },
                                                ].map(t => (
                                                    <button key={t.id} type="button"
                                                        onClick={() => setModernTemplateId(t.id as any)}
                                                        className={`px-2 py-1 text-[10px] font-black uppercase rounded-md border transition-all ${modernTemplateId === t.id
                                                            ? 'bg-primary border-primary text-white'
                                                            : 'bg-card border-border text-muted-foreground hover:text-foreground'
                                                            }`}>
                                                        {t.label}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        <div className="ml-auto flex items-center gap-1.5">
                                            <button type="button"
                                                disabled={isGeneratingPdf}
                                                onClick={() => void downloadPDF()}
                                                className="flex items-center gap-1 px-2.5 py-1 bg-card border border-border hover:bg-muted text-foreground text-[10px] font-bold rounded-lg transition-colors disabled:opacity-50">
                                                <ArrowDownTrayIcon className="w-3 h-3" /> {isGeneratingPdf ? 'PDF…' : 'PDF'}
                                            </button>
                                            <button type="button"
                                                onClick={() => pdfRef.current && printElement(pdfRef.current)}
                                                className="flex items-center gap-1 px-2 py-1 bg-card border border-border hover:bg-muted text-muted-foreground text-[10px] font-bold rounded-lg transition-colors">
                                                <PrinterIcon className="w-3 h-3" /> Print
                                            </button>
                                            <button type="button"
                                                onClick={() => { setHasPreviewedCurrentReport(true); setShowPreview(true); }}
                                                className="flex items-center gap-1 px-2 py-1 bg-primary/20 border border-primary/30 hover:bg-primary/30 text-primary text-[10px] font-bold rounded-lg transition-colors">
                                                <SparklesIcon className="w-3 h-3" /> Full Screen
                                            </button>
                                        </div>
                                    </div>

                                    {/* Scaled live report card */}
                                    <div ref={livePreviewRef} className="p-3 sm:p-4 bg-black/20">
                                        <ScaledReportCard report={deferredPreviewData} responsive>
                                            {reportStyle === 'modern' ? (
                                                <ModernReportCard report={deferredPreviewData} orgSettings={branding as any} />
                                            ) : reportStyle === 'printable' ? (
                                                <PrintableReport report={deferredPreviewData} orgSettings={branding as any} />
                                            ) : (
                                                <ReportCard report={deferredPreviewData} orgSettings={branding as any} />
                                            )}
                                        </ScaledReportCard>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Sticky roster strip — search + publish live here (above mobile app nav) */}
                        <PublishControls>
                            {(success || error) && (
                                <div className={`flex items-center gap-1.5 border-b px-2.5 py-1 text-[11px] font-bold ${success
                                    ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                    : 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-400'
                                    }`}>
                                    {success
                                        ? <CheckIcon className="h-3 w-3 flex-shrink-0" />
                                        : <ExclamationTriangleIcon className="h-3 w-3 flex-shrink-0" />
                                    }
                                    <span className="min-w-0 truncate">{success || error}</span>
                                </div>
                            )}
                            {(() => {
                                const navList = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
                                const qEdit = editSearch.trim().toLowerCase();
                                const inClassIds = new Set(navList.map((s: any) => s.id));
                                const classMatches = qEdit.length >= 1
                                    ? navList.filter((s: any) =>
                                        s.full_name?.toLowerCase().includes(qEdit)
                                        || s.email?.toLowerCase().includes(qEdit)
                                        || String(s.grade_level || s.grade || '').toLowerCase().includes(qEdit))
                                    : [];
                                const crossClassMatches = qEdit.length >= 2 && classMatches.length < 10
                                    ? students
                                        .filter((s: any) =>
                                            !inClassIds.has(s.id) &&
                                            (s.full_name?.toLowerCase().includes(qEdit)
                                                || s.email?.toLowerCase().includes(qEdit)
                                                || String(s.section_class || '').toLowerCase().includes(qEdit)
                                                || String(s.grade_level || s.grade || '').toLowerCase().includes(qEdit)))
                                        .slice(0, 10 - classMatches.length)
                                    : [];
                                const editMatches = [...classMatches, ...crossClassMatches];
                                const selectedGrade = String(
                                    (selectedStudent as any)?.grade_level || (selectedStudent as any)?.grade || '',
                                ).trim();
                                return (
                                    <div className="mx-auto flex max-w-7xl items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[48px]" aria-label="Student navigation">
                                        <button
                                            type="button"
                                            disabled={saving || publishing}
                                            onClick={() => void returnToRoster()}
                                            aria-label={fromPrepare ? 'Save draft and return to Auto-fill' : fromResults ? 'Save draft and return to Results' : 'Save draft and return to Roster'}
                                            className="flex h-9 w-9 sm:w-auto flex-shrink-0 items-center justify-center sm:gap-1.5 rounded-xl border border-border bg-card sm:px-3 text-xs font-bold text-foreground hover:bg-muted active:bg-muted/80 transition-colors disabled:opacity-50 shadow-sm touch-manipulation"
                                            title={fromPrepare ? 'Save draft and return to Auto-fill' : fromResults ? 'Save draft and return to Results' : 'Save draft and return to student list'}
                                        >
                                            <ArrowLeftIcon className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-primary" />
                                            <span className="hidden sm:inline">
                                                {fromPrepare ? 'Auto-fill' : fromResults ? 'Results' : 'Roster'}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            disabled={currentStudentIdx <= 0 || saving || publishing}
                                            aria-label="Previous student"
                                            onClick={async () => {
                                                if (saving || publishing || currentStudentIdx <= 0) return;
                                                if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                                                await selectStudent(navList[currentStudentIdx - 1] as PortalUser, currentStudentIdx - 1);
                                                if (typeof window !== 'undefined') { window.scrollTo({ top: 0, behavior: 'smooth' }); }
                                                setEditSearch('');
                                            }}
                                            className="flex h-9 w-8 sm:w-9 flex-shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground active:bg-muted transition-colors disabled:opacity-25 touch-manipulation"
                                            title="Previous student"
                                        >
                                            <ChevronRightIcon className="h-3.5 w-3.5 rotate-180" />
                                        </button>

                                        <div className="relative min-w-0 flex-1">
                                            <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                            <input
                                                type="search"
                                                aria-label="Search or jump to student"
                                                placeholder={
                                                    selectedStudent?.full_name
                                                        ? `${selectedStudent.full_name}${selectedGrade ? ` · ${selectedGrade}` : ''}`
                                                        : form.student_name
                                                            ? `${form.student_name}${profileGrade ? ` · ${profileGrade}` : ''}`
                                                            : 'Search name or grade…'
                                                }
                                                value={editSearch}
                                                disabled={saving || publishing}
                                                onChange={(e) => setEditSearch(e.target.value)}
                                                className="h-9 w-full rounded-xl border border-border bg-background py-0 pl-8 pr-12 text-xs font-bold text-foreground placeholder:font-bold placeholder:text-foreground/85 disabled:opacity-50 touch-manipulation"
                                            />
                                            <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 tabular-nums text-[10px] font-black text-muted-foreground">
                                                {selectedStudent && reportedIds.has(selectedStudent.id) ? (
                                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Published" aria-label="Published" />
                                                ) : selectedStudent && draftedIds.has(selectedStudent.id) ? (
                                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Draft" aria-label="Draft" />
                                                ) : null}
                                                {currentStudentIdx + 1}/{navList.length}
                                            </span>
                                            {editMatches.length > 0 && (
                                                <div className="absolute bottom-full left-0 right-0 z-50 mb-1 min-w-[260px] max-h-60 overflow-y-auto rounded-xl border border-border bg-card shadow-2xl">
                                                    {editMatches.map((ms: any) => {
                                                        const published = reportedIds.has(ms.id);
                                                        const draft = !published && draftedIds.has(ms.id);
                                                        const isInActiveClass = inClassIds.has(ms.id);
                                                        return (
                                                            <button
                                                                key={ms.id}
                                                                type="button"
                                                                onClick={async () => {
                                                                    if (saving || publishing) return;
                                                                    if (isInActiveClass) {
                                                                        const realIdx = navList.findIndex((x: any) => x.id === ms.id);
                                                                        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                                                                        await selectStudent(ms as PortalUser, realIdx >= 0 ? realIdx : 0);
                                                                        setEditSearch('');
                                                                    } else {
                                                                        await openStudentDirectly(ms as PortalUser);
                                                                    }
                                                                }}
                                                                className="flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-xs last:border-0 hover:bg-muted active:bg-muted/80 touch-manipulation min-h-[42px]"
                                                            >
                                                                <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary/20 text-[10px] font-black text-primary">
                                                                    {ms.full_name?.[0] ?? '?'}
                                                                </span>
                                                                <span className="min-w-0 flex-1">
                                                                    <span className="block truncate font-bold text-foreground">{ms.full_name}</span>
                                                                    <span className="block truncate text-[10px] font-semibold text-muted-foreground">
                                                                        {[ms.grade_level || ms.grade || 'Grade not assigned', !isInActiveClass ? ms.section_class || ms.school_name : null].filter(Boolean).join(' · ')}
                                                                    </span>
                                                                </span>
                                                                {!isInActiveClass ? (
                                                                    <span className="flex-shrink-0 text-[9px] font-black uppercase tracking-wide text-primary">Jump</span>
                                                                ) : published ? (
                                                                    <span className="flex-shrink-0 text-[9px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Pub</span>
                                                                ) : draft ? (
                                                                    <span className="flex-shrink-0 text-[9px] font-black uppercase tracking-wide text-amber-800 dark:text-amber-400">Draft</span>
                                                                ) : (
                                                                    <span className="flex-shrink-0 text-[9px] font-black uppercase tracking-wide text-muted-foreground">New</span>
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>

                                        <button
                                            type="button"
                                            aria-label="Publish report and move to next student"
                                            onClick={() => {
                                                if (!canPublishReport) {
                                                    const msg = reportIsPublished
                                                        ? 'Already published. Open Publish & Share to view, share, or unpublish it.'
                                                        : publishQualityIssues[0] || 'Finish required items to publish';
                                                    setError(msg);
                                                    toast.error(msg);
                                                    return;
                                                }
                                                void saveAndNext(true);
                                            }}
                                            disabled={saving || publishing || reportIsPublished}
                                            title={reportIsPublished ? 'Already published — manage it in Publish & Share' : !canPublishReport ? (publishQualityIssues[0] || 'Finish required items to publish') : 'Publish and move to next'}
                                            className={`inline-flex h-9 w-9 sm:w-auto sm:min-h-[40px] flex-shrink-0 items-center justify-center sm:gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 sm:px-3 text-xs font-black text-white disabled:opacity-50 touch-manipulation transition-colors shadow-sm ${!canPublishReport ? 'opacity-60' : ''}`}
                                        >
                                            {publishing ? <ArrowPathIcon className="h-4 w-4 sm:h-3.5 sm:w-3.5 animate-spin" /> : <RocketLaunchIcon className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
                                            <span className="hidden sm:inline">{publishing ? 'Publishing…' : 'Publish'}</span>
                                        </button>

                                        <button
                                            type="button"
                                            aria-label={currentStudentIdx < navList.length - 1 ? 'Save draft and open next student' : 'Finish class'}
                                            disabled={saving || publishing}
                                            onClick={async () => {
                                                if (currentStudentIdx < navList.length - 1) {
                                                    await saveAndNext(false);
                                                    setEditSearch('');
                                                    return;
                                                }
                                                if (isDirty) {
                                                    const saved = await handleSave(false);
                                                    if (!saved) return;
                                                }
                                                prepareNextClass();
                                                setEditSearch('');
                                            }}
                                            title={currentStudentIdx < navList.length - 1 ? 'Save draft and open next student' : 'Finish class and pick another'}
                                            className="inline-flex h-9 sm:min-h-[40px] flex-shrink-0 items-center gap-1 rounded-xl bg-primary hover:bg-primary/90 px-2.5 sm:px-3.5 text-xs font-black text-primary-foreground disabled:opacity-50 touch-manipulation transition-colors shadow-sm"
                                        >
                                            <span className="sm:hidden">
                                                {currentStudentIdx < navList.length - 1 ? 'Next' : 'Done'}
                                            </span>
                                            <span className="hidden sm:inline">
                                                {currentStudentIdx < navList.length - 1 ? 'Save & Next' : 'Done'}
                                            </span>
                                            {currentStudentIdx < navList.length - 1
                                                ? <ChevronRightIcon className="h-3.5 w-3.5" />
                                                : <CheckCircleIcon className="h-3.5 w-3.5" />}
                                        </button>
                                    </div>
                                );
                            })()}
                        </PublishControls>
                    </div>
                )
                }
            </div >

            {/* ── Branding Settings Modal ── */}
            {
                showSettings && (
                    <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm">
                        <div role="dialog" aria-modal="true" className="bg-background border border-border rounded-t-[32px] sm:rounded-[32px] w-full sm:max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] pb-[env(safe-area-inset-bottom)]">
                            <div className="px-6 py-5 border-b border-border flex items-center justify-between bg-muted/20">
                                <div>
                                    <h3 className="text-xl font-extrabold text-foreground">Branding Settings</h3>
                                    <p className="text-muted-foreground text-xs mt-0.5">Configure report header & organization details</p>
                                </div>
                                <button onClick={() => setShowSettings(false)} className="p-2 hover:bg-muted rounded-xl transition-colors">
                                    <XMarkIcon className="w-5 h-5 text-muted-foreground" />
                                </button>
                            </div>

                            <div className="p-6 overflow-y-auto space-y-5">
                                <div className="flex items-center gap-4 p-5 bg-card shadow-sm border border-border rounded-xl">
                                    <div className="relative group">
                                        <div className="w-20 h-20 rounded-xl bg-card shadow-sm border-2 border-dashed border-border flex items-center justify-center overflow-hidden">
                                            {branding.logo_url ? (
                                                <img src={branding.logo_url} className="w-full h-full object-contain p-2" alt="Logo" />
                                            ) : (
                                                <PhotoIcon className="w-8 h-8 text-muted-foreground" />
                                            )}
                                            {uploading && (
                                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                                    <ArrowPathIcon className="w-6 h-6 animate-spin text-foreground" />
                                                </div>
                                            )}
                                        </div>
                                        <label className="absolute -bottom-2 -right-2 bg-primary hover:bg-primary p-2 rounded-xl border border-border cursor-pointer transition-colors shadow-lg">
                                            <ArrowUpTrayIcon className="w-4 h-4 text-foreground" />
                                            <input type="file" className="hidden" accept="image/*" onChange={async (e) => {
                                                const file = e.target.files?.[0];
                                                if (!file) return;
                                                setUploading(true);
                                                try {
                                                    const formData = new FormData();
                                                    formData.append('file', file);
                                                    formData.append('folder', 'branding');
                                                    formData.append('studentName', branding.org_name || 'org_logo');

                                                    const res = await fetch('/api/upload/report-photo', {
                                                        method: 'POST',
                                                        body: formData
                                                    });

                                                    if (!res.ok) {
                                                        const errJson = await res.json();
                                                        throw new Error(errJson.error || 'Upload failed');
                                                    }

                                                    const json = await res.json();
                                                    setBranding(b => ({ ...b, logo_url: json.url }));
                                                } catch (err: any) {
                                                    setError(err.message);
                                                } finally {
                                                    setUploading(false);
                                                }
                                            }} />
                                        </label>
                                    </div>
                                    <div className="flex-1 space-y-1">
                                        <h4 className="text-sm font-bold text-foreground">Organization Logo</h4>
                                        <p className="text-xs text-muted-foreground">PNG with transparent background works best.</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <Field label="Organization Name">
                                        <input value={branding.org_name} onChange={e => setBranding(b => ({ ...b, org_name: e.target.value }))}
                                            className={INPUT} placeholder="e.g. Rillcod Technologies" />
                                    </Field>
                                    <Field label="Tagline / Motto">
                                        <input value={branding.org_tagline} onChange={e => setBranding(b => ({ ...b, org_tagline: e.target.value }))}
                                            className={INPUT} placeholder="e.g. Learning Reimagined" />
                                    </Field>
                                    <Field label="Business Email">
                                        <input value={branding.org_email} onChange={e => setBranding(b => ({ ...b, org_email: e.target.value }))}
                                            className={INPUT} placeholder="contact@rillcod.com" />
                                    </Field>
                                    <Field label="Business Phone">
                                        <input value={branding.org_phone} onChange={e => setBranding(b => ({ ...b, org_phone: e.target.value }))}
                                            className={INPUT} placeholder="+234..." />
                                    </Field>
                                    <Field label="Website URL">
                                        <input value={branding.org_website} onChange={e => setBranding(b => ({ ...b, org_website: e.target.value }))}
                                            className={INPUT} placeholder="www.rillcod.com" />
                                    </Field>
                                    <Field label="Full Address">
                                        <input value={branding.org_address} onChange={e => setBranding(b => ({ ...b, org_address: e.target.value }))}
                                            className={INPUT} placeholder="26 Ogiesoba Avenue..." />
                                    </Field>
                                </div>
                            </div>

                            <div className="p-6 bg-muted/20 border-t border-border flex justify-end gap-3">
                                <button onClick={() => setShowSettings(false)}
                                    className="px-5 py-2.5 text-sm font-bold text-muted-foreground hover:text-foreground transition-colors">
                                    Cancel
                                </button>
                                <button onClick={async () => {
                                    setSaving(true);
                                    try {
                                        const res = await fetch('/api/report-settings', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify(branding),
                                        });
                                        if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to save'); }
                                        setSuccessMsg('Branding settings saved!');
                                        setShowSettings(false);
                                    } catch (err: any) {
                                        setError(err.message);
                                    } finally {
                                        setSaving(false);
                                    }
                                }} className="flex items-center gap-2 px-6 py-2.5 bg-primary hover:bg-primary text-white text-sm font-bold rounded-xl transition-all shadow-lg shadow-primary/40">
                                    <CheckIcon className="w-4 h-4" /> Save Branding
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* ── Live Preview Modal ── */}
            {showPreview && (
                <>
                    <div id="builder-preview-root" className="fixed inset-0 z-[10050] flex flex-col bg-background" style={{ paddingTop: 'max(0px, env(safe-area-inset-top, 0px))' }}>
                        <div className="no-print flex flex-wrap items-center gap-2 px-3 sm:px-6 py-3 border-b border-border bg-card overflow-x-auto">
                            <button onClick={() => setShowPreview(false)} className="min-h-10 min-w-10 inline-flex items-center justify-center p-2 hover:bg-muted rounded-xl transition-colors flex-shrink-0" aria-label="Close preview">
                                <ArrowLeftIcon className="w-5 h-5 text-muted-foreground" />
                            </button>
                            <div className="min-w-0 mr-2">
                                <h3 className="text-foreground font-black text-sm truncate">{form.student_name}</h3>
                                <p className="text-[11px] text-muted-foreground uppercase tracking-[0.2em] font-bold hidden sm:block">Report Card Preview</p>
                            </div>
                            <div className="flex bg-muted/30 border border-border p-0.5 rounded-lg flex-shrink-0">
                                <button onClick={() => setReportStyle('standard')}
                                    className={`px-2 sm:px-4 py-1.5 text-[11px] font-black uppercase transition-all rounded-md ${reportStyle === 'standard' ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                                    Standard
                                </button>
                                <button onClick={() => setReportStyle('modern')}
                                    className={`px-2 sm:px-4 py-1.5 text-[11px] font-black uppercase transition-all rounded-md ${reportStyle === 'modern' ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                                    Modern
                                </button>
                                <button onClick={() => setReportStyle('printable')}
                                    className={`px-2 sm:px-4 py-1.5 text-[11px] font-black uppercase transition-all rounded-md ${reportStyle === 'printable' ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                                    Printable
                                </button>
                            </div>

                            {reportStyle === 'modern' && (
                                <div className="flex bg-muted/30 border border-border p-0.5 gap-1 flex-shrink-0">
                                    {[
                                        { id: 'industrial', name: 'Industrial', color: 'bg-slate-900', border: 'border-primary' },
                                        { id: 'executive', name: 'Executive', color: 'bg-[#FDFBF2]', border: 'border-slate-800' },
                                        { id: 'futuristic', name: 'Futuristic', color: 'bg-[#050510]', border: 'border-cyan-500' }
                                    ].map((t) => (
                                        <button
                                            key={t.id}
                                            onClick={() => setModernTemplateId(t.id as any)}
                                            className={cn(
                                                "group relative w-14 sm:w-20 h-8 sm:h-10 flex flex-col items-center justify-center transition-all overflow-hidden",
                                                modernTemplateId === t.id ? "ring-2 ring-primary ring-offset-1 ring-offset-card" : "opacity-40 hover:opacity-100"
                                            )}
                                        >
                                            <div className={cn("absolute inset-0", t.color)} />
                                            <div className={cn("absolute inset-1 border-[0.5px]", t.border, "opacity-40")} />
                                            <span className={cn(
                                                "relative z-10 text-[10px] font-black uppercase tracking-tighter",
                                                t.id === 'executive' ? "text-slate-800 dark:text-slate-200" : "text-white"
                                            )}>{t.name}</span>
                                            {modernTemplateId === t.id && (
                                                <div className="absolute top-0 right-0 bg-primary text-white p-0.5">
                                                    <CheckIcon className="w-2 h-2" />
                                                </div>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
                                <button
                                    onClick={() => pdfRef.current && printElement(pdfRef.current)}
                                    className="flex items-center gap-1.5 px-3 sm:px-5 py-2 bg-card border border-border hover:bg-muted text-foreground text-xs font-black rounded-xl transition-all"
                                >
                                    <PrinterIcon className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Print</span>
                                </button>
                                <button onClick={downloadPDF} disabled={isGeneratingPdf}
                                    className="flex items-center gap-1.5 px-3 sm:px-5 py-2 bg-primary hover:bg-primary text-white text-xs font-black rounded-xl shadow-lg shadow-primary/30 transition-all disabled:opacity-50">
                                    {isGeneratingPdf ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : <PrinterIcon className="w-3.5 h-3.5" />}
                                    <span>{isGeneratingPdf ? 'Processing...' : 'PDF'}</span>
                                </button>
                                {/* Share report card PDF via Web Share / WhatsApp */}
                                <button
                                    disabled={isSharingPdf || !form.student_name}
                                    onClick={async () => {
                                        if (!pdfRef.current) { setError('Open Live Preview first, then share.'); return; }
                                        setIsSharingPdf(true); setError('');
                                        try {
                                            const name = form.student_name.replace(/\s+/g, '_') || 'Student';
                                            const term = sessionConfig.report_term.replace(/\s+/g, '_') || 'Report';
                                            const result = await shareReportCard(
                                                pdfRef.current,
                                                `${name}_${term}.pdf`,
                                                `Progress report for ${form.student_name} — ${sessionConfig.report_term} — Rillcod Technologies`,
                                            );
                                            if (result === 'downloaded') {
                                                setError('Web Share not supported on this browser — PDF downloaded instead.');
                                            }
                                        } catch (err: unknown) {
                                            const msg = err instanceof Error ? err.message : '';
                                            if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('abort')) {
                                                setError('Could not share: ' + msg);
                                            }
                                        } finally { setIsSharingPdf(false); }
                                    }}
                                    className="flex items-center gap-1.5 px-3 sm:px-5 py-2 min-h-10 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black rounded-xl shadow-sm transition-all"
                                >
                                    {isSharingPdf
                                        ? <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                        : <WhatsAppIcon className="w-3.5 h-3.5" />}
                                    <span className="hidden sm:inline">{isSharingPdf ? 'Preparing…' : 'Share'}</span>
                                </button>
                            </div>
                        </div>
                        <div ref={previewContainerRef} className="flex-1 overflow-auto p-2 sm:p-6 bg-black/40">
                            {/* Outer wrapper sized to scaled A4 dimensions so scroll area is correct */}
                            <div style={{ width: Math.round(794 * previewScale), minHeight: Math.round(1122 * previewScale), margin: '0 auto' }}>
                                <div className="overflow-hidden bg-white shadow-2xl"
                                    style={{ width: '210mm', minHeight: '297mm', transform: `scale(${previewScale})`, transformOrigin: 'top left' }}>
                                    {reportStyle === 'modern' ? (
                                        <ModernReportCard report={deferredPreviewData} orgSettings={branding as any} />
                                    ) : reportStyle === 'printable' ? (
                                        <PrintableReport report={deferredPreviewData} orgSettings={branding as any} />
                                    ) : (
                                        <ReportCard report={deferredPreviewData} orgSettings={branding as any} />
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* ── Viewing Past Historical Report Modal ── */}
            {viewingHistoryReport && (
                <div className="fixed inset-0 z-[10050] flex flex-col bg-background" style={{ paddingTop: 'max(0px, env(safe-area-inset-top, 0px))' }}>
                    <div className="no-print flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border bg-card shadow-sm">
                        <div className="flex items-center gap-2 min-w-0">
                            <button
                                type="button"
                                onClick={() => setViewingHistoryReport(null)}
                                className="p-2 hover:bg-muted rounded-xl transition-colors flex-shrink-0"
                                title="Close past report view"
                            >
                                <ArrowLeftIcon className="w-5 h-5 text-muted-foreground" />
                            </button>
                            <div className="min-w-0">
                                <h3 className="text-foreground font-black text-sm truncate">
                                    Past Record: {viewingHistoryReport.student_name}
                                </h3>
                                <p className="text-[11px] text-muted-foreground font-bold uppercase tracking-wider">
                                    {viewingHistoryReport.report_term || 'Term'} · {viewingHistoryReport.report_period || 'Session'} · {viewingHistoryReport.course_name || viewingHistoryReport.section_class}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                            {(viewingHistoryReport.key_strengths || viewingHistoryReport.areas_for_growth) && viewingHistoryReport.id !== existingReport?.id && (
                                <button
                                    type="button"
                                    onClick={() => reusePastReportRemarks(viewingHistoryReport)}
                                    className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-10 sm:min-h-9 bg-primary text-white text-xs font-black rounded-xl shadow-md transition-colors"
                                >
                                    <DocumentDuplicateIcon className="w-3.5 h-3.5" />
                                    <span>Reuse Remarks <span className="hidden sm:inline">in Current Draft</span></span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setViewingHistoryReport(null)}
                                className="p-2 min-h-10 min-w-10 inline-flex items-center justify-center hover:bg-muted rounded-xl transition-colors text-muted-foreground hover:text-foreground"
                                title="Close"
                            >
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/20 flex justify-center">
                        <div className="w-full max-w-4xl">
                            <ScaledReportCard report={viewingHistoryReport as any} responsive>
                                {reportStyle === 'modern' ? (
                                    <ModernReportCard report={viewingHistoryReport as any} orgSettings={branding as any} />
                                ) : reportStyle === 'printable' ? (
                                    <PrintableReport report={viewingHistoryReport as any} orgSettings={branding as any} />
                                ) : (
                                    <ReportCard report={viewingHistoryReport as any} orgSettings={branding as any} />
                                )}
                            </ScaledReportCard>
                        </div>
                    </div>
                </div>
            )}

            {selectedStudent ? <div id="pdf-print-target" aria-hidden="true" style={{ position: 'fixed', left: -9999, top: 0, width: '210mm', pointerEvents: 'none', zIndex: -1 }}>
                <div ref={pdfRef} data-theme="light" style={{ background: '#ffffff', color: '#111827', colorScheme: 'light' }}>
                    {reportStyle === 'modern' ? (
                        <ModernReportCard report={previewData} orgSettings={branding as any} />
                    ) : reportStyle === 'printable' ? (
                        <PrintableReport report={previewData} orgSettings={branding as any} />
                    ) : (
                        <ReportCard report={previewData} orgSettings={branding as any} />
                    )}
                </div>
            </div> : null}

            <AutoFillEditConfirmDialog
                open={autoFillEditPromptOpen}
                studentName={form.student_name || selectedStudent?.full_name}
                onConfirm={confirmAutomaticScoreEdit}
                onCancel={cancelAutomaticScoreEdit}
            />

            <MoveReportTermModal
                open={showMoveTermModal && Boolean(existingReport?.id)}
                report={existingReport}
                studentName={form.student_name || selectedStudent?.full_name}
                onClose={() => setShowMoveTermModal(false)}
                onMoved={(moved) => {
                    setShowMoveTermModal(false);
                    setExistingReport((prev) =>
                        prev
                            ? ({
                                ...prev,
                                course_name: moved.course_name,
                                report_term: moved.report_term,
                                report_period: moved.report_period,
                                is_published: moved.is_published,
                                updated_at: moved.updated_at ?? prev.updated_at,
                            } as StudentReport)
                            : prev,
                    );
                    setStudentHistoryReports((prev) =>
                        prev.map((item) =>
                            item.id === moved.id
                                ? ({
                                    ...item,
                                    course_name: moved.course_name,
                                    report_term: moved.report_term,
                                    report_period: moved.report_period,
                                    is_published: moved.is_published,
                                    updated_at: moved.updated_at ?? item.updated_at,
                                } as StudentReport)
                                : item,
                        ),
                    );
                    if (moved.sessionChanged) {
                        setPeriodUnlocked(true);
                        setSessionConfig((prev) => ({
                            ...prev,
                            course_name: moved.course_name,
                            report_term: moved.report_term,
                            report_period: moved.report_period,
                            term_id: '',
                        }));
                        const params = new URLSearchParams(searchParams.toString());
                        params.set('report_term', moved.report_term);
                        params.set('report_period', moved.report_period);
                        params.set('report', moved.id);
                        router.replace(`/dashboard/reports/builder?${params.toString()}`, { scroll: false });
                        setSuccessMsg(`Moved report cleanly to ${moved.report_term} · ${moved.report_period}.`);
                    } else {
                        setSessionConfig((prev) => ({ ...prev, course_name: moved.course_name }));
                        setSuccessMsg(`Updated report course title to "${moved.course_name}".`);
                    }
                }}
            />
        </div >
    );
}
