// @refresh reset
'use client';

import { brandContact } from '@/config/brand';
import { useState, useEffect, useRef, useMemo, useCallback, Suspense, useDeferredValue, useSyncExternalStore } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { useStepBack } from '@/hooks/useStepBack';
import { createClient } from '@/lib/supabase/client';
import { Database } from '@/types/supabase';
import { ReportCardByFormat } from '@/components/reports/ReportCardByFormat';
import { ReportAppearanceControls } from '@/components/reports/ReportAppearanceControls';
import { useReportCardFormats } from '@/hooks/useReportCardFormats';
import { ReportSchoolPicker } from '@/components/reports/ReportSchoolPicker';
import { MoveReportTermModal } from '@/components/reports/MoveReportTermModal';
import { WhichTerm } from '@/components/reports/WhichTerm';
import { generateReportPDF, ScaledReportCard, shareReportCard, printElement } from '@/lib/pdf-utils';
import {
    coverageSessionOrFilter,
    isStaleAcademicSession,
    liveAcademicSession,
    ACADEMIC_TERM_OPTIONS,
    academicYearStart,
    isFutureAcademicSession,
    getCurrentTermLabel,
    getCurrentAcademicYear,
    recentSelectableSessions,
    sessionsEqual,
    termRank,
    whichTermAsk,
} from '@/lib/reports/academic-period';
import { fetchAcademicTerms } from '@/lib/reports/academic-terms';
import { getSessionBoundary, isStudentInCurrentSession } from '@/lib/academic/session-scope';
import { isTermlySchoolCalendar, canonicalizeEnrollmentType } from '@/lib/academic/enrollment-type';
import { reconcileCourseWithClassSection, resolveLinkedCourseForClass } from '@/lib/reports/class-course';
import {
    getModuleSuggestions,
    getMilestoneSuggestions,
    REPORT_COMMENT_LIMIT,
    REPORT_COMMENT_MAX,
    addCommentSentence,
    tidyTypedComment,
    callByFirstName,
    compactGrowthText,
    compactStrengthText,
    smartMilestonesForModule,
} from '@/lib/reports/builder-suggestions';
import { SINGLE_GRADES } from '@/lib/classes/naming';
import { ChevronDownIcon,
    ArrowLeftIcon, CheckIcon, ArrowPathIcon, ExclamationTriangleIcon,
    EyeIcon, XMarkIcon,
    ArrowUpTrayIcon, PhotoIcon, PrinterIcon,
    DocumentDuplicateIcon,
} from '@/lib/icons';
import { apiFetch } from '@/lib/api-fetch';

function WhatsAppIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
            <path d="M12 0C5.373 0 0 5.373 0 12c0 2.127.558 4.122 1.533 5.849L.057 23.852a.5.5 0 0 0 .611.611l6.003-1.476A11.952 11.952 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.89 0-3.663-.523-5.176-1.432l-.372-.22-3.849.946.964-3.849-.24-.381A9.953 9.953 0 0 1 2 12C2 6.478 6.478 2 12 2s10 4.478 10 10-4.478 10-10 10z" />
        </svg>
    );
}


import { getWAECGrade } from '@/lib/grading';
import { resolveEffectiveScoreWeights, type PublishedGradingScheme } from '@/lib/grading-scheme';
import { fetchJsonWithTimeout, withTimeout } from '@/lib/async-timeout';
import { requiredReportRead } from '@/lib/reports/required-report-read';
import { reportTopics, type TermScheme } from '@/lib/academic/term-scheme';
import { createShelf, gatherMarkedWork, pickTermReport, readLearnerReports, type WorkScope } from '@/lib/reports/marked-work';
import { SavedReportFinder } from '@/components/reports/SavedReportFinder';
import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { BOX, ClassBoard, ClassPicker, Field, Fold, LINK, MAIN, Notice, QUIET, SOFT, type LearnerRow } from '@/components/reports/builder/ResultScreens';
import { LearnerBar, SwipeArea, LearnerComments, LearnerMarks, LearnerTop, type CommentBox, type HabitRow, type PaperRow } from '@/components/reports/builder/LearnerScreen';
import { AutoFillEditConfirmDialog } from '@/components/reports/ResultStatusBadges';
import { resolveSmartWorkingSession, classSessionFromTerms, liveSessionLike } from '@/lib/reports/session-scope';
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
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { automaticResultHasNoEvidence, deriveProgressReportResult, isUnsetScore, parseOptionalScore, scoreFieldToFormValue } from '@/lib/reports/score';
import { scoreAuthorityFromStanding } from '@/lib/reports/complement';
import { applyHostAssessmentToReportScores, hostAssessmentMetricFields } from '@/lib/academic/taught-assessment';
import { ALL_HOST_ASSESSMENT_KINDS, emptyHostPaperExamIds, emptyHostPaperMarks, formatHostMark, formatHostTotalWithPercent, HOST_PAPER_SCALE_PRESETS, hostPaperLabel, hostPapersComplete, hostPapersFromMetrics, hostSchoolTotal, inferRecordedHostPapers, markFromEarned, mergeHostPaperExamIds, mergeHostPaperMarks, parseActiveHostPapers, pickHostPaperExamIds, SUGGESTED_HOST_PAPER_MAX, type HostAssessmentKind, type HostMark, type HostPaperExamIds, type HostPaperMarks } from '@/lib/academic/host-marks';
import { hostPaperEntryHref, hostPaperEntryLabel } from '@/lib/curriculum/href';
import { classWorkOf, emptyClassWork } from '@/lib/reports/class-work';
import { classTeacherName, teacherForReport } from '@/lib/reports/report-teacher';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { buildSmartStudentRemarks, draftNoLongerFits, remarkBand, teacherFacts, teacherPoints, type AutoDraft, type SmartRemarksInput } from '@/lib/reports/smart-remarks';
import { habitWordChoices, habitWordsFromScores } from '@/lib/reports/learning-habits';
import { attendanceRate } from '@/lib/attendance/policy';
import { convertPapers, recallSplit, rememberSplit, splitFromPreset, splitOfClass } from '@/lib/reports/mark-split';
import { isFinalCbtScore } from '@/lib/cbt/final-score';
import { classParentsHref } from '@/lib/parents/class-parents';
import { QuickClassScoreTable } from '@/components/reports/QuickClassScoreTable';
import {
    printClassMasterBroadsheet,
    printBlankClassMarkSheet,
    parseMarkSheetTextForRoster,
    type ParsedMarkSheetEntry,
} from '@/lib/reports/office-printables';
import { extractPdfText } from '@/lib/pdf/extract-text';

const WIDE_SCREEN = '(min-width: 1280px)';
const watchWideScreen = (changed: () => void) => {
    const screen = window.matchMedia(WIDE_SCREEN);
    screen.addEventListener('change', changed);
    return () => screen.removeEventListener('change', changed);
};

type StudentReport = Database['public']['Tables']['student_progress_reports']['Row'];
type PortalUser = Database['public']['Tables']['portal_users']['Row'];
type Course = Database['public']['Tables']['courses']['Row'];

// ── Types ────────────────────────────────────────────────────────────────────

/** Enough to open a report whose learner is no longer in this person's list. */
function learnerFromReport(r: { student_id?: string | null; student_name?: string | null; class_id?: string | null; section_class?: string | null; school_id?: string | null; school_name?: string | null; student_grade?: string | null }): any {
    return {
        id: r.student_id, full_name: r.student_name || 'Student', role: 'student', email: '',
        class_id: r.class_id ?? null, section_class: r.section_class ?? '',
        school_id: r.school_id ?? null, school_name: r.school_name ?? '',
        grade: r.student_grade ?? null, grade_level: r.student_grade ?? null, _source: 'portal',
    };
}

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
// Term dropdown — calendar-ordered (First → Second → Third …), shared with the
// results switcher so ordering is consistent everywhere. (See @/lib/reports/academic-period.)
const TERM_OPTIONS = ACADEMIC_TERM_OPTIONS;

// Report contexts that follow the Nigerian school calendar (Term + Academic Year).
// Online / bootcamp are cohort-based and use Duration instead.
const SCHOOL_SECTIONS = ['basic', 'secondary', 'unified', 'school'];
const isSchoolSection = (s: string | null | undefined) => SCHOOL_SECTIONS.includes(s ?? '');


// Duration is for cohort-based reports (online / bootcamp); school terms live in the
// Term selector instead, so they're no longer mixed in here. An existing out-of-list
// value is preserved by the selects below.
const DURATION_OPTIONS = ['4 weeks', '6 weeks', '8 weeks', '10 weeks', '12 weeks', '3 months', '6 months', 'Full Year'];

const examMeta = (row: any) => row?.cbt_exams?.metadata && typeof row.cbt_exams.metadata === 'object' ? row.cbt_exams.metadata : {};
const examTypeOf = (row: any) => String(examMeta(row).exam_type ?? 'examination').toLowerCase();
const isScoreReadyCbt = (row: any) => row?.score != null && isFinalCbtScore(row);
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

/** What the report will say about topics and payment, seen without opening anything. */
const printedNote = (now: string, next: string, bank: boolean) => `Finished: ${now || 'not set'} · Next: ${next || 'not set'} · Bank details: ${bank ? 'printed' : 'not printed'}`;
const INPUT = BOX;

/** Computers scroll inside the page, phones scroll the window. */
function toTop() {
    window.scrollTo({ top: 0 });
    document.querySelector('.app-shell-scroll')?.scrollTo({ top: 0 });
}

// ── Shared reporting-period selectors ──────────────────────────────────────────
// Term + Academic Year for school sections; Duration for cohort (online/bootcamp).
// Extracted so the (previously 2×) term/year and (4×) duration selects live in ONE
// place — every selector stays calendar-ordered and preserves an out-of-list value.
function DurationField({ value, set, placeholder = false, alsoSetTerm = false }: {
    value: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    placeholder?: boolean;
    alsoSetTerm?: boolean;
}) {
    return (
        <Field label="How long">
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
                className={INPUT}>
                {placeholder && <option value="">Choose</option>}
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
            <Field label="Topic just finished">
                <input list={`${idPrefix}-cur`} value={config.current_module}
                    onChange={e => applyModule(e.target.value)}
                    className={INPUT} placeholder={sugg.modules[0] || 'Type the topic'} />
                <datalist id={`${idPrefix}-cur`}>
                    {sugg.modules.map(m => <option key={m} value={m} />)}
                </datalist>
            </Field>
            <Field label="Next topic">
                <input list={`${idPrefix}-nxt`} value={config.next_module}
                    onChange={e => set(s => ({ ...s, next_module: e.target.value }))}
                    className={INPUT} placeholder="Follows by itself" />
                <datalist id={`${idPrefix}-nxt`}>
                    {sugg.next.map(m => <option key={m} value={m} />)}
                </datalist>
            </Field>
            {sugg.modules.length > 0 && <button type="button" onClick={smartFill} className={`${LINK} justify-self-start sm:col-span-2`}>Fill the topics from the course plan</button>}
        </>
    );
}
// Programme + Course selects (course resets when its programme changes). Was
// duplicated in the session bar and the session step form.
function ProgramCourseFields({ programs, courses, programId, setProgramId, courseId, set, programLocked = false, courseLocked = false }: {
    programs: { id: string; name: string }[];
    courses: Course[];
    programId: string;
    setProgramId: (v: string) => void;
    courseId: string;
    set: React.Dispatch<React.SetStateAction<SessionConfig>>;
    programLocked?: boolean;
    courseLocked?: boolean;
}) {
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
            <Field label="Programme">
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
            <Field label="Course">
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
    const prefCourseId = searchParams.get('course_id');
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
    const [classFilter, setClassFilter] = useState('');
    const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
    const [draftedIds, setDraftedIds] = useState<Set<string>>(new Set());
    /** Class work boxes still empty on each saved draft. */
    const [emptyWork, setEmptyWork] = useState<Record<string, number>>({});
    const [enrolledClassStudentIds, setEnrolledClassStudentIds] = useState<Set<string>>(new Set());
    const [hydratedProfileId, setHydratedProfileId] = useState<string | null>(null);
    const [storageWarning, setStorageWarning] = useState<string | null>(null);
    const sessionBoundary = useMemo(() => getSessionBoundary(), []);

    // ── Flow: session setup → continuous grade workspace (no wizard steps) ──
    const [step, setStep] = useState<'session' | 'pick' | 'edit'>('session');
    const [termSure, setTermSure] = useState<ReadonlySet<string>>(new Set());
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
    // Term & Academic Year default (locked) to the current period — matching the Results page lock.
    // Teachers only unlock this when deliberately building for a past/other term.
    const [periodUnlocked, setPeriodUnlocked] = useState(false);
    const [courseConfirmationKey, setCourseConfirmationKey] = useState('');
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
        projects: 0, projectsMark: null as number | null, projectsFrom: null as string | null,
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
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    const [isSharingPdf, setIsSharingPdf] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [milestoneInput, setMilestoneInput] = useState('');
    const [forceCertificate, setForceCertificate] = useState(false);
    const cardFormats = useReportCardFormats();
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
    const attendanceFilledFor = useRef<string | null>(null);
    /** The form as it is now, for work that finishes after a wait. */
    const latestForm = useRef<any>(null);
    const latestPapers = useRef<HostPaperMarks | null>(null);
    /** The test and exam marks as last loaded or saved. */
    const savedPapers = useRef<HostPaperMarks | null>(null);
    /** The next learner's records, read while the teacher is still on this one. */
    const [shelf] = useState(() => createShelf());
    /** How the last saved learner's marks were shared out, so the next one starts the same way. */
    const lastSaved = useRef<{ place: string; engagement_metrics: unknown } | null>(null);
    const [cleared, setCleared] = useState<{ studentId: string; form: any; stats: any } | null>(null);
    const [commentUndo, setCommentUndo] = useState<{ studentId: string; what: string; key_strengths: string; areas_for_growth: string } | null>(null);
    const [autoFillEditPromptOpen, setAutoFillEditPromptOpen] = useState(false);
    const [isDirty, setIsDirty] = useState(false);


    // ── Student Historical Reports (for seamless UX across terms & sessions) ──
    const [studentHistoryReports, setStudentHistoryReports] = useState<StudentReport[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [historyFailed, setHistoryFailed] = useState(false);
    const [viewingHistoryReport, setViewingHistoryReport] = useState<StudentReport | null>(null);
    const [recentReports, setRecentReports] = useState<StudentReport[]>([]);

    // ── Refs for restoring session after data load ────────────────────────────
    const pendingRestoreStudentId = useRef<string | null>(null);
    const pendingRestoreReport = useRef<Partial<StudentReport> | null>(null);
    // The page's data arrives after the first render. Anything opened then must run
    // with today's state, not the empty state that existed when loading began.
    const latest = useRef<{
        openReport: (report: Partial<StudentReport>) => Promise<void>;
        select: typeof selectStudent;
        goTo: (at: number) => Promise<void>;
        saveNext: () => Promise<void>;
    } | null>(null);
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
            const { _step, _sessionDone, _selectedStudentId, _reportId, _courseConfirmationKey, _periodUnlocked, _programId } = parsed.snapshot;
            setCourseConfirmationKey(typeof _courseConfirmationKey === 'string' ? _courseConfirmationKey : '');
            if (typeof _programId === 'string' && _programId) setSessionProgramId(_programId);
            setSessionConfig(s => ({ ...s, ...parsed.config } as SessionConfig));
            if (_periodUnlocked) setPeriodUnlocked(true);

            // If a specific student, class, or report was requested via URL, do not restore stale session state
            if (!prefStudentId && !prefClassId && !prefReportId) {
                if (_step && _step !== 'session') {
                    setStep(_step as any);
                    if (_sessionDone) setSessionDone(true);
                    // Back to the class as it was left. Without its name the list was the whole school,
                    // and the first child in it was opened under this class's course.
                    setClassFilter(String((parsed.config as Partial<SessionConfig>).section_class ?? ''));
                    skipAutoPickRef.current = true;
                }
                if (_selectedStudentId) {
                    pendingRestoreStudentId.current = String(_selectedStudentId);
                    const place = parsed.config as Partial<SessionConfig>;
                    pendingRestoreReport.current = {
                        id: _reportId || undefined,
                        student_id: String(_selectedStudentId),
                        report_term: place.report_term, report_period: place.report_period, term_id: place.term_id || null,
                        class_id: place.class_id || null, section_class: place.section_class,
                        course_id: place.course_id || null, course_name: place.course_name,
                        school_id: place.school_id || null, school_name: place.school_name,
                    } as Partial<StudentReport>;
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

    /** Topics this class was taught, for comments that speak about the real lessons. */
    const [taughtTopics, setTaughtTopics] = useState<string[]>([]);
    // The class plan knows what was taught last and what comes next, so nobody types it again.
    useEffect(() => {
        const { class_id: classId, term_id: termId } = sessionConfig;
        setTaughtTopics([]);
        if (!sessionDone || !classId || !termId) return;
        let stop = false;
        void fetchJsonWithTimeout<{ data?: { term?: string | null; schemes?: TermScheme[] } }>(`/api/curricula/term-scheme?class_id=${encodeURIComponent(classId)}&term=${encodeURIComponent(termId)}`, {}, 'class plan topics').then(({ data }) => {
            const plans = data?.term === termId ? (data.schemes ?? []).filter((plan) => plan.classId === classId) : [];
            // A class on two courses has two plans, so the course on the report decides.
            const plan = plans.find((row) => row.courseTitle === sessionConfig.course_name) ?? (plans.length === 1 ? plans[0] : null);
            const topics = plan && reportTopics(plan.weeks);
            if (stop || !topics) return;
            setTaughtTopics(topics.taught);
            setSessionConfig((s) => s.class_id !== classId || s.term_id !== termId || s.current_module || s.next_module ? s : { ...s, current_module: topics.finished, next_module: topics.next });
        });
        return () => { stop = true; };
    }, [sessionDone, sessionConfig.class_id, sessionConfig.term_id, sessionConfig.course_name]); // eslint-disable-line react-hooks/exhaustive-deps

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
        const dirty = JSON.stringify(form) !== JSON.stringify(snapForm.current)
            || Boolean(savedPapers.current && savedPapers.current !== latestPapers.current);
        setIsDirty(dirty);
    }, [form]);

    // ── Auto-save after 8 s of inactivity when changes are pending ───────────
    useEffect(() => {
        if (step !== 'edit' || !sessionDone || !isDirty || !selectedStudent || saving || publishing) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(() => { void handleSave(false); }, 8000);
        return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
    }, [form, isDirty, step, sessionDone, selectedStudent?.id, saving, publishing]); // eslint-disable-line

    // Protect pending report work during browser refresh. Back is handled by useStepBack below.
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || !isDirty) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [step, selectedStudent?.id, isDirty, showPreview, showSettings, saving, publishing]); // eslint-disable-line
    // ── Keyboard navigation: ← / → when no input is focused ─────────────────
    const keyboardNavigationBusy = useRef(false);
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.repeat && !showPreview && !showSettings && !saving && !publishing) {
                e.preventDefault();
                void latest.current?.saveNext();
                return;
            }
            const tag = (e.target as HTMLElement).tagName;
            if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag) || (e.target as HTMLElement).isContentEditable) return;
            if (showPreview || showSettings || saving || publishing || keyboardNavigationBusy.current || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
            const to = e.key === 'ArrowRight' ? currentStudentIdx + 1 : e.key === 'ArrowLeft' ? currentStudentIdx - 1 : -1;
            if (to < 0) return;
            e.preventDefault();
            keyboardNavigationBusy.current = true;
            void latest.current?.goTo(to).finally(() => { keyboardNavigationBusy.current = false; });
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
                _reportId: existingReport?.id ?? null,
                _currentStudentIdx: currentStudentIdx,
                _courseConfirmationKey: courseConfirmationKey,
                _periodUnlocked: periodUnlocked,
                _programId: sessionProgramId,
            }));
        } catch {
            setStorageWarning('This browser could not remember your current place. Save the report draft before leaving this page.');
        }
    }, [sessionConfig, step, sessionDone, selectedStudent?.id, existingReport?.id, currentStudentIdx, courseConfirmationKey, periodUnlocked, sessionProgramId, profile?.id, hydratedProfileId]);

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
                        `/api/portal-users?role=student&scoped=true`,
                        { data: [] },
                        'portal students',
                    ),
                    // Include inactive/historical programmes so classes tied to older programmes still display in the selector.
                    fetchJsonWithTimeout('/api/programs', { data: [] }, 'programs'),
                    // Staff report entry must also support historical/inactive courses.
                    // Restricting this lookup to published courses made a class's saved
                    // course disappear and left the selector disabled.
                    fetchJsonWithTimeout('/api/courses?limit=1000', { data: [] }, 'courses'),
                    fetchJsonWithTimeout(isTeacher ? '/api/classes?mine=true&put_away=include' : '/api/classes?put_away=include', { data: [] }, 'classes'),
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
                        fetchRowsByIds<any>(missingGradeIds, (ids) => db.from('students').select('user_id, grade_level').in('user_id', ids)),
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
                    instructor_name: teacherForReport({ office: profile?.role === 'admin', ownName: profile?.full_name, already: s.instructor_name }),
                    // Auto-fill school from profile if not already set
                    school_name: s.school_name || profile?.school_name || (schoolsList.length === 1 ? schoolsList[0].name : ''),
                    school_id: s.school_id || profile?.school_id || (schoolsList.length === 1 ? schoolsList[0].id : ''),
                }));

                // URL ?student= / ?report= takes absolute priority over localStorage.
                // Open that exact report — including a prior term, and even when the
                // learner is no longer on this class roster.
                if (prefStudentId || prefReportId) {
                    pendingRestoreStudentId.current = null;
                    let reportRow: { id?: string; student_id?: string | null; student_name?: string | null; report_term?: string | null; report_period?: string | null; class_id?: string | null; course_id?: string | null; course_name?: string | null; section_class?: string | null; school_id?: string | null; school_name?: string | null; term_id?: string | null } | null = null;
                    if (prefReportId) {
                        const { data: byId } = await withTimeout(
                            db.from('student_progress_reports').select('id, student_id, student_name, report_term, report_period, class_id, course_id, course_name, section_class, school_id, school_name, term_id').eq('id', prefReportId).maybeSingle(),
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
                        } else if (reportRow?.student_id) {
                            // The learner has moved out of this person's list; the report itself still opens.
                            s = learnerFromReport(reportRow);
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
                            void latest.current?.select(s as PortalUser, 0, {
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
                        }, 0);
                    } else if (prefStudentId || prefReportId) {
                        setError('That report could not be opened. The learner may have been removed or is outside your access.');
                    }
                    return;
                }
                // Load lightweight recent reports in the background so the setup screen opens immediately.
                const recentQuery = db.from('student_progress_reports')
                        .select('id, student_id, student_name, section_class, course_name, school_name, report_term, report_period, class_id, course_id, school_id, is_published, overall_score, updated_at')
                        .order('updated_at', { ascending: false })
                        .limit(8);
                void withTimeout(
                    isTeacher && profile ? recentQuery.eq('teacher_id', profile.id) : recentQuery,
                    { data: [], error: null },
                    'recent report lookup',
                ).then(({ data: recentRows }) => {
                    setRecentReports((recentRows as StudentReport[]) ?? []);
                });
                // Restore pending student (from localStorage navigation state)
                const restoreId = pendingRestoreStudentId.current;
                if (restoreId) {
                    pendingRestoreStudentId.current = null;
                    const place = pendingRestoreReport.current;
                    pendingRestoreReport.current = null;
                    const known = processed.some((x: any) => x.id === restoreId || x._original_id === restoreId);
                    if (place && (known || place.id)) {
                        setTimeout(() => { void latest.current?.openReport(place); }, 0);
                        return;
                    }
                    setStep('pick');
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
    }, [profile?.id, authLoading]); // eslint-disable-line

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
            const rows: { student_id: string | null; is_published: boolean | null; practical_score: number | null; attendance_score: number | null; engagement_metrics: unknown }[] = [];
            for (let i = 0; i < ids.length; i += 300) {
                const batch = ids.slice(i, i + 300);
                let q = db.from('student_progress_reports')
                    .select('student_id, is_published, practical_score, attendance_score, engagement_metrics')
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
            setEmptyWork(Object.fromEntries(rows.filter((r) => r.student_id && r.is_published !== true).map((r) => [r.student_id!, emptyClassWork(classWorkOf(r), false)])));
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
        // Current Session Only guard (default ON for the live session): hide unconfirmed
        // prior-session students unless they belong to the current session, already have a
        // report for this term, OR the teacher is deliberately retrieving/grading a past term.
        if (!isPastBuilderSession) {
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

        return (isInActiveClass || matchesSchool) && matchesClass;
    });

    const allClassRoster = hasChosenClass ? students.filter(inChosenClass) : [];
    const activeClassEnrollmentType = (activeSessionClass as any)?.academic_offerings?.enrollment_type ?? null;
    const classRoster = !isPastBuilderSession
        ? allClassRoster.filter(
            (student: any) =>
                isStudentInCurrentSession(student, sessionBoundary, { classEnrollmentType: activeClassEnrollmentType }) ||
                reportedIds.has(student.id) ||
                draftedIds.has(student.id),
        )
        : allClassRoster;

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
    const [quickTableOpen, setQuickTableOpen] = useState(true);
    const sheet = useRef<{ save: () => Promise<boolean> } | null>(null);
    const [importedClassEntries, setImportedClassEntries] = useState<ParsedMarkSheetEntry[] | null>(null);
    const [finderOpen, setFinderOpen] = useState(false);
    const closeFinder = useCallback(() => setFinderOpen(false), []);
    const [unlockingPublished, setUnlockingPublished] = useState(false);
    const handledUrlTargetRef = useRef<string>(
        [prefReportId || '', prefStudentId || '', prefReportTerm || '', prefReportPeriod || ''].join('|'),
    );
    const builderQuickSessions = useMemo(() => recentSelectableSessions(new Date(), 9), []);

    // Open any saved report (from Recent, Search, History, or URL) directly in Write without page-reload traps.
    const openSavedReportDirectly = async (reportInput: Partial<StudentReport> & { id?: string | null; student_id?: string | null }) => {
        if (saving || publishing || openingReport.current) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        // Never drop marks typed on the report being left.
        if (selectedStudent && isDirty && !(await handleSave(false))) return;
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
        if (!targetStudent && reportRow.id) targetStudent = learnerFromReport(reportRow);
        if (!targetStudent) {
            setStep('pick');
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
        // Only a finished term is pinned. This term keeps following the calendar.
        setPeriodUnlocked(!reportRow.report_period || isStaleAcademicSession(nextTerm, nextPeriod));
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
            instructor_name: reportRow.instructor_name || teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: isAdmin ? '' : prev.instructor_name, cls: teacherClasses.find((c) => c.id === nextClassId) }),
        }));

        const nextParams = new URLSearchParams();
        nextParams.set('student', targetStudent.id);
        if (reportRow.id) nextParams.set('report', reportRow.id);
        if (nextTerm) nextParams.set('report_term', nextTerm);
        if (nextPeriod) nextParams.set('report_period', nextPeriod);
        handledUrlTargetRef.current = [reportRow.id || '', targetStudent.id, nextTerm, nextPeriod].join('|');
        router.replace(`/dashboard/reports/builder?${nextParams.toString()}`, { scroll: false });

        setSessionDone(true);
        setStep('edit');
        setFinderOpen(false);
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

    latestForm.current = form;
    latestPapers.current = studentStats.hostPapers;

    // Open any student directly from search (auto-filling their school, class, and course).
    const openStudentDirectly = async (student: PortalUser) => {
        if (saving || publishing || openingReport.current) return;
        if (!(await saveBeforeLeaving())) return;
        const sAny = student as any;
        const matchedClass =
            teacherClasses.find((c) => c.id === sAny.class_id) ||
            teacherClasses.find((c) => c.name === sAny.section_class && (!sAny.school_id || c.school_id === sAny.school_id)) ||
            teacherClasses.find((c) => c.name === sAny.section_class);
        const linkedCourse = matchedClass ? resolveClassCourseInherited(matchedClass, courses) : null;
        const resolvedProgramId = linkedCourse?.program_id || matchedClass?.program_id || sessionProgramId || '';
        // Never a guess: with no course on the class the teacher chooses, or a wrong course is printed on the result.
        const programmeCourses = courses.filter((c) => c.program_id === resolvedProgramId);
        const fallbackCourse = linkedCourse || (programmeCourses.length === 1 ? programmeCourses[0] : null);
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
            instructor_name: teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: isAdmin && matchedClass && matchedClass.id !== prev.class_id ? '' : prev.instructor_name, cls: matchedClass }),
            report_date: prev.report_date || new Date().toISOString().split('T')[0],
        }));
        setSessionDone(true);
        setStep('edit');
        setFinderOpen(false);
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
            setSuccessMsg('It is a draft again. Change it, then publish.');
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
        const list = (sessionStudents.current.length > 0 ? sessionStudents.current : hasChosenClass ? classRoster : filteredStudents) as PortalUser[];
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
                // Several courses and nothing says which: the teacher is asked, or a wrong course prints on the result.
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
                // Another class has another teacher.
                instructor_name: teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: isAdmin && current.class_id !== matchingClass.id ? '' : current.instructor_name, cls: matchingClass }),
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
            instructor_name: teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: isAdmin ? '' : current.instructor_name, cls: today }),
        }));
        sessionStudents.current = [];
        skipAutoPickRef.current = true;
        setSelectedStudent(null);
        setExistingReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setCourseSyncNotice(null);
        setSessionDone(true);
        setStep('pick');
    }

    /** One tap opens a class with its course, term and learners. */
    async function openClass(nextClassId: string) {
        if (!nextClassId) return;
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
        setDuplicateWarning(null);
        setCourseSyncNotice(null);
        setSessionDone(true);
        setStep('pick');
        toTop();
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.set('class_id', nextClassId);
            url.searchParams.delete('student');
            url.searchParams.delete('report');
            url.searchParams.delete('course_id');
            window.history.replaceState(null, '', `${url.pathname}${url.search}`);
        }
    }
    function startShortCourse() {
        sessionStudents.current = [];
        skipAutoPickRef.current = true;
        setClassFilter('');
        setSessionConfig((s) => ({ ...s, school_section: 'bootcamp', class_id: '', section_class: '', instructor_name: teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: isAdmin ? '' : s.instructor_name }) }));
        setSessionDone(true);
        setStep('pick');
        toTop();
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
                // The page they came from named the course. It counts when the class itself does not say.
                const asked = prefCourseId && !resolveClassCourseInherited(linkedClass, courses) ? courses.find((c) => c.id === prefCourseId) : null;
                if (asked) {
                    if (asked.program_id) setSessionProgramId(asked.program_id);
                    setSessionConfig((s) => ({ ...s, course_id: asked.id, course_name: asked.title || '' }));
                }
                if (!prefStudentId && !prefReportId) {
                    pendingRestoreStudentId.current = null;
                    sessionStudents.current = [];
                    setSelectedStudent(null);
                    skipAutoPickRef.current = true;
                    setSessionDone(true);
                    setStep('pick');
                }
            }
        })();
        return () => { cancelled = true; };
    }, [prefClassId, prefTermId, prefCourseId, teacherClasses]); // eslint-disable-line react-hooks/exhaustive-deps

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
    type OpenOptions = {
        forceHydrate?: boolean;
        reportId?: string | null;
        session?: { report_term?: string | null; report_period?: string | null; class_id?: string | null; course_id?: string | null; term_id?: string | null };
    };
    /** Which records count for this learner: the open report first, then the class being worked on. */
    const workScope = (s: PortalUser, report: StudentReport | null, opts?: OpenOptions): WorkScope => ({
        studentId: s.id,
        classId: opts?.session?.class_id || report?.class_id || s.class_id || sessionConfig.class_id || null,
        termId: opts?.session?.term_id || (report as any)?.term_id || sessionConfig.term_id || null,
        courseId: opts?.session?.course_id || report?.course_id || sessionConfig.course_id || null,
        schoolId: sessionConfig.school_id || s.school_id || null,
        // Marks saved on the report always win, so a full report needs no papers read again.
        needPapers: !Object.values(hostPapersFromMetrics((report as any)?.engagement_metrics ?? {})).every(Boolean) || isUnsetScore((report as any)?.practical_score),
    });
    const getReady = async (s?: PortalUser) => {
        if (!s?.id || /^(manual|students)-/.test(s.id)) return;
        const db = createClient();
        try {
            const rows = await shelf.keep(`reports:${s.id}`, () => readLearnerReports<StudentReport>(db, s));
            const { report } = pickTermReport(rows, { term: sessionConfig.report_term, period: sessionConfig.report_period, courseId: sessionConfig.course_id, courseName: sessionConfig.course_name });
            const scope = workScope(s, report);
            if (scope.classId && scope.termId) await shelf.keep(JSON.stringify(scope), () => gatherMarkedWork(db, scope));
        } catch { /* Opening the learner reads it again and says what is wrong. */ }
    };
    async function selectStudent(s: PortalUser, idx: number, opts?: OpenOptions) {
        if (openingReport.current || saving || publishing) return;
        openingReport.current = true;
        const selection = ++selectionVersion.current;
        isHydrating.current = true;
        savedPapers.current = null;
        setGenerating(null);
        setOpeningStudentName(s.full_name || 'the learner');
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setStudentStats({
            attendance: 0, totalSessions: 0, assignments: 0, totalAssignments: 0,
            cbtScore: 0, assignmentAvg: 0, evalScore: 0, assignmentPct: 0,
            projects: 0, projectsMark: null, projectsFrom: null, pendingCbt: 0,
            pendingCbtSessionId: null, pendingCbtExamId: null, pendingCbtTitle: null,
            firstTest: null, secondTest: null,
            examination: null, hostTotal: null, hostPapers: emptyHostPaperMarks(),
            hostTotalMark: null, hostPaperExamIds: emptyHostPaperExamIds(),
        });
        try {
            setSelectedStudent(s);
            setCurrentStudentIdx(idx);
            setError(''); setSuccess('');
            setDuplicateWarning(null);
            setDuplicateDetail('');
            setCourseSyncNotice(null);
            toTop();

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
                return;
            }

            const db = createClient();

            // Pre-portal student (from students table, no portal_users record) — look up by name
            const isPrePortal = s.id?.startsWith('students-');
            // Look up by student — do NOT filter by teacher_id. Server dedup is teacher-
            // independent; hiding another teacher's report made class handoffs look stuck
            // and blocked new-term grading with a silent/empty form + 409 on save.
            const readReports = () => readLearnerReports<StudentReport>(db, s);
            // Someone asking for one exact report gets it as it is now, never as it was a minute ago.
            const allReports = await (opts?.forceHydrate ? readReports() : shelf.take(`reports:${s.id}`, readReports));
            const latestReport = allReports[0] ?? null;

            // The report THIS grading session edits/creates — scoped to term + academic year only.
            // Do NOT filter by course_id: stored course_name/course_id may be stale while section_class is correct.
            const lookupTerm = opts?.session?.report_term
                || ((opts?.forceHydrate && (prefReportTerm || prefReportId)) ? (prefReportTerm || sessionConfig.report_term) : sessionConfig.report_term);
            const lookupPeriod = opts?.session?.report_period
                || ((opts?.forceHydrate && (prefReportPeriod || prefReportId)) ? (prefReportPeriod || sessionConfig.report_period) : sessionConfig.report_period);
            const lookupCourseId = opts?.session?.course_id || sessionConfig.course_id;
            const { report: termReport, inTerm } = pickTermReport(allReports, { term: lookupTerm, period: lookupPeriod, courseId: lookupCourseId, courseName: sessionConfig.course_name });
            let scopedReport: StudentReport | null = termReport;

            // In a finished term the saved result is what the teacher came for. If it was
            // filed under another course, open it instead of showing a blank form.
            if (!scopedReport && isStaleAcademicSession(lookupTerm, lookupPeriod)) {
                const rows = inTerm;
                scopedReport = rows.find((r) => !r.is_published) ?? rows[0] ?? null;
                if (scopedReport) {
                    setCourseSyncNotice(`Opened the saved ${scopedReport.course_name || ''} report for ${lookupTerm} ${lookupPeriod}.`.replace(/\s+/g, ' '));
                }
            }

            const explicitReportId = opts?.reportId || (opts?.forceHydrate ? prefReportId : null);
            let explicitReport: StudentReport | null = explicitReportId ? allReports.find((row) => row.id === explicitReportId) ?? null : null;
            if (explicitReportId && !explicitReport) {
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


            // Earlier reports, the newest school year and term first.
            const later = (key: 'report_period' | 'report_term' | 'created_at') => (a: StudentReport, b: StudentReport) => String(b[key] ?? '').localeCompare(String(a[key] ?? ''));
            setStudentHistoryReports([...allReports].sort((a, b) => later('report_period')(a, b) || later('report_term')(a, b) || later('created_at')(a, b)));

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
                if (keepRequestedSession && (!hydratedReport.report_period || isStaleAcademicSession(hydratedReport.report_term, hydratedReport.report_period))) setPeriodUnlocked(true);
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

            // ── Fetch transparent stats for all 4 score categories ───────────────
            setFetchingStats(true);
            try {
                // 1. Resolve class ID for attendance lookup
                const studentSchoolId = s.school_id;
                const studentClassName = (s as any).section_class;
                const scope = workScope(s, hydratedReport, opts);
                let targetClassId = scope.classId;
                let targetTermId = scope.termId;
                const evidenceCourseId = scope.courseId;
                if (!targetClassId && studentClassName) {
                    const { data: clsData } = await withTimeout(
                        db.from('classes')
                            .select('id, term_id').eq('name', studentClassName).eq('school_id', studentSchoolId || '').maybeSingle(),
                        { data: null, error: null },
                        'class lookup for stats',
                    );
                    targetClassId = clsData?.id ?? null;
                    if (!targetTermId) targetTermId = (clsData as any)?.term_id ?? null;
                } else if (targetClassId && !targetTermId && !keepRequestedSession) {
                    const { data: clsData } = await withTimeout(
                        db.from('classes').select('term_id').eq('id', targetClassId).maybeSingle(),
                        { data: null, error: null },
                        'class term lookup for stats',
                    );
                    targetTermId = (clsData as any)?.term_id ?? null;
                }

                const selectedCourse = evidenceCourseId ? courses.find((c: any) => c.id === evidenceCourseId) : null;
                const statsProgramId = (selectedCourse as any)?.program_id || sessionProgramId || null;
                const { filterByAssignmentSession } = await import('@/lib/assignments/session');
                const { filterCbtByAcademicTerm, filterCbtExamsByAcademicTerm } = await import('@/lib/cbt/session');
                // A learner with nothing marked yet starts in the split this class already uses.
                const savedHostPapers = hostPapersFromMetrics(existingMetrics);
                const place = [targetClassId, sessionConfig.report_term, sessionConfig.report_period].join('|');
                const classMarkedRead: PromiseLike<{ data: any }> = Object.values(savedHostPapers).some(Boolean) || !targetClassId ? Promise.resolve({ data: null })
                    : lastSaved.current?.place === place && splitOfClass([lastSaved.current]) ? Promise.resolve({ data: [lastSaved.current] })
                        : db.from('student_progress_reports').select('engagement_metrics, updated_at')
                            .eq('class_id', targetClassId).eq('report_term', sessionConfig.report_term).eq('report_period', sessionConfig.report_period)
                            .order('updated_at', { ascending: false }).limit(20);

                const work: WorkScope = { ...scope, classId: targetClassId, termId: targetTermId };
                const [gathered, { data: classMarked }] = await Promise.all([
                    shelf.take(JSON.stringify(work), () => gatherMarkedWork(db, work)),
                    classMarkedRead,
                ]);
                const { attendance: attRes, submissions: subResRaw, assignments: allAssignmentsRaw, cbt: cbtAllRes, labs: labRes, portfolio: portfolioRes, exams: examRes, written: writtenExamRes, termBounds, evidence: ev } = gathered;
                const subRes = {
                    data: filterByAssignmentSession((subResRaw.data ?? []) as any[], targetTermId, {
                        includeUntagged: true,
                    }),
                };
                const allAssignments = {
                    data: ((allAssignmentsRaw.data ?? []) as any[]).filter((a) =>
                        (!targetTermId || a.term_id === targetTermId || !a.term_id)
                        // Another class's homework was never set for this learner.
                        && (!a.class_id || !targetClassId || a.class_id === targetClassId),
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
                const serverPulledPapers = ev ? mergeHostPaperMarks(
                    {
                        first_test: ev.first_test ? { earned: ev.first_test.earned, max: ev.first_test.max, percent: ev.first_test.percent } : null,
                        second_test: ev.second_test ? { earned: ev.second_test.earned, max: ev.second_test.max, percent: ev.second_test.percent } : null,
                        examination: ev.examination ? { earned: ev.examination.earned, max: ev.examination.max, percent: ev.examination.percent } : null,
                    },
                    hostApplied.papers,
                ) : hostApplied.papers;
                // Saved progress report marks are always the single source of truth;
                // CBT sessions only fill papers that haven't been saved on this report yet.
                const hostPapers = mergeHostPaperMarks(serverPulledPapers, savedHostPapers);
                const savedActiveList = Array.isArray((existingMetrics as any)?.active_papers)
                    ? parseActiveHostPapers(existingMetrics)
                    : null;
                const classSplit = Object.values(savedHostPapers).some(Boolean) ? null
                    : splitOfClass(classMarked ?? []) ?? recallSplit({ classId: targetClassId, schoolId: sessionConfig.school_id || s.school_id });
                setPaperMaxOverrides({
                    ...(classSplit ? { first_test: classSplit.t1, second_test: classSplit.t2, examination: classSplit.exam } : {}),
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
                    setHostPaperScope(classSplit?.mode ?? 'auto');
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
                const asgnGrades = subRes.data?.filter((x: any) => x.grade != null && x.assignments?.assignment_type !== 'project').map(assignmentPctOf) as number[] || [];
                const assignmentAvg = asgnGrades.length > 0
                    ? Math.round(asgnGrades.reduce((a, b) => a + b, 0) / asgnGrades.length)
                    : 0;
                const totalAsgn = allAssignments.data?.length || 0;
                const gradedAsgn = subRes.data?.length || 0;
                const assignmentPct = totalAsgn > 0 ? Math.min(100, Math.round((gradedAsgn / totalAsgn) * 100)) : 0;
                const register = attendanceRate(((attRes.data ?? []) as any[]).map((row) => row.status));
                // Evaluation score = best CBT score where exam_type = 'evaluation'
                const evalScore = hostApplied.assessment;
                const projectCount = (labRes.data?.length || 0) + (portfolioRes.data?.length || 0);

                // Another student may have been opened while these records were loading.
                if (selection !== selectionVersion.current) return;
                savedPapers.current = hostPapers;
                setStudentStats({
                    attendance: register.attended,
                    totalSessions: register.counted,
                    assignments: gradedAsgn,
                    totalAssignments: totalAsgn,
                    cbtScore,
                    assignmentAvg,
                    evalScore,
                    assignmentPct,
                    projects: projectCount,
                    projectsMark: ev?.projects ?? null,
                    projectsFrom: ev?.projectsFrom ?? null,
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
    // Scores as recorded. Blank stays blank: a missing score must never be read as zero.
    const recordedScores = {
        theoryScore: (reportScoreAuthority === 'host_school' ? studentStats.examination : parseOptionalScore(form.theory_score)) ?? undefined,
        classworkScore: parseOptionalScore(form.classwork_score) ?? undefined,
        practicalScore: parseOptionalScore(form.practical_score) ?? undefined,
        attendanceScore: parseOptionalScore(form.attendance_score) ?? undefined,
        participationScore: parseOptionalScore(form.participation_score) ?? undefined,
        assessmentScore: (reportScoreAuthority === 'host_school' ? combinedTestAvg : parseOptionalScore(form.assessment_score)) ?? undefined,
    };
    const registerPercent = studentStats.totalSessions > 0
        ? Math.round((studentStats.attendance / studentStats.totalSessions) * 100)
        : null;
    // The card prints "16 of 18 lessons" only while the percentage is the register's own.
    const savedMetrics = ((existingReport as any)?.engagement_metrics ?? {}) as Record<string, unknown>;
    const attendanceRegisterFields: Record<string, unknown> =
        registerPercent !== null && parseOptionalScore(form.participation_score) === registerPercent
            ? { attendance_attended: studentStats.attendance, attendance_counted: studentStats.totalSessions }
            : savedMetrics.attendance_counted != null
                && parseOptionalScore(form.participation_score) === parseOptionalScore((existingReport as any)?.participation_score)
                ? { attendance_attended: savedMetrics.attendance_attended, attendance_counted: savedMetrics.attendance_counted }
                : {};

    // Attendance fills itself from the class register the first time a draft is opened.
    // It is not part of the marks, and a figure already on the report is never replaced.
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || fetchingStats || registerPercent === null) return;
        const key = `${selectedStudent.id}|${existingReport?.id ?? 'new'}|${sessionConfig.report_term}|${sessionConfig.report_period}`;
        if (attendanceFilledFor.current === key) return;
        attendanceFilledFor.current = key;
        if (existingReport?.is_published) return;
        setForm((f) => isUnsetScore(f.participation_score) ? { ...f, participation_score: String(registerPercent) } : f);
    }, [step, selectedStudent, fetchingStats, registerPercent, existingReport?.id, existingReport?.is_published, sessionConfig.report_term, sessionConfig.report_period]);

    /** Puts new wording in the comment boxes and keeps the old wording for one tap of Undo. */
    const replaceComments = (next: { key_strengths?: string; areas_for_growth?: string }, what: string) => {
        const now = latestForm.current ?? form;
        const before = { key_strengths: String(now.key_strengths || ''), areas_for_growth: String(now.areas_for_growth || '') };
        const losesWords = (['key_strengths', 'areas_for_growth'] as const)
            .some((field) => next[field] !== undefined && before[field].trim() && next[field] !== before[field]);
        setCommentUndo(losesWords && selectedStudent ? { studentId: selectedStudent.id, what, ...before } : null);
        setForm((f) => ({ ...f, ...next }));
        setIsDirty(true);
    };

    // Reports saved in the older style hold one tests figure and one exam figure, with no papers.
    const olderStyleReport = Boolean(existingReport?.id)
        && !existingReport?.is_published
        && reportScoreAuthority !== 'host_school'
        && !fetchingStats
        && !hasEnteredHostPapers
        && (!isUnsetScore(form.theory_score) || !isUnsetScore(form.assessment_score));
    const olderStyleAsPapers = (() => {
        if (!olderStyleReport) return null;
        const exam = parseOptionalScore(form.theory_score);
        const tests = parseOptionalScore(form.assessment_score);
        const examMax = tests === null ? 100 : 60;
        const testMax = exam === null ? 100 : 40;
        const papers: HostPaperMarks = {
            first_test: tests === null ? null : markFromEarned(Math.round((tests * testMax) / 100), testMax),
            second_test: null,
            examination: exam === null ? null : markFromEarned(Math.round((exam * examMax) / 100), examMax),
        };
        const kinds: HostAssessmentKind[] = [...(papers.first_test ? ['first_test' as const] : []), ...(papers.examination ? ['examination' as const] : [])];
        return { papers, kinds, total: hostSchoolTotal(papers, kinds) };
    })();
    const moveToTestAndExam = () => {
        if (!olderStyleAsPapers) return;
        const { papers, kinds, total } = olderStyleAsPapers;
        guardAutomaticScoreEdit(() => {
            setHostPaperScope(kinds.length === 2 ? 'one_test_exam' : kinds[0] === 'examination' ? 'exam_only' : 'one_test_only');
            setPaperMaxOverrides({
                ...(papers.first_test ? { first_test: papers.first_test.max } : {}),
                ...(papers.examination ? { examination: papers.examination.max } : {}),
            });
            setStudentStats((prev) => ({
                ...prev,
                hostPapers: papers,
                firstTest: papers.first_test?.percent ?? null,
                secondTest: null,
                examination: papers.examination?.percent ?? null,
                hostTotal: total?.percent ?? null,
                hostTotalMark: total,
            }));
            setIsDirty(true);
            setSuccessMsg('Moved to Test and Exam marks. Check them, then save.');
        });
    };

    /** This learner's last published result in the same course, from an earlier term. */
    const lastTotal = (() => {
        const when = (term?: string | null, period?: string | null) => academicYearStart(period) * 10 + termRank(term);
        const now = when(sessionConfig.report_term, sessionConfig.report_period);
        const before = studentHistoryReports
            .filter((row) => row.is_published && row.course_name === sessionConfig.course_name && row.overall_score != null && when(row.report_term, row.report_period) < now)
            .sort((a, b) => when(b.report_term, b.report_period) - when(a.report_term, a.report_period))[0];
        return before ? Number(before.overall_score) : null;
    })();
    /** All that is really known about this result. Every comment, by hand or by the writer, starts here. */
    const remarkFacts: SmartRemarksInput = {
        studentName: form.student_name,
        gender: form.gender,
        courseName: sessionConfig.course_name,
        currentModule: form.student_current_module || sessionConfig.current_module,
        nextModule: form.student_next_module || sessionConfig.next_module,
        taughtTopics,
        overallScore,
        tests: recordedScores.assessmentScore,
        exam: recordedScores.theoryScore,
        classwork: recordedScores.classworkScore,
        practical: recordedScores.practicalScore,
        homework: recordedScores.attendanceScore,
        attendance: recordedScores.participationScore,
        lastTotal,
    };
    const readyWords = (variant = 0) => {
        const words = buildSmartStudentRemarks({ ...remarkFacts, variant });
        return { key_strengths: words.keyStrengths, areas_for_growth: words.areasForGrowth };
    };
    /** What the writer is given. Only the first name goes out. */
    const commentRequest = () => ({
        type: 'report-feedback',
        topic: remarkFacts.currentModule || sessionConfig.course_name || 'STEM and coding',
        courseName: sessionConfig.course_name || '',
        studentName: String(form.student_name || '').trim().split(/\s+/)[0] || 'The learner',
        gender: form.gender || null,
        gradeLevel: form.section_class || '',
        overallScore,
        participationGrade: form.participation_grade || '',
        projectsGrade: form.projects_grade || '',
        homeworkGrade: form.homework_grade || '',
        facts: teacherFacts(remarkFacts),
        // Asking again starts from another wording.
        commentDraft: readyWords(Math.floor(Math.random() * 4)),
    });

    // Preemptive AI Narrative Generation
    // The first mark typed gives a low total. Words written then must not stay when the rest go in.
    const autoDraft = useRef<AutoDraft | null>(null);
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || loading || saving || generating) return;

        // Only run if either field needs drafting
        const stale = (field: 'key_strengths' | 'areas_for_growth', words: string) => draftNoLongerFits(autoDraft.current, selectedStudent.id, field, words, overallScore);
        const needsStrengths = !form.key_strengths.trim() || stale('key_strengths', form.key_strengths);
        const needsGrowth = !form.areas_for_growth.trim() || stale('areas_for_growth', form.areas_for_growth);

        if (!needsStrengths && !needsGrowth) return;

        // Ensure at least one valid score is present before drafting feedback
        const hasScores = filledScoresCount > 0 && overallScore > 0;
        if (!hasScores) return;

        const triggerPreemptiveAI = async () => {
            // Set by every move to another learner, so a late answer is dropped.
            const startedFor = selectionVersion.current;
            const replacing = { key_strengths: form.key_strengths, areas_for_growth: form.areas_for_growth };
            const band = remarkBand(overallScore);
            const ready = readyWords();
            /** Fills only what is still empty, or still the words being replaced. A teacher's own words stay. */
            const put = (strengths: string, growth: string) => {
                const kept = autoDraft.current?.studentId === selectedStudent.id ? autoDraft.current : null;
                autoDraft.current = {
                    studentId: selectedStudent.id,
                    key_strengths: needsStrengths ? { words: strengths, band } : kept?.key_strengths,
                    areas_for_growth: needsGrowth ? { words: growth, band } : kept?.areas_for_growth,
                };
                setForm((f) => ({
                    ...f,
                    ...(needsStrengths && (!f.key_strengths.trim() || f.key_strengths === replacing.key_strengths) ? { key_strengths: strengths } : {}),
                    ...(needsGrowth && (!f.areas_for_growth.trim() || f.areas_for_growth === replacing.areas_for_growth) ? { areas_for_growth: growth } : {}),
                }));
            };
            try {
                setGenerating(needsStrengths ? 'key_strengths' : 'areas_for_growth');
                const res = await apiFetch('/api/ai/generate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(commentRequest()),
                });

                if (!res.ok) throw new Error('The writer is away');
                {
                    const result = await res.json();
                    if (startedFor !== selectionVersion.current) return;
                    const aiData = result.data || {};
                    const rawStrengths = aiData.key_strengths || '';
                    const rawGrowth = aiData.areas_for_growth || '';

                    put(
                        rawStrengths ? compactStrengthText(callByFirstName(rawStrengths, form.student_name)) : ready.key_strengths,
                        rawGrowth ? compactGrowthText(callByFirstName(rawGrowth, form.student_name)) : ready.areas_for_growth,
                    );
                }
            } catch (err) {
                console.error('Preemptive AI comment generation failed', err);
                // With the writer away, the ready words still fit this learner's marks.
                if (startedFor === selectionVersion.current) put(ready.key_strengths, ready.areas_for_growth);
            } finally {
                if (startedFor === selectionVersion.current) setGenerating(null);
            }
        };

        const timer = setTimeout(triggerPreemptiveAI, 1500);
        return () => clearTimeout(timer);
    }, [selectedStudent?.id, step, form.theory_score, form.practical_score, form.classwork_score, form.assessment_score, form.attendance_score, form.participation_score, overallScore, overallGradeLetter, generating]);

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
            issues.push(`add the ${labelList} mark${effectiveActiveHostPapers.length === 1 ? '' : 's'}.`);
        }
        const isManual = selectedStudent?.id?.startsWith('manual-') || selectedStudent?.id?.startsWith('students-');
        const hasSchoolPeriod = isSchoolSection(sessionConfig.school_section)
            ? !!(sessionConfig.report_term && sessionConfig.report_period && hasChosenClass && sessionConfig.course_id)
            : !!sessionConfig.course_duration;

        if (!selectedStudent) issues.push('choose a learner.');
        if (isManual) issues.push('this learner needs an account first.');
        if (!form.student_name.trim()) issues.push('add the full name.');
        if (!(form.section_class || sessionConfig.section_class || selectedStudent?.section_class)) issues.push('choose the class on the report.');
        if (!sessionConfig.school_section) issues.push('choose the class again.');
        if (!hasSchoolPeriod && isSchoolSection(sessionConfig.school_section)) {
            if (!sessionConfig.report_term || !sessionConfig.report_period) issues.push('choose the term.');
            if (!hasChosenClass) issues.push('choose the class.');
            if (!sessionConfig.course_id) issues.push('choose the course.');
        }
        if (!hasSchoolPeriod && !isSchoolSection(sessionConfig.school_section)) issues.push('say how long the course is.');
        if (!sessionConfig.course_id || !sessionConfig.course_name.trim()) issues.push('choose the course.');
        if (!sessionConfig.instructor_name.trim()) issues.push('add the teacher name.');
        if (!sessionConfig.report_date) issues.push('add the report date.');
        if (reportScoreAuthority !== 'host_school' && optionalScoreBad(form.theory_score)) issues.push('the exam must be 0 to 100.');
        if (optionalScoreBad(form.classwork_score)) issues.push('exercises in class must be 0 to 100.');
        if (optionalScoreBad(form.practical_score)) issues.push('practical must be 0 to 100.');
        if (optionalScoreBad(form.attendance_score)) issues.push('homework must be 0 to 100.');
        if (optionalScoreBad(form.participation_score)) issues.push('attendance must be 0 to 100.');
        if (reportScoreAuthority !== 'host_school' && optionalScoreBad(form.assessment_score)) issues.push('the tests must be 0 to 100.');
        if (reportScoreAuthority !== 'host_school' && filledScoresCount === 0) {
            issues.push('add at least one mark.');
        }
        if (!form.key_strengths.trim()) issues.push('write what went well.');
        if (!form.areas_for_growth.trim()) issues.push('write what to work on next.');
        return issues;
    })();
    const reportIsPublished = Boolean(existingReport?.is_published);

    // ── Save report ───────────────────────────────────────────────────────────
    const handleSave = async (publish = false) => {
        if (openingReport.current) return false;
        if (!selectedStudent) return false;
        if (existingReport?.is_published) {
            setError('This result is published. Take it back before changing it.');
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
            setError(`Before you publish: ${publishQualityIssues[0]}`);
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
                // No marks is not zero marks.
                overall_grade: filledScoresCount > 0 ? waecCode : null,
                overall_score: filledScoresCount > 0 ? overallScore : null,
                key_strengths: tidyTypedComment(form.key_strengths) || null,
                areas_for_growth: tidyTypedComment(form.areas_for_growth) || null,
                has_certificate: forceCertificate || overallScore >= 45,
                certificate_text: overallScore >= 45
                    ? `This is to certify that ${form.student_name} has completed the programme in ${sessionConfig.course_name || 'the enrolled course'}.`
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
                    ...attendanceRegisterFields,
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
                    clear_papers: !hasEnteredHostPapers && inferRecordedHostPapers(hostPapersFromMetrics((existingReport as any)?.engagement_metrics ?? {})).length > 0,
                    existing_id: existingReport?.id ?? null,
                    expected_updated_at: existingReport?.updated_at ?? null,
                    // Keep a deliberately chosen prior session instead of rolling it to
                    // live. Without this the builder writes up a finished term correctly
                    // right up to the day the calendar turns over, then silently refiles
                    // it into the new session — the Third Term reports a school writes in
                    // September would land in First Term of the next year.
                    allow_backfill: isStaleAcademicSession(payload.report_term, payload.report_period) || Boolean(prefReportId),
                    term_sure: true,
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
            setEmptyWork((now) => ({ ...now, [selectedStudent.id]: emptyClassWork(classWorkOf(payload), studentStats.totalAssignments > 0) }));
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
                    : 'Saved',
            );
            if (publish) setForm(f => ({ ...f, is_published: true }));
            snapForm.current = { ...form, is_published: publish ? true : form.is_published };
            // Marks typed while this save was on its way still need saving.
            savedPapers.current = studentStats.hostPapers;
            lastSaved.current = { place: [sessionConfig.class_id, payload.report_term, payload.report_period].join('|'), engagement_metrics: payload.engagement_metrics };
            setIsDirty(!publish && (latestForm.current !== form || latestPapers.current !== studentStats.hostPapers));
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
        if (await saveBeforeLeaving()) leaveLearner();
    };
    function leaveLearner() {
        ++selectionVersion.current;
        if (fromPrepare) {
            leavePage(() => router.push(returnToPrepareHref));
            return;
        }
        if (fromResults) {
            leavePage(() => router.push(returnToResultsHref));
            return;
        }
        skipAutoPickRef.current = true;
        setSelectedStudent(null);
        setExistingReport(null);
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setStep('pick');
        toTop();
        const url = new URL(window.location.href);
        url.searchParams.delete('student');
        url.searchParams.delete('report');
        window.history.replaceState(null, '', `${url.pathname}${url.search}`);
    }

    /** Empties the marks and words of this draft. Nothing else changes, and one tap brings it all back. */
    const startAgain = () => guardAutomaticScoreEdit(() => {
        if (!selectedStudent) return;
        setCleared({ studentId: selectedStudent.id, form, stats: studentStats });
        setForm((f) => ({
            ...f,
            theory_score: '', classwork_score: '', practical_score: '', attendance_score: '', participation_score: '', assessment_score: '',
            participation_grade: '', projects_grade: '', homework_grade: '', key_strengths: '', areas_for_growth: '',
        }));
        setStudentStats((prev) => ({ ...prev, hostPapers: emptyHostPaperMarks(), firstTest: null, secondTest: null, examination: null, hostTotal: null, hostTotalMark: null }));
        setCommentUndo(null);
        setIsDirty(true);
        toTop();
    });
    const bringBack = () => {
        if (!cleared) return;
        setForm(cleared.form);
        setStudentStats(cleared.stats);
        setCleared(null);
        setIsDirty(true);
    };

    const reusePastReportRemarks = (past: StudentReport) => {
        const strengths = past.key_strengths || '';
        const growth = past.areas_for_growth || '';
        const nextMod = past.next_module || '';
        const curMod = past.current_module || '';

        replaceComments({ ...(strengths ? { key_strengths: strengths } : {}), ...(growth ? { areas_for_growth: growth } : {}) }, 'the comments from an earlier report');
        setForm(f => ({
            ...f,
            student_next_module: nextMod || f.student_next_module,
            student_current_module: curMod || f.student_current_module,
        }));
        setIsDirty(true);
        setSuccessMsg(`Remarks from ${past.report_term || 'previous term'}${past.report_period ? ` (${past.report_period})` : ''} copied into current draft.`);
        if (viewingHistoryReport) setViewingHistoryReport(null);
    };

    /** Marks typed on the whole-class sheet are saved before the class closes. */
    async function leaveClass() {
        if (sheet.current && !(await sheet.current.save())) return;
        prepareNextClass();
    }

    function prepareNextClass() {
        if (openingReport.current) return;
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        ++selectionVersion.current;
        sessionStudents.current = [];
        setSelectedStudent(null);
        setExistingReport(null);
        setStudentHistoryReports([]);
        setViewingHistoryReport(null);
        setCurrentStudentIdx(-1);
        setIsDirty(false);
        setPaperMaxOverrides({});
        setHostPaperScope('auto');
        setImportedClassEntries(null);
        setClassFilter('');
        setSessionProgramId('');
        setCourseConfirmationKey('');
        setSessionDone(false);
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
        toTop();
    }

    // ── Moving between learners: every way saves first, so typed marks are never dropped ──
    const saveBeforeLeaving = async () => {
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        return !isDirty || Boolean(existingReport?.is_published) || await handleSave(false);
    };
    const goToLearner = async (at: number) => {
        if (openingReport.current || saving || publishing) return;
        const learner = (sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents)[at];
        if (!learner || !(await saveBeforeLeaving())) return;
        await selectStudent(learner, at);
    };
    function nextLearner(looking: boolean) {
        const list = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
        const at = list.findIndex((s) => s.id === selectedStudent?.id);
        if (at < 0) return -1;
        const after = list.findIndex((s, i) => i > at && (looking || !reportedIds.has(s.id)));
        // At the end of the list, anyone skipped earlier comes next.
        return after >= 0 || looking ? after : list.findIndex((s, i) => i < at && !reportedIds.has(s.id) && !hasDraft(s));
    }
    async function saveAndNext(publish = false) {
        const looking = Boolean(existingReport?.is_published);
        if (publish ? !(await handleSave(true)) : !(await saveBeforeLeaving())) return;
        const list = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
        const at = nextLearner(looking);
        if (at >= 0) await selectStudent(list[at], at);
        else leaveLearner();
    }
    latest.current = { openReport: openSavedReportDirectly, select: selectStudent, goTo: goToLearner, saveNext: saveAndNext };

    // Read the next learner early, so moving on does not wait.
    useEffect(() => {
        if (step !== 'edit' || !selectedStudent || fetchingStats || openingStudentName) return;
        const timer = setTimeout(() => {
            const list = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
            const at = list.findIndex((s) => s.id === selectedStudent.id);
            const todo = nextLearner(Boolean(existingReport?.is_published));
            if (at >= 0) for (const i of new Set([todo, at + 1])) void getReady(list[i]);
        }, 500);
        return () => clearTimeout(timer);
        // A long stay makes the early copy old. Saving or finishing the comments reads it again if so.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, selectedStudent?.id, fetchingStats, openingStudentName, saving, generating]);

    // ── AI generate ───────────────────────────────────────────────────────────
    const handleAIGenerate = async (field: 'key_strengths' | 'areas_for_growth', both = false) => {
        const startedFor = selectionVersion.current;
        const typedNow = (name: 'key_strengths' | 'areas_for_growth') => String((latestForm.current ?? form)[name] || '').trim();
        setGenerating(field);
        setError('');
        try {
            // Qualitative evaluation uses actual AI with a concise fallback system
            const evaluationField = field;
            const ready = readyWords();

            try {
                const res = await apiFetch('/api/ai/generate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(commentRequest()),
                });

                if (!res.ok) throw new Error('AI Service unavailable');
                const result = await res.json();
                const aiData = result.data || {};
                // The teacher has moved on to another student: this draft is not theirs.
                if (startedFor !== selectionVersion.current) return;

                const strengthsText = compactStrengthText(callByFirstName(aiData.key_strengths || ready.key_strengths, form.student_name));
                const growthText = compactGrowthText(callByFirstName(aiData.areas_for_growth || ready.areas_for_growth, form.student_name));

                // Only the box that was asked for changes. The other one is filled only when
                // it is empty, or when both were asked for.
                const companionField = evaluationField === 'key_strengths' ? 'areas_for_growth' : 'key_strengths';
                const drafted = { key_strengths: strengthsText, areas_for_growth: growthText };
                replaceComments({
                    [evaluationField]: drafted[evaluationField],
                    ...(both || !typedNow(companionField) ? { [companionField]: drafted[companionField] } : {}),
                }, 'the new draft');
                setSuccessMsg('Draft written. Read it and change anything that does not sound like this student.');
            } catch (err) {
                console.warn('AI comment draft failed:', err);
                if (startedFor !== selectionVersion.current) return;
                // Never swap a teacher's words for a ready-made sentence because the AI was away.
                const wanted = both ? (['key_strengths', 'areas_for_growth'] as const) : ([evaluationField] as const);
                const empty = wanted.filter((name) => !typedNow(name));
                if (empty.length) {
                    replaceComments(Object.fromEntries(empty.map((name) => [name, ready[name]])), 'the ready-made comment');
                    setSuccessMsg('The AI is not available right now, so a ready-made comment was added. Please read it and adjust.');
                } else {
                    setError('The AI is not available right now. Your comments were not changed.');
                }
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
            const words = habitWordsFromScores({
                classwork: parseOptionalScore(form.classwork_score),
                practical: parseOptionalScore(form.practical_score),
                homework: parseOptionalScore(form.attendance_score),
            });
            setForm(f => ({
                ...f,
                participation_grade: f.participation_grade || words.participation_grade || '',
                projects_grade: f.projects_grade || words.projects_grade || '',
                homework_grade: f.homework_grade || words.homework_grade || '',
            }));
            // Single call populates both strengths and areas for growth
            await handleAIGenerate('key_strengths', true);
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
    const sharePDF = async () => {
        if (!pdfRef.current) { setError('The report is still loading. Try again in a moment.'); return; }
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
                setSuccessMsg('This browser cannot share directly, so the PDF was saved. Send it from your files.');
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : '';
            if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('abort')) {
                setError('Could not share: ' + msg);
            }
        } finally { setIsSharingPdf(false); }
    };
    async function downloadPDF() {
        if (!pdfRef.current) { setError('The report is still loading. Try again in a moment.'); return; }
        setIsGeneratingPdf(true); setError('');
        try {
            const name = form.student_name.replace(/\s+/g, '_') || 'Student';
            const term = sessionConfig.report_term || 'Term';
            await generateReportPDF(pdfRef.current, `Report_${name}_${term}.pdf`);
        } catch (err: any) {
            setError('PDF failed: ' + (err?.message ?? 'Try again in a moment.'));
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
            ...attendanceRegisterFields,
            score_weights: effectiveWeighting.weights,
            active_components: derivedStandardResult.activeComponents,
            grading_scheme_id: effectiveWeighting.scheme?.id ?? null,
            grading_scheme_name: effectiveWeighting.scheme?.name ?? 'Rillcod balanced evidence model',
            ...(useActualPaperBoard ? hostAssessmentMetricFields(studentStats.hostPapers, effectiveActiveHostPapers) : {}),
        },
        has_certificate: forceCertificate || overallScore >= 45,
        certificate_text: (forceCertificate || overallScore >= 45)
            ? `This is to certify that ${form.student_name} has completed the programme in ${sessionConfig.course_name || 'the enrolled course'}.`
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
    // One drawing shared by the side card, the full view and the print copy, so typing stays quick.
    const learnerCard = useMemo(
        () => <ReportCardByFormat report={deferredPreviewData} orgSettings={branding as any} template={reportStyle} style={modernTemplateId} locks={cardFormats.rows} />,
        [deferredPreviewData, branding, reportStyle, modernTemplateId, cardFormats.rows],
    );
    // The side card is only drawn where there is room to see it.
    // Back goes up one screen: the full report, the learner, the class, all classes, then the page before.
    const leavePage = useStepBack(sessionDone || !!selectedStudent || showPreview || showSettings, () => {
        if (showPreview) setShowPreview(false);
        else if (showSettings) setShowSettings(false);
        else if (openingReport.current || saving || publishing) return;
        else if (selectedStudent) void returnToRoster();
        else void leaveClass();
    });
    const moveTerm = <button type="button" disabled={saving || publishing} onClick={() => setShowMoveTermModal(true)} className={LINK}>Saved under the wrong term? Move it</button>;
    // On a phone the report is a fold at the end of the page. It is drawn only while open, so typing stays quick.
    const [reportOpen, setReportOpen] = useState(false);
    /** The eye opens it and goes there. */
    const showReport = () => {
        setReportOpen(true);
        requestAnimationFrame(() => document.getElementById('learner-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    const roomForCard = useSyncExternalStore(watchWideScreen, () => window.matchMedia(WIDE_SCREEN).matches, () => false);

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

    /** Words printed on every report of the class. Changing one while a learner is open saves with that learner. */
    const setDetails: React.Dispatch<React.SetStateAction<SessionConfig>> = (next) => {
        setSessionConfig(next);
        if (selectedStudent && !existingReport?.is_published) setIsDirty(true);
    };
    const addMilestone = () => {
        const words = milestoneInput.trim();
        if (!words) return;
        setDetails(s => s.learning_milestones.includes(words) ? s : { ...s, learning_milestones: [...s.learning_milestones, words] });
        setMilestoneInput('');
    };
    const reportDetails = (
        <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Teacher">
                    <input aria-label="Teacher name" value={sessionConfig.instructor_name} onChange={e => setDetails(s => ({ ...s, instructor_name: e.target.value }))} className={BOX} />
                </Field>
                <Field label="Report date">
                    <input type="date" aria-label="Report date" value={sessionConfig.report_date} onChange={e => setDetails(s => ({ ...s, report_date: e.target.value }))} className={BOX} />
                </Field>
                <ProgramCourseFields programs={programs} courses={courses} programId={sessionProgramId} setProgramId={setSessionProgramId} courseId={sessionConfig.course_id} set={setDetails} programLocked={!!sessionConfig.class_id} courseLocked={!!sessionConfig.class_id && profile?.role !== 'admin'} />
                {!isSchoolSection(sessionConfig.school_section) && <DurationField value={sessionConfig.course_duration} set={setDetails} alsoSetTerm />}
                <SessionModuleFields config={sessionConfig} set={setDetails} idPrefix="class-module" suggestions={getSuggestionsForCourse()} />
            </div>
            <div className="space-y-2">
                <Field label="What the class can now do">
                    <div className="flex gap-2">
                        <input aria-label="Add something the class can now do" value={milestoneInput} onChange={e => setMilestoneInput(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMilestone(); } }}
                            placeholder="Can build a small website" className={BOX} />
                        <button type="button" disabled={!milestoneInput.trim()} onClick={addMilestone} className={QUIET}>Add</button>
                    </div>
                </Field>
                {sessionConfig.learning_milestones.length > 0 && (
                    <ul className="divide-y divide-border rounded-xl border border-border">
                        {sessionConfig.learning_milestones.map((m, i) => (
                            <li key={`${m}-${i}`} className="flex items-center justify-between gap-3 px-3 text-sm">
                                <span className="min-w-0 break-words py-2">{m}</span>
                                <button type="button" aria-label={`Remove ${m}`} onClick={() => setDetails(s => ({ ...s, learning_milestones: s.learning_milestones.filter((_, idx) => idx !== i) }))} className={LINK}>Remove</button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <fieldset className="space-y-3">
                <legend className="font-semibold">Payment notice</legend>
                <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" className="h-5 w-5 accent-primary" checked={sessionConfig.show_payment_notice} onChange={e => setDetails(s => ({ ...s, show_payment_notice: e.target.checked }))} />
                    Print bank details for next term
                </label>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Fee name"><input aria-label="Fee name" value={sessionConfig.fee_label} onChange={e => setDetails(s => ({ ...s, fee_label: e.target.value }))} className={BOX} placeholder="Coding club fee" /></Field>
                    <Field label="Amount in naira"><input aria-label="Fee amount" inputMode="numeric" value={sessionConfig.fee_amount} onChange={e => setDetails(s => ({ ...s, fee_amount: e.target.value.replace(/[^\d.]/g, '') }))} className={BOX} placeholder="15000" /></Field>
                </div>
            </fieldset>
            <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-primary" checked={forceCertificate} onChange={e => { setForceCertificate(e.target.checked); if (selectedStudent && !existingReport?.is_published) setIsDirty(true); }} />
                Show the certificate even when the total is below 45
            </label>
        </>
    );

    const activeNavList = sessionStudents.current.length > 0 ? sessionStudents.current : filteredStudents;
    const learnerAt = activeNavList.findIndex((s) => s.id === selectedStudent?.id);
    const termChoices = [
        ...(builderQuickSessions.some((q) => q.termLabel === sessionConfig.report_term && q.periodLabel === sessionConfig.report_period) ? []
            : [{ value: `${sessionConfig.report_term}|${sessionConfig.report_period}`, label: `${sessionConfig.report_term} ${sessionConfig.report_period}` }]),
        ...builderQuickSessions.map((q) => ({ value: `${q.termLabel}|${q.periodLabel}`, label: `${q.termLabel} ${q.periodLabel}${q.isLive ? ' (this term)' : ''}` })),
    ];
    const termValue = `${sessionConfig.report_term}|${sessionConfig.report_period}`;
    const changeTerm = (value: string) => {
        const [term, period] = value.split('|');
        if (term && period) void switchWorkingSessionInline(term, period);
    };
    const manySchools = new Set(teacherClasses.map((c) => c.school_id)).size > 1;
    const toRow = (s: any, away = false): LearnerRow => ({
        id: s.id,
        name: s.full_name || 'Unnamed',
        email: s.email || '',
        note: [
            s.grade_level || s.grade || 'No grade yet',
            away && (s.section_class || s.school_name),
            s._moved_to && `was in ${s.section_class}, now ${s._moved_to}`,
            reportedIds.has(s.id) && Number(s._term_drafts ?? 0) > 0 && 'also has a draft',
            !reportedIds.has(s.id) && hasDraft(s) && emptyWork[s.id] > 0 && (emptyWork[s.id] === 1 ? 'one class work box empty' : `${emptyWork[s.id]} class work boxes empty`),
        ].filter(Boolean).join(' · '),
        state: reportedIds.has(s.id) ? 'out' : hasDraft(s) ? 'draft' : 'none',
    });
    const boardLearners: any[] = hasChosenClass ? classRoster : filteredStudents;
    const boardIds = new Set(boardLearners.map((s) => s.id));
    const openFromBoard = (id: string) => {
        const at = filteredStudents.findIndex((s) => s.id === id);
        const learner = filteredStudents[at] ?? students.find((s) => s.id === id);
        if (learner) void selectStudent(learner, Math.max(0, at));
    };
    const classMeta = (id: string) => {
        const c: any = teacherClasses.find((row) => row.id === id);
        return Number(c?.confirmed_students ?? 0) || Number(c?.unconfirmed_students ?? 0);
    };
    const publishedIn = new Map<string, number>();
    const draftsIn = new Map<string, number>();
    for (const s of students) {
        const into = !s.class_id ? null : reportedIds.has(s.id) ? publishedIn : hasDraft(s) ? draftsIn : null;
        into?.set(s.class_id!, (into.get(s.class_id!) ?? 0) + 1);
    }
    const showWhole = async (on: boolean) => {
        if (!on && sheet.current && !(await sheet.current.save())) return;
        setQuickTableOpen(on);
    };
    const chooseCourse = (c: Course) => {
        const programId = c.program_id || sessionProgramId || '';
        if (programId) setSessionProgramId(programId);
        setSessionConfig((s) => ({
            ...s,
            instructor_name: teacherForReport({ office: isAdmin, ownName: profile?.full_name, already: s.instructor_name, cls: teacherClasses.find((row) => row.id === s.class_id) }),
            school_section: s.school_section || 'school',
            course_id: c.id,
            course_name: c.title || '',
            learning_milestones: getMilestoneSuggestions(c.title || '').slice(0, 2),
        }));
    };
    const programmeCourses = coursesForProgramme(courses, sessionProgramId);
    const courseQuestion = sessionConfig.course_id || !courses.length ? null : (
        <div className="space-y-3">
            <p className="font-semibold">Which course is this class doing?</p>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                {(programmeCourses.length > 0 ? programmeCourses : courses).map((c) => (
                    <li key={c.id}><button type="button" onClick={() => chooseCourse(c)} className="min-h-12 w-full px-4 py-2.5 text-left text-sm font-semibold hover:bg-muted">{c.title}</button></li>
                ))}
            </ul>
        </div>
    );

    const scoringMode = reportScoreAuthority === 'host_school' ? 'host_papers' as const : 'rillcod_weighted' as const;
    const printBroadsheet = async () => {
        const ids = classRoster.map((s: any) => s.id).filter(Boolean);
        const reportById: Record<string, any> = {};
        if (ids.length > 0) {
            let q = createClient()
                .from('student_progress_reports')
                .select('student_id, course_name, report_term, theory_score, practical_score, attendance_score, participation_score, overall_score, overall_grade, engagement_metrics, is_published, instructor_name, updated_at')
                .in('student_id', ids)
                .order('is_published', { ascending: false })
                .order('updated_at', { ascending: false });
            if (sessionConfig.report_term) q = q.eq('report_term', sessionConfig.report_term);
            if (sessionConfig.report_period) q = q.eq('report_period', sessionConfig.report_period);
            const { data: rows, error: readError } = await q;
            // A sheet with every mark missing looks like a class with no results.
            if (readError) { setError('The saved marks could not be read, so the sheet was not printed. Please try again.'); return; }
            // Marks of another course do not belong on this sheet.
            const course = sessionConfig.course_name.trim().toLowerCase();
            (rows ?? []).filter((r: any) => !course || !r.course_name?.trim() || r.course_name.trim().toLowerCase() === course)
                .sort((a: any, b: any) => Number(!a.course_name?.trim()) - Number(!b.course_name?.trim()))
                .forEach((r: any) => { if (!reportById[r.student_id]) reportById[r.student_id] = r; });
        }
        printClassMasterBroadsheet({
            students: classRoster.map((s: any) => ({
                id: s.id,
                full_name: s.full_name || 'Student',
                student_grade: s.grade || s.grade_level || reportById[s.id]?.student_grade || null,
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
            scoringMode,
        });
    };
    const printEmptySheet = () => printBlankClassMarkSheet({
        students: classRoster.map((s: any) => ({ id: s.id, full_name: s.full_name || 'Student', grade: s.grade, section_class: s.section_class })),
        className: sessionConfig.section_class,
        courseName: sessionConfig.course_name,
        schoolName: sessionConfig.school_name,
        term: sessionConfig.report_term,
        academicYear: sessionConfig.report_period,
        instructorName: sessionConfig.instructor_name,
        scoringMode,
        paperScheme: {
            scope: hostPaperScope,
            firstTestMax: studentStats.hostPapers.first_test?.max ?? paperMaxOverrides.first_test ?? (hostPaperScope === 'one_test_exam' ? 30 : 20),
            secondTestMax: studentStats.hostPapers.second_test?.max ?? paperMaxOverrides.second_test ?? 20,
            examMax: studentStats.hostPapers.examination?.max ?? paperMaxOverrides.examination ?? (hostPaperScope === 'exam_only' ? 100 : hostPaperScope === 'one_test_exam' ? 70 : 60),
        },
    });
    const readMarksFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            const text = file.name.toLowerCase().endsWith('.pdf') ? await extractPdfText(file) : await file.text();
            const matched = parseMarkSheetTextForRoster(text, classRoster.map((s: any) => ({ id: s.id, full_name: s.full_name || '' })));
            if (!matched.length) { setError('No learner of this class was found in that file.'); return; }
            setImportedClassEntries(matched);
            setQuickTableOpen(true);
            setSuccessMsg(`Marks for ${matched.length} ${matched.length === 1 ? 'learner' : 'learners'} are on the sheet. Check them, then save.`);
        } catch (err: any) {
            setError(err?.message || 'That file could not be read.');
        }
    };

    /** Fills only what is empty, from papers, exercise books and registers already recorded. */
    const fillFromMarkedWork = () => guardAutomaticScoreEdit(() => {
        const papers: HostPaperMarks = { ...studentStats.hostPapers };
        const rounded = (percent: number, max: number) => markFromEarned(Math.round((percent * max) / 100), max);
        const asked = (kind: HostAssessmentKind) => visibleHostPaperKinds.includes(kind);
        if (asked('first_test') && !papers.first_test && studentStats.evalScore > 0) papers.first_test = rounded(studentStats.evalScore, paperMaxOverrides.first_test ?? SUGGESTED_HOST_PAPER_MAX.first_test);
        if (asked('examination') && !papers.examination && studentStats.cbtScore > 0) papers.examination = rounded(studentStats.cbtScore, paperMaxOverrides.examination ?? SUGGESTED_HOST_PAPER_MAX.examination);
        const paperAdded = papers.first_test !== studentStats.hostPapers.first_test || papers.examination !== studentStats.hostPapers.examination;
        if (paperAdded) {
            const total = hostSchoolTotal(papers);
            setStudentStats((prev) => ({
                ...prev,
                hostPapers: papers,
                firstTest: papers.first_test?.percent ?? null,
                secondTest: papers.second_test?.percent ?? null,
                examination: papers.examination?.percent ?? null,
                hostTotal: total?.percent ?? null,
                hostTotalMark: total,
            }));
        }
        const next = { ...form };
        const fill = (key: 'theory_score' | 'assessment_score' | 'classwork_score' | 'attendance_score' | 'participation_score', value: number | null) => {
            if (value !== null && isUnsetScore(next[key])) next[key] = String(value);
        };
        if (reportScoreAuthority !== 'host_school') {
            fill('theory_score', smartExamScore);
            fill('assessment_score', combinedTestAvg);
        }
        fill('classwork_score', studentStats.assignmentAvg > 0 ? studentStats.assignmentAvg : null);
        fill('attendance_score', studentStats.totalAssignments > 0 ? studentStats.assignmentPct : null);
        fill('participation_score', registerPercent);
        const words = habitWordsFromScores({
            classwork: parseOptionalScore(next.classwork_score),
            practical: parseOptionalScore(next.practical_score),
            homework: parseOptionalScore(next.attendance_score),
        }) as Partial<typeof form>;
        // Words the teacher chose are never replaced.
        for (const key of ['participation_grade', 'projects_grade', 'homework_grade'] as const) if (!next[key] && words[key]) next[key] = words[key]!;
        const added = paperAdded || JSON.stringify(next) !== JSON.stringify(form);
        if (added) { setForm(next); setIsDirty(true); }
        setSuccessMsg(added ? 'Filled the empty boxes. Your own marks were not changed.' : 'Nothing new to fill. No other marked work was found for this term.');
    });

    const setHabit = (key: 'classwork_score' | 'practical_score' | 'attendance_score' | 'participation_score', typed: string, word?: 'participation_grade' | 'projects_grade' | 'homework_grade') => {
        const value = typed === '' ? '' : String(Math.min(100, Number(typed)));
        guardAutomaticScoreEdit(() => {
            setForm((f) => ({ ...f, [key]: value, ...(word ? { [word]: value === '' ? '' : habitWordChoices(word, Number(value))[0] ?? f[word] } : {}) }));
            setIsDirty(true);
        }, key);
    };
    const habitRow = (
        key: 'classwork_score' | 'practical_score' | 'attendance_score' | 'participation_score',
        label: string,
        record: string | null,
        word?: 'participation_grade' | 'projects_grade' | 'homework_grade',
        picks: string[] = [],
        marked: number | null = null,
    ): HabitRow => {
        const value = isUnsetScore(form[key]) ? '' : String(Math.round(Number(form[key])));
        return {
            key, label, record, value, quick: Boolean(word), optional: key === 'attendance_score' && studentStats.totalAssignments === 0,
            onValue: (typed) => setHabit(key, typed, word),
            marked: marked !== null && String(marked) !== value ? String(marked) : null,
            ...(word ? {
                word: String(form[word] ?? ''),
                words: [...new Set([...(value === '' ? [] : habitWordChoices(word, Number(value))), ...picks])],
                onWord: (text: string) => { setForm((f) => ({ ...f, [word]: text })); setIsDirty(true); },
            } : {}),
        };
    };
    const habitRows = [
        habitRow('classwork_score', 'Exercises in class', studentStats.assignmentAvg > 0 ? `Marked work: ${studentStats.assignmentAvg}%` : null, 'participation_grade', CLASSWORK_PICKS, studentStats.assignmentAvg > 0 ? studentStats.assignmentAvg : null),
        habitRow('practical_score', 'Practical and projects', studentStats.projectsFrom, 'projects_grade', PROJECTS_PICKS, studentStats.projectsMark),
        habitRow('attendance_score', 'Homework', studentStats.totalAssignments > 0 ? `${studentStats.assignments} of ${studentStats.totalAssignments} handed in` : 'No homework set this term', 'homework_grade', HOMEWORK_PICKS, studentStats.totalAssignments > 0 ? studentStats.assignmentPct : null),
        habitRow('participation_score', 'Attendance', registerPercent !== null ? `Present for ${studentStats.attendance} of ${studentStats.totalSessions} lessons` : 'No register taken this term', undefined, [], registerPercent),
    ];
    const paperRows: PaperRow[] = hostPaperRows.map((row) => {
        const max = row.mark?.max ?? paperMaxOverrides[row.kind] ?? row.suggestedMax;
        return {
            key: row.kind,
            label: hostPaperRows.length === 2 && row.kind !== 'examination' ? 'Test' : row.label,
            earned: row.mark ? String(row.mark.earned) : '',
            max,
            onEarned: (typed) => updateInlineHostPaper(row.kind, typed, max),
            onMax: (next) => {
                setPaperMaxOverrides((prev) => ({ ...prev, [row.kind]: next }));
                if (row.mark) updateInlineHostPaper(row.kind, String(row.mark.earned), next);
            },
        };
    });
    const splitChoices = HOST_PAPER_SCALE_PRESETS.map((preset) => {
        const scope = preset.papers.length === 3 ? 'three_papers' as const : preset.papers.length === 2 ? 'one_test_exam' as const : 'exam_only' as const;
        const maxOf = (kind: HostAssessmentKind) => paperRows.find((row) => row.key === kind)?.max;
        return {
            id: preset.id,
            label: preset.label.replace(' CA', ' tests').replace(' Exam', ' exam').replace(/^Exam 100$/, 'Exam only'),
            on: preset.papers.length === paperRows.length && preset.papers.every((kind) => maxOf(kind) === preset.maxByKind[kind]),
            onPick: () => {
                const split = splitFromPreset(preset);
                setHostPaperScope(scope);
                setPaperMaxOverrides(preset.maxByKind);
                rememberSplit({ classId: sessionConfig.class_id, schoolId: sessionConfig.school_id }, split);
                setStudentStats((prev) => {
                    const papers = convertPapers(prev.hostPapers, split);
                    const total = hostSchoolTotal(papers, preset.papers);
                    return {
                        ...prev,
                        hostPapers: papers,
                        firstTest: papers.first_test?.percent ?? null,
                        secondTest: papers.second_test?.percent ?? null,
                        examination: papers.examination?.percent ?? null,
                        hostTotal: total?.percent ?? null,
                        hostTotalMark: total,
                    };
                });
                setIsDirty(true);
            },
        };
    });
    const totalWords = filledScoresCount === 0 || !previewShowsScores ? null
        : useActualPaperBoard && effectiveHostTotalMark ? formatHostTotalWithPercent(effectiveHostTotalMark) : `${overallScore}%`;

    // Words for one tap: first what the marks show, then what only the teacher has seen.
    const points = filledScoresCount === 0 ? null : teacherPoints(remarkFacts);
    const commentBoxes: CommentBox[] = !selectedStudent ? [] : (['key_strengths', 'areas_for_growth'] as const).map((field) => {
        const side = field === 'key_strengths' ? 'strength' : 'growth';
        const value = String(form[field] || '');
        const written = points ? [...new Set([0, 1, 2, 3].map((variant) => readyWords(variant)[field]))].slice(0, 3) : [];
        return {
            key: field,
            label: field === 'key_strengths' ? 'Key Strengths' : 'Areas for Growth',
            about: field === 'key_strengths' ? 'Tell the family what went well' : 'One need, and how home can help',
            hint: field === 'key_strengths' ? 'One real example is best.' : 'What should this learner practise, and how?',
            value,
            onValue: (text: string) => { setForm(f => ({ ...f, [field]: text })); setIsDirty(true); },
            onWrite: () => void handleAIGenerate(field),
            quick: (points?.fromMarks ?? []).filter((point) => point.side === side),
            seen: (points?.seen ?? []).filter((point) => point.side === side),
            ideas: written,
            // A full suggestion takes the place of the words, and Undo brings them back.
            onIdea: (text: string) => replaceComments({ [field]: text }, 'a suggestion'),
            onClear: () => replaceComments({ [field]: '' }, 'an empty box'),
            // A tap adds the sentence, a second tap takes that same sentence out. Typed words are never dropped.
            onQuick: (text: string) => {
                setForm(f => {
                    const now = String(f[field] || '');
                    const next = now.includes(text) ? now.replace(text, ' ').replace(/ {2,}/g, ' ').trim() : addCommentSentence(now, text).slice(0, REPORT_COMMENT_MAX);
                    return { ...f, [field]: next };
                });
                setIsDirty(true);
            },
        };
    });
    // Ready-made words that fit the marks, at once and with no internet writer.
    const writeQuickComments = () => {
        // A second tap gives another wording.
        const now = latestForm.current ?? form;
        const at = [0, 1, 2, 3].findIndex((variant) => readyWords(variant).key_strengths === now.key_strengths && readyWords(variant).areas_for_growth === now.areas_for_growth);
        replaceComments(readyWords((at + 1) % 4), 'the quick comments');
    };
    const backLabel = fromPrepare ? 'Prepare results' : fromResults ? 'Results' : sessionConfig.section_class || 'Class list';
    const detailsMissing = !sessionConfig.instructor_name.trim() || !sessionConfig.report_date || !sessionConfig.course_id
        || !form.student_name.trim() || !(form.section_class || sessionConfig.section_class);
    // The next learner still to do. Someone already published is only passed when looking through results.
    const nextLearnerAt = nextLearner(reportIsPublished);
    // Learners the class list leaves out because nobody has said they are back this session.
    const notConfirmed = allClassRoster.length - classRoster.length;

    // Not asked again once this class has results in the term, or when a saved report is open.
    const termAsk = whichTermAsk();
    const askTermKey = `rillcod_term_sure|${termValue}|${sessionConfig.class_id || sessionConfig.section_class || ''}`;
    const askTerm = termAsk && sessionDone && !loading && !existingReport?.id && isSchoolSection(sessionConfig.school_section)
        && sessionsEqual(termAsk.live, sessionConfig) && !termSure.has(askTermKey)
        && !boardLearners.some((s) => reportedIds.has(s.id) || draftedIds.has(s.id));

    const notices = (
        <>
            {sessionDone && notConfirmed > 0 && sessionConfig.class_id && (
                <p className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 text-sm">
                    <span className="py-2.5">{notConfirmed === 1 ? 'One learner from last session is' : `${notConfirmed} learners from last session are`} not in this list yet.</span>
                    <Link href={`/dashboard/classes/${sessionConfig.class_id}?operation=roster`} className={LINK}>Say who is back</Link>
                </p>
            )}
            {storageWarning && <Notice onClose={() => setStorageWarning(null)} closeLabel="Dismiss browser storage warning">{storageWarning}</Notice>}
            {error && !selectedStudent && <Notice bad onClose={() => setError('')} closeLabel="Dismiss report writer error">{error}</Notice>}
            {success && !selectedStudent && <p role="status" className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{success}</p>}
        </>
    );
    const findOld = <button type="button" onClick={() => setFinderOpen(true)} className={SOFT}>Find old report</button>;

    return (
        <div className="min-h-screen min-w-0 overflow-x-clip bg-background text-foreground">
            {finderOpen && (
                <SavedReportFinder
                    onClose={closeFinder}
                    onOpen={(record) => void openSavedReportDirectly(record as Partial<StudentReport>)}
                    learners={students as any}
                    onOpenLearner={(learnerId) => { const s = students.find((x) => x.id === learnerId); if (s) void openStudentDirectly(s); }}
                />
            )}
            <div className="mx-auto max-w-7xl space-y-4 px-2 py-3 sm:px-4 sm:py-5">

                {/* 1. Whose results? */}
                {!sessionDone && (
                    <ClassPicker
                        classes={teacherClasses.map((c) => ({
                            id: c.id,
                            name: c.name,
                            course: resolveClassCourseInherited(c, courses)?.title ?? '',
                            school: schools.find((school) => school.id === c.school_id)?.name ?? '',
                            teacher: isAdmin ? classTeacherName(c) || 'No teacher yet' : undefined,
                            drafts: draftsIn.get(c.id) ?? 0,
                            learners: classMeta(c.id),
                            published: publishedIn.get(c.id) ?? 0,
                        }))}
                        people={students.map((s) => toRow(s, true))}
                        onPerson={(id) => { const s = students.find((x) => x.id === id); if (s) void openStudentDirectly(s); }}
                        terms={termChoices}
                        term={termValue}
                        onTerm={changeTerm}
                        onPick={(id) => void openClass(id)}
                        past={isPastBuilderSession ? pastTermClassPicker : undefined}
                    >
                        {notices}
                        <div className="flex flex-wrap gap-2">{findOld}</div>
                        {recentReports.length > 0 && !prefStudentId && !prefReportId && (
                            <Fold title="Reports you worked on last">
                                <ul className="divide-y divide-border">
                                    {recentReports.map((report) => (
                                        <li key={report.id}>
                                            <button type="button" onClick={() => void openSavedReportDirectly(report)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left hover:bg-muted">
                                                <span className="min-w-0">
                                                    <span className="block break-words font-semibold">{report.student_name || 'Learner'}</span>
                                                    <span className="block break-words text-sm text-muted-foreground">{[report.section_class, report.report_term, report.report_period].filter(Boolean).join(' · ')}</span>
                                                </span>
                                                <span className="shrink-0 text-sm font-semibold text-primary">{report.is_published ? 'Published' : 'Open draft'}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </Fold>
                        )}
                        <Fold title="A short course with no class">
                            <Field label="School">
                                <ReportSchoolPicker schools={schools} value={sessionConfig.school_id} selectedName={sessionConfig.school_name}
                                    onChange={school => {
                                        if (school.id === sessionConfig.school_id) return;
                                        setClassFilter('');
                                        setSessionProgramId('');
                                        setSessionConfig(s => ({ ...s, school_name: school.name, school_id: school.id, class_id: '', term_id: '', section_class: '', course_id: '', course_name: '', current_module: '', next_module: '', learning_milestones: [] }));
                                    }}
                                />
                            </Field>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <ProgramCourseFields programs={programs} courses={courses} programId={sessionProgramId} setProgramId={setSessionProgramId} courseId={sessionConfig.course_id} set={setSessionConfig} />
                                <DurationField value={sessionConfig.course_duration} set={setSessionConfig} placeholder alsoSetTerm />
                            </div>
                            <button type="button" disabled={!sessionConfig.course_duration || !sessionConfig.course_id} onClick={startShortCourse} className={MAIN}>Choose learners</button>
                        </Fold>
                    </ClassPicker>
                )}

                {/* 2. The class */}
                {sessionDone && !selectedStudent && !openingStudentName && (
                    <ClassBoard
                        name={sessionConfig.section_class || 'Short course'}
                        course={[sessionConfig.course_name, manySchools && sessionConfig.school_name].filter(Boolean).join(' · ')}
                        terms={termChoices}
                        term={termValue}
                        onTerm={changeTerm}
                        onBack={() => void leaveClass()}
                        classes={isPastBuilderSession ? [] : teacherClasses.map((c) => ({ id: c.id, name: c.name }))}
                        classId={sessionConfig.class_id || ''}
                        onClass={(id) => void openClass(id)}
                        rows={boardLearners.map((s) => toRow(s))}
                        others={students.filter((s) => !boardIds.has(s.id)).map((s) => toRow(s, true))}
                        onOpen={openFromBoard}
                        onOpenOther={(id) => { const s = students.find((x) => x.id === id); if (s) void openStudentDirectly(s); }}
                        ask={courseQuestion}
                        notices={notices}
                        whole={quickTableOpen && hasChosenClass}
                        onWhole={hasChosenClass ? (on) => void showWhole(on) : null}
                        parentsHref={sessionConfig.class_id && sessionConfig.report_term && sessionConfig.report_period ? classParentsHref(sessionConfig.class_id) : null}
                        empty={isPastBuilderSession ? pastTermClassPicker : sessionConfig.class_id
                            ? <Link href={`/dashboard/classes/${sessionConfig.class_id}?operation=roster`} className={LINK}>Add learners</Link> : null}
                        sheet={quickTableOpen && hasChosenClass && classRoster.length > 0 ? (
                            <QuickClassScoreTable
                                saveRef={sheet}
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
                                onOpenStudent={(stu) => openFromBoard(stu.id)}
                                onBatchSaved={({ publishedIds, draftedIds: newDraftIds, message, emptyWork: stillEmpty }) => {
                                    setEmptyWork((now) => ({ ...now, ...stillEmpty }));
                                    setReportedIds((prev) => new Set([...prev, ...publishedIds]));
                                    setDraftedIds((prev) => new Set([...[...prev].filter((id) => !publishedIds.includes(id)), ...newDraftIds]));
                                    shelf.clear();
                                    setSuccessMsg(message);
                                }}
                            />
                        ) : null}
                    >
                        <Fold title="Topics, payment notice and teacher for this class" note={printedNote(sessionConfig.current_module, sessionConfig.next_module, sessionConfig.show_payment_notice)}>{reportDetails}</Fold>
                        <Fold title="Sheets, old reports and heading">
                            <div className="flex flex-wrap gap-2">
                                {classRoster.length > 0 && <>
                                    <button type="button" onClick={() => void printBroadsheet()} className={QUIET}>Print all marks</button>
                                    <button type="button" onClick={printEmptySheet} className={QUIET}>Print an empty mark sheet</button>
                                    <label className={`${QUIET} cursor-pointer focus-within:ring-2 focus-within:ring-primary`}>
                                        Read marks from a file
                                        <input type="file" aria-label="Read marks from a PDF or text file" accept=".pdf,.txt,application/pdf,text/plain" className="sr-only" onChange={(e) => void readMarksFile(e)} />
                                    </label>
                                </>}
                                {findOld}
                                <button type="button" onClick={() => setShowSettings(true)} className={QUIET}>Report heading and logo</button>
                            </div>
                        </Fold>
                    </ClassBoard>
                )}

                {/* 3. The learner */}
                {openingStudentName && (
                    <div role="status" aria-live="polite" className="rounded-2xl border border-border bg-card p-6 text-center font-semibold">
                        Opening {openingStudentName}’s report…
                    </div>
                )}
                {sessionDone && selectedStudent && !openingStudentName && (
                    <SwipeArea className="space-y-4 pb-36 md:pb-0" onPrevious={learnerAt > 0 ? () => void goToLearner(learnerAt - 1) : null} onNext={learnerAt >= 0 && learnerAt < activeNavList.length - 1 ? () => void goToLearner(learnerAt + 1) : null}>
                        <LearnerTop
                            name={form.student_name || selectedStudent.full_name || 'Learner'}
                            grade={profileGrade || (selectedStudent as any).grade_level || ''}
                            score={totalWords ? `${overallScore}% ${waecCode}` : null}
                            saving={saving || publishing}
                            dirty={isDirty}
                            published={reportIsPublished}
                            started={Boolean(existingReport?.id)}
                            onPreview={showReport}
                        />
                        {reportIsPublished && (
                            <div className="flex flex-col gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                                <p className="text-sm font-semibold">Families can see this result. Take it back first if something must change.</p>
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={unlockingPublished} onClick={() => void unlockPublishedReportInline()} className={QUIET}>{unlockingPublished ? 'Taking it back…' : 'Take back and change'}</button>
                                    <button type="button" onClick={() => setShowPreview(true)} className={QUIET}>Print or share</button>
                                </div>
                            </div>
                        )}
                        {cleared?.studentId === selectedStudent.id && !reportIsPublished && (
                            <p role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 text-sm">
                                <span className="py-2.5">This result is empty now. Start again, or bring the old marks and words back.</span>
                                <button type="button" onClick={bringBack} className={LINK}>Undo</button>
                            </p>
                        )}
                        {courseSyncNotice && <Notice onClose={() => setCourseSyncNotice(null)} closeLabel="Close this note">{courseSyncNotice}</Notice>}
                        {duplicateWarning === 'cross-session' && <Notice onClose={() => setDuplicateWarning(null)} closeLabel="Close this note">The last report of this learner is for another course: {duplicateDetail}.</Notice>}

                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] xl:items-start">
                            <div className="min-w-0 space-y-4">
                                {fetchingStats ? (
                                    <p role="status" className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">Getting the marked work…</p>
                                ) : (
                                    <LearnerMarks
                                        papers={paperRows}
                                        habits={habitRows}
                                        total={totalWords}
                                        verdict={totalWords ? `${waecCode} · ${overallScore >= 75 ? 'Excellent result' : overallScore >= 60 ? 'Good result' : overallScore >= 50 ? 'Fair result' : 'Needs support'}` : null}
                                        splits={splitChoices}
                                        onFill={fillFromMarkedWork}
                                        disabled={reportIsPublished || publishing}
                                        notices={<>
                                            {studentStats.pendingCbt > 0 && (
                                                <p className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-muted px-3 text-sm">
                                                    <span className="py-2">{studentStats.pendingCbt === 1 ? 'One exam paper is' : `${studentStats.pendingCbt} exam papers are`} not fully marked yet.</span>
                                                    <Link href={studentStats.pendingCbtExamId && studentStats.pendingCbtSessionId ? `/dashboard/cbt/${studentStats.pendingCbtExamId}/sessions/${studentStats.pendingCbtSessionId}/grade` : '/dashboard/grades'} className={LINK}>Mark it</Link>
                                                </p>
                                            )}
                                            {olderStyleAsPapers && (
                                                <div className="space-y-1 rounded-xl bg-muted px-3 py-2 text-sm">
                                                    <p>
                                                        This draft has no test and exam marks. As marks it is {olderStyleAsPapers.kinds.map((kind) => `${kind === 'examination' ? 'exam' : 'tests'} ${formatHostMark(olderStyleAsPapers.papers[kind])}`).join(' and ')}.
                                                        {olderStyleAsPapers.total && olderStyleAsPapers.total.percent !== overallScore ? ` The total changes from ${overallScore} to ${olderStyleAsPapers.total.percent}, because only tests and exam count.` : ''}
                                                    </p>
                                                    <button type="button" onClick={moveToTestAndExam} className={LINK}>Use test and exam marks</button>
                                                </div>
                                            )}
                                        </>}
                                    />
                                )}
                                <LearnerComments
                                    boxes={commentBoxes}
                                    limit={REPORT_COMMENT_LIMIT}
                                    max={REPORT_COMMENT_MAX}
                                    writing={generatingAll || !!generating}
                                    canWrite={filledScoresCount > 0}
                                    onWrite={() => void handleGenerateAll()}
                                    onQuickComments={writeQuickComments}
                                    undoWords={commentUndo ? `Your earlier words were replaced by ${commentUndo.what}.` : null}
                                    undo={commentUndo && commentUndo.studentId === selectedStudent.id ? () => {
                                        const { key_strengths, areas_for_growth } = commentUndo;
                                        setForm((f) => ({ ...f, key_strengths, areas_for_growth }));
                                        setCommentUndo(null);
                                        setIsDirty(true);
                                    } : null}
                                    disabled={reportIsPublished || publishing}
                                />
                                <Fold title={`Earlier reports${studentHistoryReports.length ? ` (${studentHistoryReports.length})` : ''}`}>
                                    {loadingHistory ? <p className="text-sm text-muted-foreground">Loading…</p>
                                        : historyFailed ? <p className="text-sm">The earlier reports could not be loaded. Close this learner and open them again.</p>
                                            : studentHistoryReports.length === 0 ? <p className="text-sm text-muted-foreground">No earlier reports for this learner yet.</p>
                                                : (
                                                    <ul className="divide-y divide-border">
                                                        {studentHistoryReports.map((report) => {
                                                            const open = report.id === existingReport?.id;
                                                            const score = report.overall_score != null ? `${Math.round(Number(report.overall_score))}%` : null;
                                                            return (
                                                                <li key={report.id} className="space-y-1 py-3">
                                                                    <p className="font-semibold">{[report.report_term, report.report_period].filter(Boolean).join(' ') || 'No term'}{open ? ' (open now)' : ''}</p>
                                                                    <p className="text-sm text-muted-foreground">{[report.course_name || report.section_class, score, report.is_published ? 'Published' : 'Draft'].filter(Boolean).join(' · ')}</p>
                                                                    <p className="flex flex-wrap gap-x-5">
                                                                        <button type="button" onClick={() => setViewingHistoryReport(report)} className={LINK}>Look</button>
                                                                        {!open && report.student_id && (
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
                                                                                onClick={(e) => { e.preventDefault(); void openSavedReportDirectly(report); }}
                                                                                className={LINK}
                                                                            >
                                                                                {report.is_published ? 'Open' : 'Open draft'}
                                                                            </Link>
                                                                        )}
                                                                        {!open && !reportIsPublished && (report.key_strengths || report.areas_for_growth) && (
                                                                            <button type="button" onClick={() => reusePastReportRemarks(report)} className={LINK}>Use its comments</button>
                                                                        )}
                                                                    </p>
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                )}
                                </Fold>
                                {!reportIsPublished && !fetchingStats && (filledScoresCount > 0 || form.key_strengths || form.areas_for_growth) && (
                                    <button type="button" disabled={saving || publishing} onClick={startAgain} className={`${QUIET} max-sm:w-full`}>Clear and start again</button>
                                )}
                                {!reportIsPublished && (
                                    <Fold title="Topics and payment notice" note={printedNote(form.student_current_module || sessionConfig.current_module, form.student_next_module || sessionConfig.next_module, form.show_payment_notice)}>
                                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                <Field label="Topic just finished">
                                                    <input aria-label="Topic just finished" list="learner-topic" value={form.student_current_module || sessionConfig.current_module} onChange={e => {
                                                        const topic = e.target.value;
                                                        const plan = getSuggestionsForCourse();
                                                        const after = plan.next[plan.modules.indexOf(topic)] || '';
                                                        setForm(f => ({ ...f, student_current_module: topic, ...(after && !f.student_next_module ? { student_next_module: after } : {}) }));
                                                    }} className={BOX} />
                                                    <datalist id="learner-topic">{getSuggestionsForCourse().modules.map(m => <option key={m} value={m} />)}</datalist>
                                                </Field>
                                                <Field label="Next topic">
                                                    <input aria-label="Next topic" list="learner-next-topic" value={form.student_next_module || sessionConfig.next_module} onChange={e => setForm(f => ({ ...f, student_next_module: e.target.value }))} className={BOX} />
                                                    <datalist id="learner-next-topic">{getSuggestionsForCourse().next.map(m => <option key={m} value={m} />)}</datalist>
                                                </Field>
                                                {(sessionConfig.fee_label || sessionConfig.fee_amount) && (
                                                    <Field label={sessionConfig.fee_label || 'Fee'}>
                                                        <select aria-label="Fee paid" value={form.fee_status} onChange={e => setForm(f => ({ ...f, fee_status: e.target.value as any }))} className={BOX}>
                                                            <option value="">Not said</option><option value="paid">Paid</option><option value="outstanding">Not paid</option><option value="partial">Part paid</option><option value="sponsored">Sponsored</option><option value="waived">Free</option>
                                                        </select>
                                                    </Field>
                                                )}
                                        </div>
                                        <label className="flex min-h-11 items-center gap-3 text-sm">
                                            <input type="checkbox" className="h-5 w-5 accent-primary" checked={form.show_payment_notice} onChange={e => setForm(f => ({ ...f, show_payment_notice: e.target.checked }))} />
                                            Print bank details on this report
                                        </label>
                                    </Fold>
                                )}
                                {!reportIsPublished && (
                                    <Fold title="Name, photo and what is printed" open={detailsMissing}>
                                        <div className="flex flex-col gap-4 sm:flex-row">
                                            <label className="block w-28 shrink-0 cursor-pointer space-y-1 text-center text-sm font-semibold text-primary focus-within:ring-2 focus-within:ring-primary">
                                                <span className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-xl border border-border bg-background text-muted-foreground">
                                                    {uploading ? 'Sending…' : form.photo_url ? <img src={form.photo_url} className="h-full w-full object-cover" alt="" /> : 'No photo'}
                                                </span>
                                                {form.photo_url ? 'Change photo' : 'Add photo'}
                                                <input type="file" aria-label="Learner photo" className="sr-only" accept="image/*" onChange={handlePhotoUpload} />
                                            </label>
                                            <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                                                <Field label="Full name"><input aria-label="Full name" value={form.student_name} onChange={e => setForm(f => ({ ...f, student_name: e.target.value }))} className={BOX} /></Field>
                                                <Field label="Grade">
                                                    <select aria-label="Grade" value={profileGrade} onChange={e => setProfileGrade(e.target.value)} className={BOX}>
                                                        <option value="">Choose</option>
                                                        {[...new Set([...(profileGrade ? [profileGrade] : []), ...SINGLE_GRADES])].map(g => <option key={g} value={g}>{g}</option>)}
                                                    </select>
                                                </Field>
                                                <button type="button" onClick={saveStudentProfile} disabled={savingProfile} className={`${QUIET} sm:col-span-2 sm:justify-self-start`}>{savingProfile ? 'Saving…' : 'Save name and grade everywhere'}</button>
                                                <Field label="Class on the report">
                                                    <select aria-label="Class on the report" value={form.section_class} onChange={e => setForm(f => ({ ...f, section_class: e.target.value }))} className={BOX}>
                                                        <option value="">Choose</option>
                                                        {[...new Set([...(form.section_class ? [form.section_class] : []), ...distinctClasses])].map(c => <option key={c} value={c}>{c}</option>)}
                                                    </select>
                                                </Field>
                                                <Field label="Boy or girl">
                                                    <select aria-label="Boy or girl" value={form.gender} onChange={e => setForm(f => ({ ...f, gender: e.target.value as '' | 'male' | 'female' }))} className={BOX}>
                                                        <option value="">Not said</option><option value="male">Boy</option><option value="female">Girl</option>
                                                    </select>
                                                </Field>
                                                <Field label="Level">
                                                    <select aria-label="Level" value={form.proficiency_level} onChange={e => setForm(f => ({ ...f, proficiency_level: e.target.value }))} className={BOX}>
                                                        {([['beginner', 'Beginner'], ['intermediate', 'Middle'], ['advanced', 'Advanced']] as const).map(([value, label]) => (
                                                            <option key={value} value={value}>{label}{filledScoresCount > 0 && value === (overallScore >= 80 ? 'advanced' : overallScore >= 50 ? 'intermediate' : 'beginner') ? ' (fits this total)' : ''}</option>
                                                        ))}
                                                    </select>
                                                </Field>
                                            </div>
                                        </div>
                                        <div className="space-y-4 border-t border-border pt-4">
                                            <h3 className="font-semibold">Printed on every report of this class</h3>
                                            {reportDetails}
                                        </div>
                                        {existingReport?.id && <div className="border-t border-border pt-2">{moveTerm}</div>}
                                    </Fold>
                                )}
                                {reportIsPublished && existingReport?.id && <Fold title="Rarely needed">{moveTerm}</Fold>}
                            </div>

                            <aside id="learner-report" aria-label="The report as it will print" className="min-w-0 scroll-mt-40 md:scroll-mt-24 space-y-2 xl:sticky xl:top-32">
                                <h2 className="hidden font-semibold xl:block">The report</h2>
                                <button type="button" aria-expanded={reportOpen} aria-controls="learner-report-card" onClick={() => (reportOpen ? setReportOpen(false) : showReport())}
                                    className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-sm xl:hidden">
                                    <span><span className="block font-bold">Preview the report</span><span className="block text-sm text-muted-foreground">{reportOpen ? 'Tap to close.' : 'See the whole report, change its look, print or share.'}</span></span>
                                    <ChevronDownIcon aria-hidden="true" className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${reportOpen ? 'rotate-180' : ''}`} />
                                </button>
                                <div id="learner-report-card" className={`space-y-3 xl:block ${reportOpen ? '' : 'hidden'}`}>
                                    <div className="flex flex-wrap items-start gap-2">
                                        <ReportAppearanceControls template={reportStyle} style={modernTemplateId} onTemplateChange={setReportStyle} onStyleChange={setModernTemplateId}
                                            everyone={{ ...cardFormats, period: sessionConfig.report_period, term: sessionConfig.report_term, isAdmin }} />
                                        <div role="group" aria-label="Send or print this report" className="grid w-full grid-cols-4 gap-1.5 sm:flex sm:w-auto sm:gap-2">
                                            <button type="button" onClick={() => pdfRef.current && printElement(pdfRef.current)} className={`${QUIET} max-sm:px-1`}>Print</button>
                                            <button type="button" disabled={isGeneratingPdf} onClick={() => void downloadPDF()} className={`${QUIET} max-sm:px-1`}>{isGeneratingPdf ? 'Making…' : 'PDF'}</button>
                                            <button type="button" disabled={isSharingPdf || !form.student_name} onClick={() => void sharePDF()} className={`${QUIET} max-sm:px-1`}>{isSharingPdf ? 'Sending…' : 'Share'}</button>
                                            <button type="button" onClick={() => setShowPreview(true)} className={`${QUIET} max-sm:px-1`}>Full size</button>
                                        </div>
                                    </div>
                                    <div className="overflow-hidden rounded-2xl border border-border bg-muted p-1 sm:p-2 xl:max-h-[calc(100dvh-14rem)] xl:overflow-y-auto">
                                        {(roomForCard || reportOpen) && <ScaledReportCard report={deferredPreviewData} responsive>{learnerCard}</ScaledReportCard>}
                                    </div>
                                </div>
                            </aside>
                        </div>
                        <LearnerBar
                            name={[form.student_name || selectedStudent.full_name || 'Learner', profileGrade || (selectedStudent as any).grade_level].filter(Boolean).join(' · ')}
                            at={learnerAt}
                            list={activeNavList.map((s) => toRow(s))}
                            others={students.filter((s) => !activeNavList.some((row) => row.id === s.id)).map((s) => toRow(s, true))}
                            onOther={(id) => { const s = students.find((x) => x.id === id); if (s) void openStudentDirectly(s); }}
                            back={backLabel}
                            onBack={() => void returnToRoster()}
                            onJump={(at) => void goToLearner(at)}
                            issue={fetchingStats ? 'the marks are still loading.' : publishQualityIssues[0] ?? null}
                            writing={generatingAll || !!generating}
                            empty={paperRows.filter((row) => row.earned === '').map((row) => row.label)}
                            message={error ? { words: error, bad: true } : success ? { words: success, bad: false } : null}
                            last={nextLearnerAt < 0}
                            busy={saving || publishing}
                            publishing={publishing}
                            published={reportIsPublished}
                            onSave={() => void saveAndNext(false)}
                            onPublish={() => void saveAndNext(true)}
                        />
                    </SwipeArea>
                )}
            </div>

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
                                            className={INPUT} placeholder={brandContact.addressStreet} />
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
                            <ReportAppearanceControls template={reportStyle} style={modernTemplateId} onTemplateChange={setReportStyle} onStyleChange={setModernTemplateId}
                                    everyone={{ ...cardFormats, period: sessionConfig.report_period, term: sessionConfig.report_term, isAdmin }} />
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
                                    onClick={() => void sharePDF()}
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
                                    {learnerCard}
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
                                <ReportCardByFormat report={viewingHistoryReport as any} orgSettings={branding as any} template={reportStyle} style={modernTemplateId} locks={cardFormats.rows} />
                            </ScaledReportCard>
                        </div>
                    </div>
                </div>
            )}

            {selectedStudent ? <div id="pdf-print-target" aria-hidden="true" style={{ position: 'fixed', left: -9999, top: 0, width: '210mm', pointerEvents: 'none', zIndex: -1 }}>
                <div ref={pdfRef} data-theme="light" style={{ background: '#ffffff', color: '#111827', colorScheme: 'light' }}>
                    {learnerCard}
                </div>
            </div> : null}

            {termAsk && askTerm && (
                <WhichTerm
                    ask={termAsk}
                    name={sessionConfig.section_class || ''}
                    onBefore={() => changeTerm(`${termAsk.before.termLabel}|${termAsk.before.periodLabel}`)}
                    onLive={() => setTermSure((was) => new Set(was).add(askTermKey))}
                    onBack={() => void leaveClass()}
                />
            )}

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
