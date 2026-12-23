// @refresh reset
'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { compareReportsByPeriodDesc, liveAcademicSession, isStaleAcademicSession, academicYearOptions, ACADEMIC_TERM_OPTIONS, recentSelectableSessions } from '@/lib/reports/academic-period';
import { fetchJsonWithTimeout, withTimeout } from '@/lib/async-timeout';
import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { resultWord } from '@/lib/classes/class-list';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';
import { distinctClassNames, fetchTermStudents, reportFlags, sameClassName, sortTermReports, type TermStudent } from '@/lib/reports/term-students';
import { requiredReportRead } from '@/lib/reports/required-report-read';
import { selectSavedReport } from '@/lib/reports/select-saved-report';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
    PrinterIcon, AcademicCapIcon, MagnifyingGlassIcon,
    DocumentTextIcon, PencilSquareIcon,
    ArrowDownTrayIcon, ArrowLeftIcon, ArrowRightIcon, CheckIcon,
    TrashIcon, XMarkIcon, ClockIcon, UserGroupIcon
} from '@/lib/icons';

function WhatsAppIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
            <path d="M12 0C5.373 0 0 5.373 0 12c0 2.127.558 4.122 1.533 5.849L.057 23.852a.5.5 0 0 0 .611.611l6.003-1.476A11.952 11.952 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.89 0-3.663-.523-5.176-1.432l-.372-.22-3.849.946.964-3.849-.24-.381A9.953 9.953 0 0 1 2 12C2 6.478 6.478 2 12 2s10 4.478 10 10-4.478 10-10 10z"/>
        </svg>
    );
}



import { ReportCardByFormat } from '@/components/reports/ReportCardByFormat';
import { useReportCardFormats } from '@/hooks/useReportCardFormats';
import { cardFormatLock } from '@/lib/reports/card-format';
import { progressReportPublishIssues } from '@/lib/reports/publish-issues';
import { PublishedResultSummary } from '@/components/reports/PublishedResultSummary';
import { ReportAppearanceControls } from '@/components/reports/ReportAppearanceControls';
import { MoveReportTermModal } from '@/components/reports/MoveReportTermModal';
import { LearnerReportFlowStrip, learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { AutoFillStatusBanner, NoScoresYetNotice, ResultStatusBadges } from '@/components/reports/ResultStatusBadges';
import { ReportSessionContextBanner, SessionCalendarRollNotice } from '@/components/reports/ReportSessionContextBanner';
import { liveSessionLike, sessionFromReport, sessionLabel, sessionsMatch } from '@/lib/reports/session-scope';
import {
    resolveEffectiveReportClassName,
    resolveEffectiveReportGrade,
    resolveEffectiveReportSchoolName,
    shouldIncludeStudentInSessionResultsView,
} from '@/lib/reports/session-class-isolation';
import { getSessionBoundary, isStudentInCurrentSession } from '@/lib/academic/session-scope';
import { isTermlySchoolCalendar, canonicalizeEnrollmentType } from '@/lib/academic/enrollment-type';
import {
  rollRosterSessionIfStale,
} from '@/lib/reports/session-workflows';
import { automaticResultHasNoEvidence } from '@/lib/reports/score';
import { formatHostMark, formatHostTotalWithPercent, hostLearningEvidence, hostSchoolScoreboard } from '@/lib/academic/host-marks';
import { printClassMasterBroadsheet } from '@/lib/reports/office-printables';
import { buildSchoolTermReadiness } from '@/lib/reports/term-readiness';
import { AdminTermReadinessBoard } from '@/components/reports/AdminTermReadinessBoard';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { escapeHtml } from '@/lib/cbt/print-utils';
import { ScaledReportCard, generateReportPDF, shareReportCard } from '@/lib/pdf-utils';
import { Database } from '@/types/supabase';
import { cn } from '@/lib/utils';
import { brandContact } from '@/config/brand';

type StudentReport = Database['public']['Tables']['student_progress_reports']['Row'] & {
  template_id?: string | null;
  gender?: string | null;
};
type PortalUser = Database['public']['Tables']['portal_users']['Row'];
type OrgSettings = Database['public']['Tables']['report_settings']['Row'];

// WAEC tier groups shown in the distribution chart
const WAEC_TIERS = [
    { codes: ['A1'],         label: 'A1',    bar: 'from-emerald-500/80 to-emerald-400/40', text: 'text-emerald-600 dark:text-emerald-400' },
    { codes: ['B2', 'B3'],   label: 'B2/B3', bar: 'from-green-500/80   to-green-400/40',   text: 'text-green-600 dark:text-green-400'   },
    { codes: ['C4','C5','C6'],label: 'C',    bar: 'from-primary/80    to-primary/40',    text: 'text-primary'    },
    { codes: ['D7'],         label: 'D7',    bar: 'from-amber-500/80   to-amber-400/40',   text: 'text-amber-600 dark:text-amber-400'   },
    { codes: ['E8'],         label: 'E8',    bar: 'from-primary/80  to-primary/40',  text: 'text-primary'  },
    { codes: ['F9'],         label: 'F9',    bar: 'from-rose-500/80    to-rose-400/40',    text: 'text-rose-600 dark:text-rose-400'    },
];

const REPORT_TERMS = ACADEMIC_TERM_OPTIONS.filter((t) =>
    ['First Term', 'Second Term', 'Third Term', 'Annual'].includes(t),
);

function reportBuilderEditHref(
    studentId: string,
    report?: { id?: string | null; report_term?: string | null; report_period?: string | null; class_id?: string | null; school_id?: string | null } | null,
    period?: { year: string; term: string } | null,
    classId?: string | null,
    schoolId?: string | null,
) {
    const params = new URLSearchParams({ student: studentId, from: 'results' });
    if (report?.id) params.set('report', report.id);
    if (report?.report_term) params.set('report_term', report.report_term);
    else if (period?.term) params.set('report_term', period.term);
    if (report?.report_period) params.set('report_period', report.report_period);
    else if (period?.year) params.set('report_period', period.year);
    if (report?.class_id) params.set('class_id', report.class_id);
    else if (classId) params.set('class_id', classId);
    if (report?.school_id) params.set('school_id', report.school_id);
    else if (schoolId) params.set('school_id', schoolId);
    return `/dashboard/reports/builder?${params.toString()}`;
}

function GradeDistribution({ students, reportsMap }: { students: PortalUser[], reportsMap: Record<string, any> }) {
    // Count per WAEC tier
    const counts = WAEC_TIERS.map(() => 0);
    let noneCount = 0;

    students.forEach(s => {
        const grade: string | undefined = reportsMap[s.id]?.overall_grade;
        if (!grade) { noneCount++; return; }
        const g = grade.toUpperCase().trim();
        const idx = WAEC_TIERS.findIndex(t => t.codes.includes(g));
        if (idx >= 0) counts[idx]++;
        else {
            // Legacy single-letter grades (A→A1, B→B2, C→C4, D→D7, F→F9)
            const legacyMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, F: 5 };
            const ti = legacyMap[g[0]] ?? 5;
            counts[ti]++;
        }
    });

    const totalWithGrades = students.length - noneCount;
    const max = Math.max(...counts, 1);

    return (
        <div className="bg-card border border-border p-5 shadow-2xl overflow-hidden relative">
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-primary italic leading-none mb-4">
                WAEC Grade Distribution
            </p>

            {/* Bars row — fixed height so flex-col justify-end works */}
            <div className="flex items-end gap-1.5" style={{ height: '80px' }}>
                {WAEC_TIERS.map((tier, i) => {
                    const count = counts[i];
                    const h = max > 0 ? (count / max) * 100 : 0;
                    return (
                        <div key={tier.label} className="flex-1 h-full flex flex-col justify-end">
                            <div
                                className={`w-full rounded-t bg-gradient-to-t ${tier.bar} transition-all duration-700 ease-out`}
                                style={{ height: count > 0 ? `${Math.max(h, 5)}%` : '0%' }}
                            />
                        </div>
                    );
                })}
            </div>

            {/* Labels row */}
            <div className="flex gap-1.5 mt-1.5 mb-3">
                {WAEC_TIERS.map((tier, i) => (
                    <div key={tier.label} className="flex-1 text-center">
                        <span className={`block text-[9px] font-black ${tier.text}`}>{tier.label}</span>
                        <span className="block text-[9px] font-bold text-muted-foreground">{counts[i]}</span>
                    </div>
                ))}
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between">
                <span className="text-[9px] font-black text-muted-foreground uppercase tracking-[0.2em]">
                    {totalWithGrades} graded · {noneCount} pending
                </span>
            </div>
        </div>
    );
}

// ─── Inner component ───────────────────────────────────────────────────────────
function ResultsPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const prefStudentId = searchParams.get('student');
    const prefTerm = searchParams.get('term') || searchParams.get('report_term');
    const prefYear = searchParams.get('year') || searchParams.get('report_period') || searchParams.get('period');
    const prefReportId = searchParams.get('report') || searchParams.get('report_id');
    const prefCourseId = searchParams.get('course_id');
    const prefSchoolName = searchParams.get('school') || '';
    const prefSchoolId = searchParams.get('school_id') || '';
    const prefClassParam = searchParams.get('class_id') || searchParams.get('class') || '';
    const { profile, loading: authLoading } = useAuth();
    const urlStudentSyncRef = useRef<string | null>(prefStudentId);

    // ── Core data ──────────────────────────────────────────────────────────────
    const [students, setStudents] = useState<PortalUser[]>([]);
    const [reportsMap, setReportsMap] = useState<Record<string, any>>({});
    /** Every report each learner has in the chosen term. reportsMap holds only the main one. */
    const [termReportsMap, setTermReportsMap] = useState<Record<string, any[]>>({});
    const [termLoadError, setTermLoadError] = useState<string | null>(null);
    const [filterNotice, setFilterNotice] = useState<string | null>(null);
    const [unloadedGradeIds, setUnloadedGradeIds] = useState<Set<string>>(new Set());
    const [orgSettings, setOrgSettings] = useState<OrgSettings | null>(null);
    const [loading, setLoading] = useState(true);

    // ── Selection / view ───────────────────────────────────────────────────────
    const [selectedStudent, setSelectedStudent] = useState<PortalUser | null>(null);
    const [selectedReport, setSelectedReport] = useState<StudentReport | null>(null);
    const [refreshTick, setRefreshTick] = useState(0);
    // All of the selected student's reports (across terms / academic sessions) so the
    // viewer can switch between them — a 3rd-term report must not hide the 2nd-term one.
    const [reportHistory, setReportHistory] = useState<StudentReport[]>([]);
    const [loadingReport, setLoadingReport] = useState(false);
    const reportRequestVersion = useRef(0);
    const [reportLoadError, setReportLoadError] = useState<string | null>(null);
    const [emailHistoryRefresh, setEmailHistoryRefresh] = useState(0);
    // Students see the standard (official) report card by default; staff can switch
    const cardFormats = useReportCardFormats();
    const [template, setTemplate] = useState<'standard' | 'modern' | 'printable'>(
        profile?.role === 'student' ? 'standard' : 'modern'
    );
    const [modernTemplateId, setModernTemplateId] = useState<'industrial' | 'executive' | 'futuristic'>('industrial');

    // ── Filters ────────────────────────────────────────────────────────────────
    const [search, setSearch] = useState('');
    const [filterSchool, setFilterSchool] = useState(prefSchoolName);
    useEffect(() => { if (prefSchoolName) setFilterSchool(prefSchoolName); }, [prefSchoolName]);
    const [filterClass, setFilterClass] = useState(prefClassParam);
    useEffect(() => { if (prefClassParam) setFilterClass(prefClassParam); }, [prefClassParam]);
    const [filterGrade, setFilterGrade] = useState('');
    const [filterStatus, setFilterStatus] = useState<'all' | 'has' | 'published' | 'draft' | 'none'>('all');
    const [filterParentEmail, setFilterParentEmail] = useState<'all' | 'has' | 'missing'>('all');
    const [showAllSessionsRoster, setShowAllSessionsRoster] = useState(false);
    const currentSessionBoundary = getSessionBoundary();
    const [sortBy, setSortBy] = useState<'name' | 'grade' | 'score' | 'status' | 'school' | 'date'>('name');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc'); // asc = A→Z / oldest first; desc = Z→A / newest first
    const [filterTeacher, setFilterTeacher] = useState(''); // admin: filter by class teacher (lms-isolation specificity)
    // Report date/time range — filters students by when their report was last created/updated.
    const [filterDateFrom, setFilterDateFrom] = useState('');
    const [filterDateTo, setFilterDateTo] = useState('');
    // Which date to filter/sort by: the teacher-written Report Date, or the system created/updated timestamp.
    const [dateBasis, setDateBasis] = useState<'report' | 'system'>('report');
    // Academic period auto-locks to the CURRENT term/year (like the term-aware reports) so staff
    // aren't gated by a confirm screen every visit — they can still change it (unlock) below.
    const [periodDraft, setPeriodDraft] = useState(() => {
        const live = liveAcademicSession();
        return { year: prefYear || live.periodLabel, term: prefTerm || live.termLabel };
    });
    const [confirmedPeriod, setConfirmedPeriod] = useState<{ year: string; term: string } | null>(() => {
        const live = liveAcademicSession();
        return { year: prefYear || live.periodLabel, term: prefTerm || live.termLabel };
    });
    const [calendarRollFrom, setCalendarRollFrom] = useState<string | null>(null);
    // Quiet, on-demand inline Term / Session fix (tucked inside More menu — zero everyday clutter)
    const [showInlineTermFix, setShowInlineTermFix] = useState(false);
    const [inlineFixTerm, setInlineFixTerm] = useState('Third Term');
    const [inlineFixYear, setInlineFixYear] = useState('2025/2026');
    const [movingInlineTerm, setMovingInlineTerm] = useState(false);

    // Keep draft/confirmed aligned with live calendar; never mash sessions together.
    // A term/year in the URL is an explicit request to open that session.
    useEffect(() => {
        const live = liveAcademicSession();
        if (prefTerm || prefYear) {
            const explicitNext = {
                year: prefYear || live.periodLabel,
                term: prefTerm || live.termLabel,
            };
            setCalendarRollFrom(null);
            setPeriodDraft(explicitNext);
            setConfirmedPeriod(explicitNext);
            return;
        }
        setPeriodDraft((d) => {
            const rolled = rollRosterSessionIfStale(
                { term: d.term, period: d.year },
                { term: live.termLabel, period: live.periodLabel },
            );
            if (rolled.rolledFrom) {
                setCalendarRollFrom(sessionLabel(rolled.rolledFrom));
            }
            return { year: rolled.session.period ?? d.year, term: rolled.session.term ?? d.term };
        });
        setConfirmedPeriod((c) => {
            if (!c) return { year: live.periodLabel, term: live.termLabel };
            const rolled = rollRosterSessionIfStale(
                { term: c.term, period: c.year },
                { term: live.termLabel, period: live.periodLabel },
            );
            if (rolled.rolledFrom) {
                setCalendarRollFrom(sessionLabel(rolled.rolledFrom));
            }
            return { year: rolled.session.period ?? c.year, term: rolled.session.term ?? c.term };
        });
    }, [prefTerm, prefYear]);

    const applyRosterPeriod = (next: { year: string; term: string }) => {
        setCalendarRollFrom(null);
        setPeriodDraft(next);
        if (next.year && next.term) {
            setConfirmedPeriod(next);
            const params = new URLSearchParams(searchParams.toString());
            params.set('term', next.term);
            params.set('year', next.year);
            const qs = params.toString();
            router.replace(qs ? `/dashboard/results?${qs}` : '/dashboard/results', { scroll: false });
        }
        setSelectedIds(new Set());
    };
    const recentQuickSessions = recentSelectableSessions(new Date(), 4);

    // ── Multi-select ───────────────────────────────────────────────────────────
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

    // ── Edit / Delete state ────────────────────────────────────────────────────
    const [showEditModal, setShowEditModal] = useState(false);
    const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);
    const [moveNotice, setMoveNotice] = useState<string | null>(null);
    const [isDeletingReport, setIsDeletingReport] = useState(false);
    const [isTogglingInvoice, setIsTogglingInvoice] = useState(false);
    const [isTogglingPublish, setIsTogglingPublish] = useState(false);

    // ── PDF state ──────────────────────────────────────────────────────────────
    const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
    const [isSharingPdf, setIsSharingPdf] = useState(false);
    const [emailShareOpen, setEmailShareOpen] = useState(false);
    const [emailShareTo, setEmailShareTo] = useState('');
    const [emailShareSending, setEmailShareSending] = useState(false);
    const [emailShareError, setEmailShareError] = useState<string | null>(null);
    const [isBatchDownloading, setIsBatchDownloading] = useState(false);
    const [isBulkPrinting, setIsBulkPrinting] = useState(false);
    const [namesOpen, setNamesOpen] = useState(false);
    const [isBulkEmailing, setIsBulkEmailing] = useState(false);
    const [reportEmailEvents, setReportEmailEvents] = useState<{ id: string; event: string; email: string | null; occurred_at: string | null }[]>([]);
    const [loadingEmailEvents, setLoadingEmailEvents] = useState(false);
    const [bulkEmailResults, setBulkEmailResults] = useState<{ studentName: string; email: string; success: boolean; error?: string }[]>([]);
    const [showBulkEmailSummary, setShowBulkEmailSummary] = useState(false);
    const bulkEmailResultsRef = useRef<{ studentName: string; email: string; success: boolean; error?: string }[]>([]);
    const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; mode: 'download' | 'print' | 'email' } | null>(null);
    const [captureReport, setCaptureReport] = useState<StudentReport | null>(null);
    const [bulkPrintReports, setBulkPrintReports] = useState<StudentReport[] | null>(null);

    const pdfRef = useRef<HTMLDivElement>(null);  // single-student capture (legacy/standard)
    const printableRef = useRef<HTMLDivElement>(null); // modern capture
    const captureRef = useRef<HTMLDivElement>(null);  // batch capture
    const captureQueue = useRef<StudentReport[]>([]);
    const captureIdx = useRef<number>(0);
    const batchMode = useRef<'download' | 'print' | 'email'>('download');
    const pdfPages = useRef<{ dataUrl: string; format: 'JPEG'; w: number; h: number }[]>([]);
    const bulkPrintTemplateRef = useRef<'standard' | 'modern' | 'printable'>('standard');
    const [showSidebar, setShowSidebar] = useState(true);
    const [showMoreFilters, setShowMoreFilters] = useState(false);

    const isStaff = profile?.role === 'admin' || profile?.role === 'teacher' || profile?.role === 'school';
    // School partners can VIEW and PRINT but cannot create or edit reports
    const isEditor = profile?.role === 'admin' || profile?.role === 'teacher';
    const staffPeriodReady = !isStaff || !!(confirmedPeriod?.year && confirmedPeriod?.term);
    /** Mobile drill-down: roster hidden, report open — stay on Progress Reports visually. */
    const mobileReportFocus = isStaff && !!selectedStudent && !showSidebar;

    const syncStudentQuery = (studentId: string | null) => {
        urlStudentSyncRef.current = studentId;
        const params = new URLSearchParams(searchParams.toString());
        if (studentId && params.get('student') && params.get('student') !== studentId) {
            params.delete('report');
            params.delete('report_id');
        }
        if (studentId) params.set('student', studentId);
        else params.delete('student');
        const qs = params.toString();
        const next = qs ? `/dashboard/results?${qs}` : '/dashboard/results';
        router.replace(next, { scroll: false });
    };

    /** Back to roster without leaving Progress Reports — keep student highlighted. */
    const returnToProgressReportsRoster = () => {
        setShowSidebar(true);
        setReportHistory([]);
        // Keep selectedStudent so the roster row stays highlighted.
        syncStudentQuery(null);
    };

    const lastLoadedPeriodKeyRef = useRef<string | null>(null);

    // ── Data loading ───────────────────────────────────────────────────────────
    useEffect(() => {
        if (authLoading || !profile) return;

        ++reportRequestVersion.current;
        setReportLoadError(null);
        setLoadingReport(false);

        // Staff must confirm a term/year first so the centre never mixes periods.
        if (isStaff && !confirmedPeriod) {
            setStudents([]);
            setReportsMap({});
            setSelectedStudent(null);
            setSelectedReport(null);
            setReportHistory([]);
            setLoading(false);
            lastLoadedPeriodKeyRef.current = null;
            return;
        }

        const periodKey = `${profile.id}|${confirmedPeriod?.year ?? ''}|${confirmedPeriod?.term ?? ''}|${prefCourseId ?? ''}`;
        const isSilentRefresh = lastLoadedPeriodKeyRef.current === periodKey;
        lastLoadedPeriodKeyRef.current = periodKey;

        // Only wipe state & show full-page spinner on first load or when switching to a different term/year.
        // Background refreshes (after Bulk Publish, Move Term, or Refresh) keep the current roster & card on screen!
        if (!isSilentRefresh) {
            setStudents([]);
            setReportsMap({});
            setTermReportsMap({});
            setSelectedStudent(null);
            setSelectedReport(null);
            setFilterNotice(null);
            setLoading(true);
        }
        setTermLoadError(null);
        setUnloadedGradeIds(new Set());

        let aborted = false;
        const db = createClient();

        if (!isStaff) {
            // Student: load own published reports by portal user id only (no name fallback).
            (async () => {
                const [repRes, orgRes] = await withTimeout(Promise.all([
                    db.from('student_progress_reports')
                        .select('*')
                        .eq('student_id', profile.id)
                        .eq('is_published', true)
                        .order('updated_at', { ascending: false }),
                    db.from('report_settings').select('*').limit(1).maybeSingle(),
                ]), [{ data: [] }, { data: null }], 'student results startup');
                if (aborted) return;

                const reports = (repRes.data ?? []) as StudentReport[];

                if (!aborted) {
                    // Order by academic year + term (newest first) so the switcher reads
                    // chronologically for every viewer — not by whichever was last edited.
                    const ordered = [...reports].sort(compareReportsByPeriodDesc);
                    setReportHistory(ordered);
                    setSelectedReport(ordered[0] ?? null);
                    setOrgSettings(orgRes.data);
                    setLoading(false);
                }
            })();
            return () => { aborted = true; };
        }

        async function loadStaffData() {
            // 1. Determine school scope
            const isAdmin = profile?.role === 'admin';
            const isSchoolRole = profile?.role === 'school';
            const isTeacher = profile?.role === 'teacher';
            let assignedSchoolIds: string[] = [];
            let assignedSchoolNames: string[] = [];
            let teacherClassIds: string[] = [];

            if (!isAdmin) {
                if (isSchoolRole) {
                    // School partner: use profile directly — no API call needed
                    if (profile?.school_id) assignedSchoolIds = [profile.school_id];
                    if (profile?.school_name) assignedSchoolNames = [profile.school_name];
                } else {
                    // Teacher: fetch assigned schools + accessible classes via API & direct teacher_id lookup
                    const [schRes, apiClassesRes, classRes] = await Promise.all([
                        fetchJsonWithTimeout('/api/schools', { data: [] }, 'results assigned schools'),
                        fetchJsonWithTimeout('/api/classes?put_away=include', { data: [] }, 'results accessible classes'),
                        withTimeout(
                            db.from('classes').select('id, school_id').eq('teacher_id', profile!.id),
                            { data: [], error: null },
                            'results teacher classes',
                        ),
                    ]);

                    const schools = schRes.data ?? [];
                    assignedSchoolIds = schools.map((s: any) => s.id).filter(Boolean);
                    assignedSchoolNames = schools.map((s: any) => s.name).filter(Boolean);

                    const mergedClasses = [...(apiClassesRes.data ?? []), ...(classRes.data ?? [])];
                    teacherClassIds = [...new Set(mergedClasses.map((c: any) => c.id).filter(Boolean))];

                    // Pull school_ids from accessible classes (supplements API)
                    mergedClasses.forEach((c: any) => {
                        if (c.school_id && !assignedSchoolIds.includes(c.school_id))
                            assignedSchoolIds.push(c.school_id);
                    });

                    // Profile school as direct text fallback
                    if (profile?.school_id && !assignedSchoolIds.includes(profile.school_id))
                        assignedSchoolIds.push(profile.school_id);
                    if (profile?.school_name && !assignedSchoolNames.includes(profile.school_name))
                        assignedSchoolNames.push(profile.school_name);
                }
            }

            // Everyone with a result in the chosen term, wherever they sit today.
            // Asked for first and separately: a learner who changed class must not
            // disappear from the term they were graded in.
            const termStudentsPromise: Promise<{ rows: TermStudent[]; error: string | null }> = confirmedPeriod
                ? fetchTermStudents(
                    { term: confirmedPeriod.term, period: confirmedPeriod.year },
                    // A finished term also lists those who were in class but have no report yet.
                    { includeRoster: !sessionsMatch({ term: confirmedPeriod.term, period: confirmedPeriod.year }, liveSessionLike()) },
                )
                    .then((rows) => ({ rows, error: null }))
                    .catch((e: any) => ({ rows: [], error: e?.message || 'The results for this term could not be loaded.' }))
                : Promise.resolve({ rows: [], error: null });

            // 2. Build student query — join classes + schools for proper display names
            // Page past PostgREST’s default 1000-row cap (and the old admin 10k / staff 400 caps).
            const studentQuery = () => db.from('portal_users')
                .select('id, full_name, email, school_name, section_class, school_id, profile_image_url, class_id, gender, grade, enrollment_type, is_active, created_at, metadata, classes:class_id(id, name, teacher_id, academic_offerings:academic_offering_id(enrollment_type), teacher:teacher_id(id, full_name)), schools:school_id(id, name)')
                .eq('role', 'student')
                .neq('is_deleted', true);
            let finalQuery = studentQuery();
            /** Read separately, in parts: a long id list is refused as one request. */
            let extraStudentIds: string[] = [];

            if (!isAdmin) {
                const parts: string[] = [];
                
                // DATA SCOPE: Ensure strictly their own school's records
                if (isSchoolRole && profile?.school_id) {
                    finalQuery = finalQuery.eq('school_id', profile.school_id);
                } else if (isTeacher) {
                    // Teacher scope:
                    //   1. Students currently in the teacher's classes (class_id FK)
                    //   2. Students who have at least one report authored by this teacher
                    //      (covers cases where a student was moved to another class but the
                    //      teacher still owns the report record — e.g. after a class reshuffle)
                    const ownedIds: string[] = [];
                    {
                        const pageSize = 1000;
                        const reportOwnerFilter = teacherClassIds.length > 0
                            ? `teacher_id.eq.${profile!.id},class_id.in.(${teacherClassIds.join(',')})`
                            : `teacher_id.eq.${profile!.id}`;
                        for (let from = 0; from < 50_000; from += pageSize) {
                            const { data: ownedPage, error: ownedErr } = await withTimeout(
                                db
                                    .from('student_progress_reports')
                                    .select('student_id')
                                    .or(reportOwnerFilter)
                                    .not('student_id', 'is', null)
                                    .range(from, from + pageSize - 1),
                                { data: [], error: null },
                                'results teacher owned reports',
                            );
                            if (ownedErr) break;
                            const batch = ownedPage ?? [];
                            for (const r of batch) {
                                if (r.student_id) ownedIds.push(r.student_id);
                            }
                            if (batch.length < pageSize) break;
                        }
                    }
                    extraStudentIds = [...new Set(ownedIds)];
                    if (teacherClassIds.length > 0) {
                        finalQuery = finalQuery.in('class_id', teacherClassIds);
                    } else {
                        finalQuery = finalQuery.eq('id', '00000000-0000-0000-0000-000000000000');
                    }
                } else {
                    // Other staff: scope by assigned schools or classes
                    if (assignedSchoolIds.length > 0)
                        parts.push(`school_id.in.(${assignedSchoolIds.join(',')})`);
                    assignedSchoolNames.forEach(n =>
                        parts.push(`school_name.eq.${JSON.stringify(n)}`)
                    );
                    if (teacherClassIds.length > 0)
                        parts.push(`class_id.in.(${teacherClassIds.join(',')})`);
                    if (parts.length > 0) {
                        finalQuery = finalQuery.or(parts.join(','));
                    } else {
                        finalQuery = finalQuery.eq('id', '00000000-0000-0000-0000-000000000000');
                    }
                }
            }

            const orderedStudents = finalQuery.order('full_name');
            const pageSize = 1000;
            const allStudRows: PortalUser[] = [];
            let sResError: { message: string } | null = null;
            for (let from = 0; from < 50_000; from += pageSize) {
                const { data: page, error } = await withTimeout(
                    orderedStudents.range(from, from + pageSize - 1),
                    { data: [], error: null },
                    'results staff roster page',
                );
                if (error) {
                    sResError = error;
                    break;
                }
                const batch = (page ?? []) as unknown as PortalUser[];
                allStudRows.push(...batch);
                if (batch.length < pageSize) break;
            }

            const orgRes = await withTimeout(
                db.from('report_settings').select('*').limit(1).maybeSingle(),
                { data: null, error: null },
                'results report settings',
            );

            if (sResError) throw sResError;
            const termResult = await termStudentsPromise;
            if (aborted) return;

            const studs = allStudRows;
            const loadedIds = new Set(studs.map((s) => s.id));
            const missingIds = [...new Set([...extraStudentIds, ...termResult.rows.map((t) => t.id)])].filter((id) => !loadedIds.has(id));
            if (missingIds.length > 0) {
                const extra = await fetchRowsByIds<PortalUser>(missingIds, (ids) => studentQuery().in('id', ids));
                if (extra.error) throw extra.error;
                if (aborted) return;
                studs.push(...extra.data);
                studs.sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
            }

            // Enrich with grade_level + parent_email from the students shadow table
            // AND active class_term_rosters so returning confirmed students & withdrawn learners
            // match Class Roster and Result Builder 100%.
            const portalIds = studs.map(s => s.id).filter(Boolean);
            const gradeByUserId: Record<string, string> = {};
            const parentEmailByUserId: Record<string, string> = {};
            const bestRosterByUserId: Record<string, any> = {};
            const classByUserId = new Map(studs.map((s: any) => [s.id, s.class_id]));
            if (portalIds.length > 0) {
                // Batch to prevent HTTP 400 Bad Request URL length limits
                const chunkSize = 100;
                const chunks: string[][] = [];
                for (let i = 0; i < portalIds.length; i += chunkSize) {
                    chunks.push(portalIds.slice(i, i + chunkSize));
                }
                
                await Promise.all(chunks.map(async (chunk) => {
                    const [{ data: gradeRows }, { data: rosterRows }] = await Promise.all([
                        withTimeout(
                            db.from('students')
                                .select('user_id, grade_level, parent_email')
                                .in('user_id', chunk),
                            { data: [], error: null },
                            'results student grade chunk',
                        ),
                        withTimeout(
                            (db as any).from('class_term_rosters')
                                .select('student_id, class_id, status, term_id, started_at, reinstated_at')
                                .in('student_id', chunk),
                            { data: [], error: null },
                            'results student roster chunk',
                        ),
                    ]);
                    
                    (gradeRows ?? []).forEach((r: any) => {
                        if (r.user_id && r.grade_level) gradeByUserId[r.user_id] = r.grade_level;
                        if (r.user_id && r.parent_email) parentEmailByUserId[r.user_id] = r.parent_email;
                    });
                    (rosterRows ?? []).forEach((r: any) => {
                        if (!r?.student_id) return;
                        const existing = bestRosterByUserId[r.student_id];
                        const liveCid = classByUserId.get(r.student_id);
                        if (!existing) {
                            bestRosterByUserId[r.student_id] = r;
                            return;
                        }
                        const rMatchesLive = Boolean(liveCid && r.class_id === liveCid);
                        const exMatchesLive = Boolean(liveCid && existing.class_id === liveCid);
                        const rMs = Date.parse(r.reinstated_at || r.started_at || '') || 0;
                        const exMs = Date.parse(existing.reinstated_at || existing.started_at || '') || 0;
                        if ((rMatchesLive && !exMatchesLive) || (rMatchesLive === exMatchesLive && rMs > exMs)) {
                            bestRosterByUserId[r.student_id] = r;
                        }
                    });
                }));
            }
            const viewingLive = !confirmedPeriod || sessionsMatch({ term: confirmedPeriod.term, period: confirmedPeriod.year }, liveSessionLike());
            const { classifyStudentSessionStatus } = await import('@/lib/academic/session-scope');
            const cohortStudentIds = new Set<string>();
            const placedThen = new Map(viewingLive ? [] : termResult.rows.map((t) => [t.id, t.placement] as const));
            const studsWithGrade = studs.map((s: any) => {
                const ar = bestRosterByUserId[s.id] ?? null;
                const classEnrollmentType = s.classes?.academic_offerings?.enrollment_type ?? null;
                const effType = canonicalizeEnrollmentType(s.enrollment_type) ?? canonicalizeEnrollmentType(classEnrollmentType);
                if (effType && !isTermlySchoolCalendar(effType)) {
                    cohortStudentIds.add(s.id);
                }
                const session_status = classifyStudentSessionStatus(
                    { is_active: s.is_active, created_at: s.created_at ?? null, metadata: s.metadata ?? null, enrollment_type: s.enrollment_type ?? null },
                    ar
                        ? { status: ar.status, term_id: ar.term_id ?? null, started_at: ar.reinstated_at ?? ar.started_at ?? null }
                        : null,
                    { boundary: currentSessionBoundary, classEnrollmentType },
                );
                return {
                    ...s,
                    grade_level: s.grade || gradeByUserId[s.id] || '',
                    parent_email: parentEmailByUserId[s.id] ?? null,
                    session_status,
                    _then: placedThen.get(s.id) ?? null,
                };
            });
            setStudents(studsWithGrade as unknown as PortalUser[]);
            setOrgSettings(orgRes.data);

            const byStudent: Record<string, any[]> = {};
            for (const learner of termResult.rows) {
                const own = prefCourseId ? learner.reports.filter((r) => r.course_id === prefCourseId) : learner.reports;
                if (own.length > 0) byStudent[learner.id] = own;
            }
            // Special / cohort learners are reported by programme length, not by term.
            // Those reports carry no academic year, so the term lookup cannot see them.
            const cohortIds = [...cohortStudentIds].filter((id) => !byStudent[id]);
            let cohortFailed = false;
            if (cohortIds.length > 0) {
                const cohort = await fetchRowsByIds<any>(cohortIds, (ids) => {
                    let q = db.from('student_progress_reports')
                        .select('id, student_id, student_name, course_id, course_name, class_id, section_class, student_grade, school_id, school_name, teacher_id, instructor_name, overall_score, overall_grade, engagement_metrics, is_published, updated_at, report_date, report_term, report_period, school_section')
                        .in('student_id', ids);
                    if (prefCourseId) q = q.eq('course_id', prefCourseId) as typeof q;
                    // Only the live view borrows a cohort report from another term; a past
                    // term shows what was recorded for it and nothing else.
                    if (!viewingLive) q = q.is('report_period', null) as typeof q;
                    return q;
                });
                cohortFailed = Boolean(cohort.error);
                for (const r of cohort.data) {
                    const sec = String(r.school_section ?? '').toLowerCase();
                    if (r.report_period && (sec === '' || ['basic', 'secondary', 'unified', 'school'].includes(sec))) continue;
                    byStudent[r.student_id] = [...(byStudent[r.student_id] ?? []), r];
                }
            }
            if (aborted) return;
            const rMap: Record<string, any> = {};
            for (const [id, list] of Object.entries(byStudent)) {
                byStudent[id] = sortTermReports(list);
                rMap[id] = byStudent[id][0];
            }
            setTermLoadError(termResult.error);
            setUnloadedGradeIds(new Set(termResult.error ? studs.map((s) => s.id) : cohortFailed ? cohortIds : []));

            setTermReportsMap(byStudent);
            setReportsMap(rMap);

            let openStudent = prefStudentId
                ? studsWithGrade.find((x: any) => x.id === prefStudentId)
                : undefined;
            if (!openStudent && prefReportId) {
                const { data: row } = await withTimeout(
                    db.from('student_progress_reports')
                        .select('id, student_id, report_term, report_period')
                        .eq('id', prefReportId)
                        .maybeSingle(),
                    { data: null, error: null },
                    'publish open report',
                );
                if (row?.student_id) {
                    openStudent = studsWithGrade.find((x: any) => x.id === row.student_id);
                    if (!openStudent) {
                        const { data: one } = await withTimeout(
                            db.from('portal_users')
                                .select('id, full_name, email, school_name, section_class, school_id, profile_image_url, class_id, gender')
                                .eq('id', row.student_id)
                                .maybeSingle(),
                            { data: null, error: null },
                            'publish open report student',
                        );
                        if (one) {
                            openStudent = one as any;
                            setStudents((prev) => prev.some((p) => p.id === one.id) ? prev : [one as PortalUser, ...prev]);
                        }
                    }
                    if (row.report_term && row.report_period) {
                        setPeriodDraft({ year: row.report_period, term: row.report_term });
                        setConfirmedPeriod({ year: row.report_period, term: row.report_term });
                    }
                }
            }
            if (openStudent && !aborted) loadStudentReport(openStudent as PortalUser);
            if (!aborted) setLoading(false);
        }

        loadStaffData().catch((cause) => {
            console.error('[results] student list failed to load', cause);
            if (aborted) return;
            setTermLoadError('The student list could not be loaded. Please try again.');
            setLoading(false);
        });
        return () => { aborted = true; };
    }, [profile?.id, authLoading, confirmedPeriod?.year, confirmedPeriod?.term, prefCourseId, refreshTick]); // eslint-disable-line

    // ── Auto-print when ?autoprint=1 is in the URL ────────────────────────────
    const autoPrintFired = useRef(false);
    useEffect(() => {
        if (autoPrintFired.current) return;
        if (!searchParams.get('autoprint')) return;
        if (!selectedReport || loadingReport) return;
        autoPrintFired.current = true;
        // Give React time to render the report card before opening the print dialog
        const t = setTimeout(() => window.print(), 900);
        return () => clearTimeout(t);
    }, [selectedReport, loadingReport]); // eslint-disable-line

    // ── Load single student report ─────────────────────────────────────────────
    async function loadStudentReport(s: PortalUser, wantedReportId?: string | null) {
        const request = ++reportRequestVersion.current;
        setReportLoadError(null);
        setSelectedStudent(s);
        setLoadingReport(true);
        setSelectedReport(null);
        setReportHistory([]);
        setReportEmailEvents([]);
        // On mobile, auto-hide sidebar when student is selected
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setShowSidebar(false);
        }
        syncStudentQuery(s.id);
        // Load ALL of the student's reports (across terms / academic sessions) so staff
        // can switch between them; default to the requested report, then this period.
        const reportQuery = createClient()
            .from('student_progress_reports')
            .select('*')
            .eq('student_id', s.id)
            .order('is_published', { ascending: false })
            .order('updated_at', { ascending: false });
        // Load any report for this student — not only ones authored by
        // the current teacher (class handoff / takeover).
        try {
        const { data } = await requiredReportRead(reportQuery);
        if (request !== reportRequestVersion.current) return;
        // Order by academic year + term (newest first) so the term/session switcher is
        // consistent for staff and matches what students/parents see.
        const history = ((data ?? []) as StudentReport[]).slice().sort(compareReportsByPeriodDesc);
        setReportHistory(history);
        const data0 = selectSavedReport(history, {
            reportId: wantedReportId || ((!searchParams.get('student') || searchParams.get('student') === s.id || history.some(r => r.id === prefReportId)) ? prefReportId : null),
            courseId: prefCourseId,
            session: confirmedPeriod ? { term: confirmedPeriod.term, period: confirmedPeriod.year } : null,
        });
        setSelectedReport(data0);
        } catch {
            if (request === reportRequestVersion.current) {
                setReportLoadError('We couldn’t open the saved reports. Please try again.');
            }
        } finally {
            if (request === reportRequestVersion.current) setLoadingReport(false);
        }
    }

    // Each report owns its delivery history; ignore late responses after a switch.
    useEffect(() => {
        let cancelled = false;
        setReportEmailEvents([]);
        if (!isStaff || !selectedReport?.id) {
            setLoadingEmailEvents(false);
            return;
        }
        setLoadingEmailEvents(true);
        void fetchJsonWithTimeout(`/api/progress-reports/${selectedReport.id}/email-events`, { events: [] }, 'report email events')
            .then(j => { if (!cancelled) setReportEmailEvents(j.events ?? []); })
            .catch(() => { if (!cancelled) setReportEmailEvents([]); })
            .finally(() => { if (!cancelled) setLoadingEmailEvents(false); });
        return () => { cancelled = true; };
    }, [isStaff, selectedReport?.id, emailHistoryRefresh]);

    // Browser Back / Forward: keep mobile drill-down in sync with ?student=
    useEffect(() => {
        if (!isStaff || loading || students.length === 0) return;
        const urlId = searchParams.get('student');
        if (urlId === urlStudentSyncRef.current) return;
        urlStudentSyncRef.current = urlId;
        if (urlId) {
            const s = students.find(x => x.id === urlId);
            if (s && selectedStudent?.id !== urlId) void loadStudentReport(s);
        } else if (!showSidebar) {
            setShowSidebar(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, students, loading, isStaff]);

    // Short label for a report in the term/session switcher (Term · Year · Course).
    const reportLabel = (r: StudentReport): string => {
        const parts = [r.report_term, (r as any).report_period, r.course_name].filter(Boolean);
        return `${parts.join(' · ') || 'Report'}${r.is_published ? '' : ' (draft)'}`;
    };

    // Switch the displayed report (term/session) and refresh its email events.
    const pickReport = (r: StudentReport | null) => {
        setSelectedReport(r);
        if (r?.id) {
            const params = new URLSearchParams(searchParams.toString());
            params.set('report', r.id);
            if (r.student_id) params.set('student', r.student_id);
            if (r.report_term) params.set('term', r.report_term);
            if (r.report_period) params.set('year', r.report_period);
            window.history.replaceState(null, '', `?${params.toString()}`);
        }
    };

    // ── Derived data ───────────────────────────────────────────────────────────
    const isViewingLiveSession = Boolean(
        confirmedPeriod && sessionsMatch(
            { term: confirmedPeriod.term, period: confirmedPeriod.year },
            liveSessionLike(),
        ),
    );
    // Term-aware class/section & grade resolution (shared source of truth):
    /** Where the learner was in the term shown: its class register first, then the report. */
    const placeOf = (s: any) => (s._then
        ? { section_class: s._then.class_name, student_grade: s._then.grade, school_name: s._then.school_name }
        : reportsMap[s.id]);
    const thenClassId = (s: any): string | null => s._then?.class_id ?? reportsMap[s.id]?.class_id ?? null;
    const studentClassName = (s: any): string =>
        resolveEffectiveReportClassName(s, placeOf(s), isViewingLiveSession);
    const studentEffectiveGrade = (s: any): string =>
        resolveEffectiveReportGrade(s, placeOf(s), isViewingLiveSession);
    const studentSchoolName = (s: any): string =>
        resolveEffectiveReportSchoolName(s, placeOf(s), isViewingLiveSession);

    // Resolve incoming ?school_id=<uuid> or ?class_id=<uuid> query params into display names once roster loads
    useEffect(() => {
        if (students.length === 0) return;
        if (prefSchoolId && !prefSchoolName) {
            const matchedSchool = students.find(s => s.school_id === prefSchoolId);
            const resolvedSchool = matchedSchool ? studentSchoolName(matchedSchool) : '';
            if (resolvedSchool && filterSchool !== resolvedSchool) {
                setFilterSchool(resolvedSchool);
            }
        }
        if (filterClass) {
            // In a past term the class link belongs to the report, not to today's roster.
            const byUuid = isViewingLiveSession
                ? students.find(s => s.class_id === filterClass)
                : students.find(s => thenClassId(s) === filterClass);
            const resolvedClass = byUuid ? studentClassName(byUuid) : '';
            if (resolvedClass && resolvedClass !== filterClass) {
                setFilterClass(resolvedClass);
            }
        }
    }, [students, reportsMap, prefSchoolId, prefSchoolName, filterClass]); // eslint-disable-line react-hooks/exhaustive-deps

    // Learners who belong in the chosen term. A past term lists those with a result in it and those on its class register.
    const termList = isViewingLiveSession ? students : students.filter(s => reportsMap[s.id] || (s as any)._then);
    /** Today's class, when it is not the one shown for a past term. */
    const movedTo = (s: any): string | null => {
        if (isViewingLiveSession) return null;
        const today = s?.classes?.name ?? s?.section_class ?? '';
        const then = studentClassName(s);
        return today && then && !sameClassName(today, then) ? today : null;
    };
    const draftsOf = (id: string) => (termReportsMap[id] ?? []).filter((r) => r.is_published !== true);

    // Classes are renamed and regrouped between terms. A class picked for one term
    // may not exist in another; an empty list there looks like lost records.
    useEffect(() => {
        if (loading || termLoadError || termList.length === 0) return;
        const dropped: string[] = [];
        const isId = /^[0-9a-f-]{36}$/i.test(filterClass);
        if (filterSchool && !termList.some(s => studentSchoolName(s) === filterSchool || s.school_id === filterSchool)) {
            dropped.push(filterSchool); setFilterSchool('');
        }
        if (filterClass && !termList.some(s => sameClassName(studentClassName(s), filterClass) || (isViewingLiveSession ? s.class_id : thenClassId(s)) === filterClass)) {
            dropped.push(isId ? 'that class' : filterClass); setFilterClass('');
        }
        if (filterGrade && !termList.some(s => studentEffectiveGrade(s) === filterGrade)) {
            dropped.push(filterGrade); setFilterGrade('');
        }
        if (dropped.length > 0) setFilterNotice(`${dropped.join(', ')} had no students in this term, so everyone is shown.`);
    }, [loading, students, reportsMap]); // eslint-disable-line react-hooks/exhaustive-deps

    const activeFilterClassId = (() => {
        if (!filterClass) return prefClassParam || null;
        const match = termList.find(s => sameClassName(studentClassName(s), filterClass) || s.class_id === filterClass);
        return (match && !isViewingLiveSession ? thenClassId(match) : null) ?? match?.class_id ?? (prefClassParam || filterClass);
    })();
    const activeFilterSchoolId = (() => {
        if (!filterSchool) return prefSchoolId || null;
        const match = students.find(s => studentSchoolName(s) === filterSchool || s.school_id === filterSchool);
        return match?.school_id ?? (prefSchoolId || filterSchool);
    })();

    const distinctSchools = [...new Set(
        termList.map(s => studentSchoolName(s)).filter(Boolean)
    )].sort() as string[];

    // Teachers (class owners) present in the current scope — for the admin teacher filter.
    const distinctTeachers = (() => {
        const m = new Map<string, string>();
        for (const s of termList) {
            if (!isViewingLiveSession) {
                const r = reportsMap[s.id];
                if (r?.teacher_id) m.set(r.teacher_id, r.instructor_name || 'Teacher');
                continue;
            }
            const t = (s as any).classes?.teacher;
            if (t?.id) m.set(t.id, t.full_name || 'Teacher');
        }
        return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    })();

    // Cascading options: Section/Grade lists narrow to the chosen school so you only ever see
    // relevant choices (but always keep the currently-selected value so it can't vanish).
    const schoolScoped = filterSchool ? termList.filter(s => studentSchoolName(s) === filterSchool) : termList;

    const distinctClasses = distinctClassNames([filterClass, ...schoolScoped.map(s => studentClassName(s))]);

    const distinctGrades = [...new Set(
        [...schoolScoped.map(s => studentEffectiveGrade(s)), filterGrade].filter(Boolean)
    )].sort() as string[];

    const filtered = students.filter(s => {
        const r = reportsMap[s.id];
        const classEnrollmentType = (s as any).classes?.academic_offerings?.enrollment_type ?? null;
        const confirmedNow = isStudentInCurrentSession(s as any, currentSessionBoundary, { classEnrollmentType });
        if (!shouldIncludeStudentInSessionResultsView({
            student: s,
            report: r,
            isLiveSession: isViewingLiveSession,
            // The switch only exists on the live term, so it must not leak into a past one.
            showAllSessionsRoster: showAllSessionsRoster && isViewingLiveSession,
            viewerRole: profile?.role,
            viewerId: profile?.id,
            isConfirmedInCurrentSession: confirmedNow,
            onTermRegister: Boolean((s as any)._then),
        })) {
            return false;
        }
        const matchSearch = !search
            || matchesStudentQuery(s as any, search)
            || (s.full_name ?? '').toLowerCase().includes(search.toLowerCase())
            || (s.email ?? '').toLowerCase().includes(search.toLowerCase());
        const matchSchool = !filterSchool || studentSchoolName(s) === filterSchool || s.school_id === filterSchool || r?.school_id === filterSchool;
        const matchClass = !filterClass
            || sameClassName(studentClassName(s), filterClass)
            || (isViewingLiveSession ? s.class_id : thenClassId(s)) === filterClass;
        const matchGrade = !filterGrade || studentEffectiveGrade(s) === filterGrade;
        const matchStatus =
            filterStatus === 'all' ? true :
                filterStatus === 'has' ? !!r :
                filterStatus === 'published' ? r?.is_published === true :
                    filterStatus === 'draft' ? draftsOf(s.id).length > 0 :
            /* none */ !r;
        const hasParentEmail = !!(s as any).parent_email;
        const matchParentEmail =
            filterParentEmail === 'all' ? true :
                filterParentEmail === 'has' ? hasParentEmail :
            /* missing */ !hasParentEmail;
        const matchTeacher = !filterTeacher
            || (isViewingLiveSession ? (s as any).classes?.teacher_id : r?.teacher_id) === filterTeacher;
        // Date range — either the teacher-assigned Report Date or the system timestamp. To-date inclusive (end of day).
        const reportDateVal = dateBasis === 'system' ? r?.updated_at : ((r as any)?.report_date || r?.updated_at);
        const reportTime = reportDateVal ? new Date(reportDateVal).getTime() : NaN;
        const matchDateFrom = !filterDateFrom || (Number.isFinite(reportTime) && reportTime >= new Date(filterDateFrom + 'T00:00:00').getTime());
        const matchDateTo = !filterDateTo || (Number.isFinite(reportTime) && reportTime <= new Date(filterDateTo + 'T23:59:59.999').getTime());
        return matchSearch && matchSchool && matchClass && matchGrade && matchStatus && matchParentEmail && matchTeacher && matchDateFrom && matchDateTo;
    }).sort((a, b) => {
        const dir = sortDir === 'desc' ? -1 : 1;
        // Report status rank: needs-attention first (no report → draft → published) when sorting by status.
        const statusRank = (s: any) => { const r = reportsMap[s.id]; return !r ? 0 : r.is_published ? 2 : 1; };
        const reportMs = (s: any) => { const r = reportsMap[s.id]; const v = dateBasis === 'system' ? r?.updated_at : (r?.report_date || r?.updated_at); return v ? new Date(v).getTime() : 0; };
        const reportScore = (s: any) => {
            const r = reportsMap[s.id];
            const hb = hostSchoolScoreboard(r?.engagement_metrics);
            if (hb?.total?.percent != null) return hb.total.percent;
            return typeof r?.overall_score === 'number' ? r.overall_score : -1;
        };
        const gradeLabel = (s: any) => {
            const id = resolveReportClassIdentity({ studentGrade: studentEffectiveGrade(s), sectionClass: studentClassName(s) });
            return id.classLabel || id.rawSection || '';
        };
        if (sortBy === 'grade') return dir * (compareClassNames(gradeLabel(a), gradeLabel(b)) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
        if (sortBy === 'score') return dir * ((reportScore(b) - reportScore(a)) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
        if (sortBy === 'school') return dir * (studentSchoolName(a).localeCompare(studentSchoolName(b)) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
        if (sortBy === 'status') return dir * ((statusRank(a) - statusRank(b)) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
        if (sortBy === 'date') return dir * ((reportMs(a) - reportMs(b)) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
        return dir * (a.full_name ?? '').localeCompare(b.full_name ?? '');
    });

    // Filter controls — shared select style + clear-all, so the sidebar stays neat.
    const selectCls = 'w-full min-h-8 px-2.5 py-1.5 bg-card shadow-sm border border-border rounded-lg text-xs text-foreground focus:outline-none focus:border-primary transition-colors';
    const anyFilterActive = !!(search || filterSchool || filterClass || filterGrade || filterStatus !== 'all' || filterParentEmail !== 'all' || filterTeacher || filterDateFrom || filterDateTo);
    const clearFilters = () => {
        setSearch(''); setFilterSchool(''); setFilterClass(''); setFilterGrade('');
        setFilterStatus('all'); setFilterParentEmail('all'); setFilterTeacher('');
        setFilterDateFrom(''); setFilterDateTo('');
    };

    const stats = {
        total: filtered.length,
        published: filtered.filter(s => reportsMap[s.id]?.is_published === true).length,
        draft: filtered.filter(s => draftsOf(s.id).length > 0).length,
        draftReports: filtered.reduce((n, s) => n + draftsOf(s.id).length, 0),
        none: filtered.filter(s => !reportsMap[s.id]).length,
    };

    const currentIdx = selectedStudent
        ? filtered.findIndex(s => s.id === selectedStudent.id)
        : -1;

    // Merge student portal data as fallback for missing report fields
    const reportToDisplay: StudentReport | null = selectedReport
        ? {
            ...selectedReport,
            template_id: modernTemplateId,
            student_name: selectedReport.student_name || selectedStudent?.full_name || null,
            gender: (selectedReport as any).gender || (selectedStudent as any)?.gender || null,
            school_name: selectedReport.school_name || (selectedStudent ? studentSchoolName(selectedStudent) : null) || null,
            section_class: selectedReport.section_class || (selectedStudent ? studentClassName(selectedStudent) : null) || null,
            // Class = grade (isolated from Section/cohort); prefer the report's stored grade.
            student_grade: (selectedReport as any).student_grade || (selectedStudent as any)?.grade || (selectedStudent as any)?.grade_level || null,
          }
        : null;

    // Fast review: step to the previous/next student in the filtered list (their report auto-loads).
    const stepStudent = (dir: 1 | -1) => {
        if (currentIdx < 0) return;
        const target = filtered[currentIdx + dir];
        if (target) loadStudentReport(target);
    };
    // Mobile-first: swipe left → next report, swipe right → previous (predominantly-horizontal only,
    // so vertical scrolling of the report is unaffected).
    const swipeStart = useRef<{ x: number; y: number } | null>(null);
    const onReportTouchStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        swipeStart.current = { x: t.clientX, y: t.clientY };
    };
    const onReportTouchEnd = (e: React.TouchEvent) => {
        const s = swipeStart.current;
        if (!s) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) stepStudent(dx < 0 ? 1 : -1);
        swipeStart.current = null;
    };

    // Publish ALL draft reports at once (no per-report preview) — for when there are many to push.
    const [bulkPublishing, setBulkPublishing] = useState(false);
    const [bulkResult, setBulkResult] = useState<{
        published: number;
        alerts: number;
        failures: Array<{ id: string; student_name: string | null; issues: string[] }>;
    } | null>(null);
    const handleBulkPublish = async () => {
        if (!confirmedPeriod) {
            alert('Choose and confirm an academic term before publishing reports.');
            return;
        }
        const targetStudents = selectedIds.size > 0
            ? filtered.filter(s => selectedIds.has(s.id))
            : filtered;
        const draftReportIds = targetStudents
            .flatMap(s => draftsOf(s.id))
            .filter(r => r.id)
            .map(r => String(r.id));
        if (draftReportIds.length === 0) {
            alert('No unpublished draft reports in the current view to publish.');
            return;
        }
        const scopeDesc = selectedIds.size > 0
            ? 'selected'
            : filterClass
                ? `in ${filterClass}`
                : filterSchool
                    ? `in ${filterSchool}`
                    : 'in the current view';
        if (!confirm(`Publish ${draftReportIds.length} draft report${draftReportIds.length !== 1 ? 's' : ''} ${scopeDesc} now? Families will be able to see them. Unfinished ones stay as drafts, and you will get a list of what each one needs.`)) return;
        setBulkPublishing(true);
        setBulkResult(null);
        try {
            const res = await fetch('/api/progress-reports/bulk-publish', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    reportIds: draftReportIds,
                    term: confirmedPeriod.term,
                    report_period: confirmedPeriod.year,
                }),
            });
            const j = await res.json();
            if (!res.ok) throw new Error(j.error || 'Failed to publish');
            const deliveryWarnings = Number(j.deliveryWarnings?.length ?? 0);
            setBulkResult({
                published: Number(j.published ?? 0),
                alerts: deliveryWarnings,
                failures: Array.isArray(j.failures) ? j.failures : [],
            });
            setRefreshTick(t => t + 1);
            if (selectedStudent) loadStudentReport(selectedStudent);
        } catch (e: any) {
            alert(e.message || 'Failed to publish');
        } finally {
            setBulkPublishing(false);
        }
    };
    // Keyboard ← / → flip between reports so a whole class can be reviewed in seconds.
    useEffect(() => {
        if (!selectedStudent) return;
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); stepStudent(1); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); stepStudent(-1); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [selectedStudent?.id, currentIdx, filtered.length]); // eslint-disable-line

    const downloadSinglePDF = async () => {
        if (!reportToDisplay) return;
        setIsDownloadingPdf(true);
        try {
            const fileName = `${reportToDisplay.student_name || 'Student'}_Report_${reportToDisplay.report_term || ''}.pdf`.replace(/\s+/g, '_');
            const captureArea = printableRef.current;
            if (!captureArea) throw new Error("Printable area not found");
            await generateReportPDF(captureArea, fileName);
        } catch (err) {
            console.error('PDF Error:', err);
            alert('Could not generate PDF. Please try again.');
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    const sendReportByEmail = async () => {
        if (!printableRef.current || !reportToDisplay || !emailShareTo.trim()) return;
        if (!reportToDisplay.is_published) {
            setEmailShareError('Publish this report before sending it to a family.');
            return;
        }
        setEmailShareSending(true);
        setEmailShareError(null);
        try {
            const { generateReportPDFBase64 } = await import('@/lib/pdf-utils');
            const base64 = await generateReportPDFBase64(printableRef.current);
            const name = (reportToDisplay.student_name || 'Student').replace(/\s+/g, '_');
            const term = (reportToDisplay.report_term || 'Report').replace(/\s+/g, '_');
            const filename = `${name}_${term}.pdf`;
            const res = await fetch(`/api/progress-reports/${reportToDisplay.id}/email`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    to: emailShareTo.trim(),
                    expected_updated_at: reportToDisplay.updated_at ?? null,
                    attachment: { filename, content: base64 },
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to send email');
            setEmailShareOpen(false);
            setEmailShareTo('');
            // Refresh email activity strip
            setEmailHistoryRefresh(value => value + 1);
        } catch (err: any) {
            setEmailShareError(err.message || 'Failed to send. Try again.');
        } finally {
            setEmailShareSending(false);
        }
    };

    // ── Multi-select ───────────────────────────────────────────────────────────
    function toggleSelectAll() {
        if (selectedIds.size === filtered.length && filtered.length > 0) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(filtered.map(s => s.id)));
        }
    }

    function toggleSelect(id: string, e: React.MouseEvent) {
        e.stopPropagation();
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    }

    // ── Single PDF ─────────────────────────────────────────────────────────────
    // async function downloadSinglePDF() {
    //     if (!pdfRef.current || !selectedReport) return;
    //     setIsDownloadingPdf(true);
    //     try {
    //         const name = (selectedReport.student_name ?? 'Student').replace(/\s+/g, '_');
    //         await generateReportPDF(pdfRef.current, `Report_${name}.pdf`);
    //     } catch (err) {
    //         console.error('PDF failed:', err);
    //         alert('PDF failed. Try Print → Save as PDF instead.');
    //     } finally {
    //         setIsDownloadingPdf(false);
    //     }
    // }

    // Scope bulk operations (PDF / print / email) to the term + academic session
    // currently in view (the selected report), so a class export never silently
    // mixes terms by grabbing "whatever is latest". Falls back to latest-per-student
    // only when no specific report/term is in view.
    function scopedBulkReportsQuery(ids: string[]) {
        let q = createClient()
            .from('student_progress_reports')
            .select('*')
            .in('student_id', ids);
        const term = selectedReport?.report_term ?? null;
        const period = (selectedReport as any)?.report_period ?? null;
        const courseId = selectedReport?.course_id ?? prefCourseId ?? null;
        if (term) q = q.eq('report_term', term) as typeof q;
        if (period) q = q.eq('report_period', period) as typeof q;
        if (courseId) q = q.eq('course_id', courseId) as typeof q;
        return q.order('updated_at', { ascending: false });
    }

    function bulkScopeNote(base: string): string {
        const term = selectedReport?.report_term;
        const period = (selectedReport as any)?.report_period;
        const scope = [term, period].filter(Boolean).join(' · ');
        return scope ? `${base} for ${scope}.` : `${base}.`;
    }

    // ── Batch PDF ──────────────────────────────────────────────────────────────
    async function startBatchDownload() {
        const ids = [...selectedIds];
        if (ids.length === 0) return;
        batchMode.current = 'download';
        setIsBatchDownloading(true);

        const { data: reports } = await scopedBulkReportsQuery(ids);

        if (!reports || reports.length === 0) {
            setIsBatchDownloading(false);
            alert(bulkScopeNote('No reports found for the selected students'));
            return;
        }

        // Dedupe: keep latest per student
        const seen = new Set<string>();
        const queue: StudentReport[] = [];
        for (const r of reports) {
            if (!seen.has(r.student_id)) {
                seen.add(r.student_id);
                queue.push(r as StudentReport);
            }
        }

        captureQueue.current = queue;
        captureIdx.current = 0;
        pdfPages.current = [];
        setBatchProgress({ current: 0, total: queue.length, mode: batchMode.current });
        setCaptureReport(queue[0]);
    }

    // ── Bulk Print — DOM native ──
    async function startBulkPrint(targetIds?: string[]) {
        const ids = targetIds ?? (selectedIds.size > 0 ? [...selectedIds] : filtered.map(s => s.id));
        if (ids.length === 0) return;
        setIsBulkPrinting(true);

        const { data: reports } = await scopedBulkReportsQuery(ids);

        if (!reports || reports.length === 0) {
            setIsBulkPrinting(false);
            alert(bulkScopeNote('No reports found for the selected students'));
            return;
        }

        const seen = new Set<string>();
        const queue: StudentReport[] = [];
        for (const r of reports) {
            if (!seen.has(r.student_id)) { seen.add(r.student_id); queue.push(r as StudentReport); }
        }

        setBulkPrintReports(queue);
        
        // Wait a short moment for React to render the components into the hidden print div
        setTimeout(() => {
            window.print();
            // Wait before cleaning up so the print dialog completes setup
            setTimeout(() => {
                setIsBulkPrinting(false);
                setBulkPrintReports(null);
            }, 1000);
        }, 1500);
    }

    // ── Bulk Email to Parents ──────────────────────────────────────────────────
    async function sendBulkReportEmails() {
        const ids = [...selectedIds];
        if (ids.length === 0) return;
        batchMode.current = 'email';
        setIsBulkEmailing(true);

        const { data: reports } = await scopedBulkReportsQuery(ids);

        if (!reports || reports.length === 0) {
            setIsBulkEmailing(false);
            alert(bulkScopeNote('No reports found for the selected students'));
            return;
        }

        // Families receive only published records. Draft PDFs remain available to
        // staff for internal review, but are never placed in the email queue.
        const seen = new Set<string>();
        const queue: StudentReport[] = [];
        for (const r of reports) {
            if (r.is_published && !seen.has(r.student_id)) {
                const stu = students.find(s => s.id === r.student_id);
                if ((stu as any)?.parent_email) {
                    seen.add(r.student_id);
                    queue.push(r as StudentReport);
                }
            }
        }

        if (queue.length === 0) {
            setIsBulkEmailing(false);
            alert('No selected student has both a published report and a parent email on file.');
            return;
        }

        bulkEmailResultsRef.current = [];
        captureQueue.current = queue;
        captureIdx.current = 0;
        pdfPages.current = [];
        setBatchProgress({ current: 0, total: queue.length, mode: 'email' });
        setCaptureReport(queue[0]);
    }

    // ── Batch capture effect ───────────────────────────────────────────────────
    // After each setCaptureReport(), React re-renders the capture div,
    // then this effect fires after paint — we capture and advance the queue.
    useEffect(() => {
        if (!captureReport || !captureRef.current) return;

        let cancelled = false;
        const timer = setTimeout(async () => {
            if (cancelled || !captureRef.current) return;

            const idx = captureIdx.current;
            const total = captureQueue.current.length;
            const mode = batchMode.current;
            setBatchProgress({ current: idx + 1, total, mode });

            try {
                if (mode === 'download') {
                    const name = (captureReport.student_name ?? 'Student').replace(/\s+/g, '_');
                    await generateReportPDF(captureRef.current, `Report_${name}.pdf`);
                } else if (mode === 'email') {
                    const stu = students.find(s => s.id === captureReport.student_id);
                    const dest = (stu as any)?.parent_email as string | undefined;
                    const sDisplayName = captureReport.student_name || 'Unknown';
                    if (dest) {
                        try {
                            const { generateReportPDFBase64 } = await import('@/lib/pdf-utils');
                            const base64 = await generateReportPDFBase64(captureRef.current!);
                            const sName = sDisplayName.replace(/\s+/g, '_');
                            const term = (captureReport.report_term || 'Report').replace(/\s+/g, '_');
                            const res = await fetch(`/api/progress-reports/${captureReport.id}/email`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    to: dest,
                                    expected_updated_at: captureReport.updated_at ?? null,
                                    attachment: { filename: `${sName}_${term}.pdf`, content: base64 },
                                }),
                            });
                            if (res.ok) {
                                bulkEmailResultsRef.current.push({ studentName: sDisplayName, email: dest, success: true });
                            } else {
                                const j = await res.json().catch(() => ({}));
                                bulkEmailResultsRef.current.push({ studentName: sDisplayName, email: dest, success: false, error: j.error || 'Send failed' });
                            }
                        } catch (sendErr: any) {
                            bulkEmailResultsRef.current.push({ studentName: sDisplayName, email: dest, success: false, error: sendErr?.message || 'Unknown error' });
                        }
                    } else {
                        bulkEmailResultsRef.current.push({ studentName: sDisplayName, email: '—', success: false, error: 'No parent email recorded' });
                    }
                }
            } catch (err) {
                console.error('Capture failed for:', captureReport.student_name, err);
            }

            if (cancelled) return;

            const next = idx + 1;
            captureIdx.current = next;

            if (next < captureQueue.current.length) {
                setCaptureReport(captureQueue.current[next]);
            } else {
                // Batch done
                setCaptureReport(null);
                setBatchProgress(null);

                if (mode === 'download') {
                    setIsBatchDownloading(false);
                    setSelectedIds(new Set());
                } else if (mode === 'email') {
                    setIsBulkEmailing(false);
                    setSelectedIds(new Set());
                    setBulkEmailResults([...bulkEmailResultsRef.current]);
                    setShowBulkEmailSummary(true);
                }
            }
        }, 450); // wait for DOM paint

        return () => { cancelled = true; clearTimeout(timer); };
    }, [captureReport]);

    // ── Navigate prev/next ─────────────────────────────────────────────────────
    async function navigateTo(idx: number) {
        if (idx < 0 || idx >= filtered.length) return;
        await loadStudentReport(filtered[idx]);
    }

    // ── Delete report ──────────────────────────────────────────────────────────
    async function handleDeleteReport() {
        if (!selectedReport) return;
        if (!confirm(`Delete this report for ${selectedReport.student_name ?? 'this student'}? This cannot be undone.`)) return;
        setIsDeletingReport(true);
        try {
            const res = await fetch(`/api/progress-reports/${selectedReport.id}`, { method: 'DELETE' });
            if (!res.ok) {
                const j = await res.json().catch(() => ({}));
                alert(j.error ?? 'Failed to delete report.');
                return;
            }
            // Remove from local map and clear selected
            if (selectedStudent) {
                setReportsMap(prev => {
                    const next = { ...prev };
                    delete next[selectedStudent.id];
                    return next;
                });
            }
            setSelectedReport(null);
        } finally {
            setIsDeletingReport(false);
        }
    }

    // ── Toggle Invoice ────────────────────────────────────────────────────────
    async function handlePublishToggle() {
        if (!selectedReport) return;
        setIsTogglingPublish(true);
        const nextVal = !selectedReport.is_published;
        try {
            const missing = nextVal ? progressReportPublishIssues(selectedReport as unknown as Record<string, unknown>) : [];
            if (missing.length) {
                alert(`This report is not finished yet:\n\n• ${missing.join('\n• ')}`);
                return;
            }
            const res = await fetch(`/api/progress-reports/${selectedReport.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    is_published: nextVal,
                    expected_updated_at: selectedReport.updated_at ?? null,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                alert(Array.isArray(json.issues) && json.issues.length
                    ? `This report is not finished yet:\n\n• ${json.issues.join('\n• ')}`
                    : json.error ?? 'The report could not be updated. Please try again.');
                return;
            }
            const updated = { ...selectedReport, ...json.data, is_published: nextVal };
            setSelectedReport(updated as StudentReport);
            if (selectedStudent) {
                setReportsMap(prev => ({ ...prev, [selectedStudent.id]: updated }));
            }
        } finally {
            setIsTogglingPublish(false);
        }
    }

    async function handleUnpublishAndEdit() {
        if (!selectedReport || !selectedStudent) return;
        if (!confirm('Unpublish this report and open Write? Family access to this version will pause until you publish it again.')) return;
        setIsTogglingPublish(true);
        try {
            const res = await fetch(`/api/progress-reports/${selectedReport.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    is_published: false,
                    expected_updated_at: selectedReport.updated_at ?? null,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                alert(json.error ?? 'The report could not be unlocked for editing.');
                return;
            }
            const updated = { ...selectedReport, ...json.data, is_published: false } as StudentReport;
            setSelectedReport(updated);
            setReportsMap(prev => ({ ...prev, [selectedStudent.id]: updated }));
            router.push(
                reportBuilderEditHref(
                    selectedStudent.id,
                    updated,
                    confirmedPeriod,
                    activeFilterClassId ?? selectedStudent.class_id,
                    activeFilterSchoolId ?? selectedStudent.school_id,
                ),
            );
        } finally {
            setIsTogglingPublish(false);
        }
    }

    async function handleInvoiceToggle() {
        if (!selectedReport) return;
        setIsTogglingInvoice(true);
        const nextVal = !(selectedReport as any).show_payment_notice;
        try {
            const res = await fetch(`/api/progress-reports/${selectedReport.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    show_payment_notice: nextVal,
                    expected_updated_at: selectedReport.updated_at ?? null,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                alert(json.error ?? 'Failed to toggle invoice.');
                return;
            }
            const updated = { ...selectedReport, ...json.data, show_payment_notice: nextVal };
            setSelectedReport(updated as StudentReport);
            if (selectedStudent) {
                setReportsMap(prev => ({ ...prev, [selectedStudent.id]: updated }));
            }
        } finally {
            setIsTogglingInvoice(false);
        }
    }

    // ── Print the in-page performance report (letterhead + student grade table) ──
    function handlePrintSummary() {
        setSelectedReport(null);
        setBulkPrintReports(null);
        setTimeout(() => window.print(), 80);
    }

    // ── Print group performance broadsheet (Official 6-Component WAEC / Host Papers PDF) ──
    async function handlePrintPerformanceSheet() {
        const db2 = createClient();
        const studentsToSheet = filtered.length > 0 ? filtered : students;
        if (studentsToSheet.length === 0) { alert('No students to print.'); return; }

        // The sheet prints the same report each row shows, so a learner who changed
        // class (or whose session label was typed differently) is not left blank.
        const shownReportIds = studentsToSheet
            .map(s => (termReportsMap[s.id]?.[0] ?? null)?.id as string | undefined)
            .filter((id): id is string => !!id);
        const byReport = !!confirmedPeriod;
        const sheetQuery = (batch: string[]) => db2
            .from('student_progress_reports')
            .select('student_id, course_name, report_term, theory_score, practical_score, attendance_score, participation_score, overall_score, overall_grade, engagement_metrics, is_published, instructor_name, updated_at')
            .in(byReport ? 'id' : 'student_id', batch)
            .order('is_published', { ascending: false })
            .order('updated_at', { ascending: false });
        const { data: allReports, error: sheetError } = await fetchRowsByIds<any>(
            byReport ? shownReportIds : studentsToSheet.map(s => s.id),
            sheetQuery,
        );
        if (sheetError) { alert('The results could not be loaded for printing. Please try again.'); return; }

        const fullRMap: Record<string, any> = {};
        (allReports ?? []).forEach(r => { if (!fullRMap[r.student_id]) fullRMap[r.student_id] = r; });
        const usesHostPapers = Object.values(fullRMap).some((report: any) => !!hostSchoolScoreboard(report?.engagement_metrics));
        const firstReport = Object.values(fullRMap)[0] as any;

        const ok = printClassMasterBroadsheet({
            students: studentsToSheet.map(s => ({
                id: s.id,
                full_name: s.full_name ?? 'Student',
                student_grade: (s as any).grade || fullRMap[s.id]?.student_grade || null,
                class_label: studentClassName(s) || null,
                school_name: studentSchoolName(s) || null,
                report: fullRMap[s.id] ?? null,
            })),
            term: confirmedPeriod?.term || firstReport?.report_term || null,
            academicYear: confirmedPeriod?.year || null,
            className: filterClass || null,
            courseName: firstReport?.course_name || null,
            schoolName: filterSchool || orgSettings?.org_name || 'Partner School',
            orgLogoUrl: orgSettings?.logo_url || '/logo.png',
            orgName: orgSettings?.org_name || 'Rillcod Technologies',
            instructorName: firstReport?.instructor_name || profile?.full_name || null,
            scoringMode: usesHostPapers ? 'host_papers' : 'rillcod_weighted',
        });
        if (!ok) { alert('Pop-up blocked. Please allow pop-ups for this site.'); }
    }

    // ── Loading screen ─────────────────────────────────────────────────────────
    if (authLoading || loading) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
    );

    // ── Render ─────────────────────────────────────────────────────────────────
    return (
        <>
        <style>{`@media print { @page { size: A4 portrait; margin: 0; } html, body { margin: 0 !important; padding: 0 !important; background: white !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } .print\\:hidden { display: none !important; } }`}</style>
        <div className="min-h-screen bg-background text-foreground mobile-page-root print:bg-white print:text-black print:min-h-0">

            {/* ══ Screen UI ══ */}
            <div className={cn(
                'print:hidden mx-auto max-w-[1400px] space-y-3 px-3 py-3 sm:px-6 lg:px-8',
                mobileReportFocus
                    ? ''
                    : 'pb-[calc(var(--app-sticky-actions-height)+0.75rem)] md:pb-6',
            )}>

                {isStaff && !mobileReportFocus ? (
                    <LearnerReportFlowStrip
                        current="publish"
                        compact={staffPeriodReady}
                        studentId={selectedStudent?.id}
                        classId={selectedReport?.class_id || activeFilterClassId}
                        schoolId={selectedReport?.school_id || activeFilterSchoolId}
                        courseId={selectedReport?.course_id}
                        reportId={selectedReport?.id}
                        term={selectedReport?.report_term || confirmedPeriod?.term}
                        period={selectedReport?.report_period || confirmedPeriod?.year}
                        from="results"
                    />
                ) : !isStaff ? (
                    <h1 className="text-lg font-extrabold tracking-tight">My Report Card</h1>
                ) : null}

                {isStaff && staffPeriodReady ? (
                    <>
                    <SessionCalendarRollNotice fromLabel={calendarRollFrom} />
                    {(!isViewingLiveSession || Boolean(selectedReport && confirmedPeriod && (selectedReport.report_term !== confirmedPeriod.term || selectedReport.report_period !== confirmedPeriod.year))) && (
                        <ReportSessionContextBanner
                            context="publish"
                            workingSession={{
                                term: selectedReport?.report_term || confirmedPeriod?.term,
                                period: selectedReport?.report_period || confirmedPeriod?.year,
                            }}
                            rosterSession={confirmedPeriod ? {
                                term: confirmedPeriod.term,
                                period: confirmedPeriod.year,
                            } : null}
                            reportSession={sessionFromReport(selectedReport)}
                            showCalendarNow={false}
                        />
                    )}
                    </>
                ) : null}

                {/* Mobile immersive: compact Progress Reports chrome with Prev/Next + 1-tap PDF */}
                {mobileReportFocus && (
                    <div className="sticky top-[var(--app-header-height,0px)] z-30 -mx-3 border-b border-border bg-background/95 px-3 py-2 backdrop-blur lg:hidden">
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={returnToProgressReportsRoster}
                                className="flex h-9 flex-shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-foreground touch-manipulation"
                            >
                                <ArrowLeftIcon className="h-3.5 w-3.5" />
                                Roster
                            </button>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-extrabold text-foreground">
                                    {selectedReport?.student_name ?? selectedStudent?.full_name ?? 'Student'}
                                </p>
                                <p className="truncate text-[10px] text-muted-foreground">
                                    {[
                                        confirmedPeriod ? `${confirmedPeriod.term} · ${confirmedPeriod.year}` : null,
                                        selectedReport?.course_name,
                                    ].filter(Boolean).join(' · ')}
                                </p>
                            </div>
                            {filtered.length > 1 && (
                                <div className="flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shrink-0">
                                    <button
                                        type="button"
                                        aria-label="Previous student"
                                        onClick={() => navigateTo(currentIdx - 1)}
                                        disabled={currentIdx <= 0 || loadingReport}
                                        className="flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-muted disabled:opacity-25 touch-manipulation"
                                    >
                                        <ArrowLeftIcon className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="px-1 text-[10px] font-black tabular-nums text-muted-foreground">
                                        {currentIdx + 1}/{filtered.length}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label="Next student"
                                        onClick={() => navigateTo(currentIdx + 1)}
                                        disabled={currentIdx >= filtered.length - 1 || loadingReport}
                                        className="flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-muted disabled:opacity-25 touch-manipulation"
                                    >
                                        <ArrowRightIcon className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            )}
                            {selectedReport && (
                                <button
                                    type="button"
                                    aria-label="Download PDF"
                                    onClick={downloadSinglePDF}
                                    disabled={isDownloadingPdf}
                                    className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm disabled:opacity-50 touch-manipulation"
                                >
                                    {isDownloadingPdf
                                        ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                                        : <ArrowDownTrayIcon className="h-4 w-4" />}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* ── Unified Step 3 Operations Bar (hidden on mobile while a report is open) ── */}
                <div className={cn(
                    'flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between',
                    mobileReportFocus && 'hidden lg:flex',
                )}>
                    {!isStaff ? (
                        <h1 className="truncate text-base font-extrabold tracking-tight sm:text-lg">My Report Card</h1>
                    ) : (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-black text-muted-foreground">
                                <ClockIcon className="h-3.5 w-3.5 text-primary" />
                                Term:
                            </span>
                            <select
                                aria-label="Term"
                                value={periodDraft.term}
                                onChange={e => applyRosterPeriod({ year: periodDraft.year, term: e.target.value })}
                                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                            >
                                <option value="">Term</option>
                                {REPORT_TERMS.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            <select
                                aria-label="Academic year"
                                value={periodDraft.year}
                                onChange={e => applyRosterPeriod({ year: e.target.value, term: periodDraft.term })}
                                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                            >
                                <option value="">Academic year</option>
                                {periodDraft.year && !academicYearOptions().includes(periodDraft.year) && (
                                    <option value={periodDraft.year}>{periodDraft.year}</option>
                                )}
                                {academicYearOptions().map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                            {(() => {
                                const liveQs = recentQuickSessions[0];
                                const prevQs = recentQuickSessions[1];
                                if (isViewingLiveSession && prevQs) {
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => applyRosterPeriod({ year: prevQs.periodLabel, term: prevQs.termLabel })}
                                            className="min-h-9 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                                        >
                                            ← {prevQs.termLabel}
                                        </button>
                                    );
                                }
                                if (!isViewingLiveSession && liveQs) {
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => applyRosterPeriod({ year: liveQs.periodLabel, term: liveQs.termLabel })}
                                            className="min-h-9 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-black text-primary-foreground hover:opacity-90"
                                        >
                                            Current ({liveQs.termLabel})
                                        </button>
                                    );
                                }
                                return null;
                            })()}
                            {isViewingLiveSession && staffPeriodReady && (
                                <button
                                    type="button"
                                    onClick={() => setShowAllSessionsRoster(v => !v)}
                                    className={`inline-flex min-h-8 items-center rounded-full border px-2.5 py-0.5 text-[10px] font-black transition-colors ${
                                        showAllSessionsRoster
                                            ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                            : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                                    }`}
                                    title="Switch between confirmed current-session students and all historical students"
                                >
                                    {showAllSessionsRoster ? `All Sessions (${students.length})` : `${currentSessionBoundary.periodLabel} Only`}
                                </button>
                            )}
                        </div>
                    )}

                    {isStaff && (
                        <div className="flex flex-wrap items-center gap-2">
                            {isEditor && staffPeriodReady && stats.draft > 0 && (
                                <button
                                    type="button"
                                    onClick={handleBulkPublish}
                                    disabled={bulkPublishing}
                                    title="Publish every draft report at once"
                                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-all hover:bg-emerald-800 disabled:opacity-50"
                                >
                                    <CheckIcon className="h-4 w-4" />
                                    <span className="whitespace-nowrap">{bulkPublishing ? 'Publishing…' : `Publish Drafts (${selectedIds.size > 0 ? filtered.filter(s => selectedIds.has(s.id)).reduce((n, s) => n + draftsOf(s.id).length, 0) : stats.draftReports})`}</span>
                                </button>
                            )}
                            {isStaff && selectedIds.size > 0 && (
                                <>
                                    <button
                                        onClick={startBatchDownload}
                                        disabled={isBatchDownloading || isBulkPrinting || isBulkEmailing}
                                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2.5 text-xs font-bold text-white transition-all hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        {isBatchDownloading
                                            ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            : <ArrowDownTrayIcon className="h-4 w-4" />}
                                        <span className="whitespace-nowrap">
                                            {isBatchDownloading && batchProgress
                                                ? `${batchProgress.current}/${batchProgress.total}`
                                                : `Export ${selectedIds.size}`}
                                        </span>
                                    </button>
                                    <button
                                        onClick={sendBulkReportEmails}
                                        disabled={isBulkEmailing || isBatchDownloading || isBulkPrinting}
                                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2.5 text-xs font-bold text-white transition-all hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        {isBulkEmailing
                                            ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                            : <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                                        <span className="whitespace-nowrap">
                                            {isBulkEmailing && batchProgress
                                                ? `${batchProgress.current}/${batchProgress.total}`
                                                : `Email ${selectedIds.size}`}
                                        </span>
                                    </button>
                                </>
                            )}
                            {isStaff && staffPeriodReady && students.length > 0 && (() => {
                                const readyIds = filtered.filter((s) => Boolean(reportsMap[s.id]?.id)).map((s) => s.id);
                                const targetIds = readyIds.length > 0 ? readyIds : filtered.map((s) => s.id);
                                return (
                                    <button
                                        type="button"
                                        onClick={() => startBulkPrint(targetIds)}
                                        disabled={isBulkPrinting || isBatchDownloading || targetIds.length === 0}
                                        title={readyIds.length > 0 ? `Print all ${readyIds.length} ready report card(s)` : `Print filtered (${filtered.length})`}
                                        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                                    >
                                        <PrinterIcon className="h-4 w-4 text-primary shrink-0" />
                                        <span className="whitespace-nowrap">
                                            {isBulkPrinting ? 'Preparing…' : `Print Ready (${targetIds.length})`}
                                        </span>
                                    </button>
                                );
                            })()}
                            {staffPeriodReady && (
                                <details className="relative">
                                    <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted marker:content-none">
                                        <span>More</span>
                                        <span className="text-[10px] opacity-60">▾</span>
                                    </summary>
                                    <div className="absolute right-0 z-40 mt-1.5 w-52 rounded-xl border border-border bg-card p-1.5 shadow-xl space-y-1">
                                        {students.length > 0 && (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={filtered.length === 0}
                                                    onClick={() => setNamesOpen(true)}
                                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                                                >
                                                    <PrinterIcon className="h-4 w-4 text-primary shrink-0" />
                                                    <span>Print names ({filtered.length})</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handlePrintPerformanceSheet}
                                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted"
                                                >
                                                    <DocumentTextIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                    <span>Class Broadsheet</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handlePrintSummary}
                                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted"
                                                >
                                                    <DocumentTextIcon className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                                                    <span>Summary Sheet</span>
                                                </button>
                                            </>
                                        )}
                                        <Link
                                            href={`/dashboard/card-studio?view=roster${filterClass ? `&class_id=${encodeURIComponent(filterClass)}` : ''}${filterSchool ? `&school=${encodeURIComponent(filterSchool)}` : ''}`}
                                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-foreground hover:bg-muted"
                                        >
                                            <DocumentTextIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                            <span>RC Result Cards</span>
                                        </Link>
                                        <Link
                                            href="/dashboard/school-reports"
                                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-foreground hover:bg-muted"
                                        >
                                            <AcademicCapIcon className="h-4 w-4 text-primary shrink-0" />
                                            <span>School Reports</span>
                                        </Link>
                                        {isEditor && filtered.some((s) => Boolean(reportsMap[s.id]?.id)) && (
                                            <>
                                                <div className="my-1 border-t border-border" />
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        const detailsEl = e.currentTarget.closest('details');
                                                        if (detailsEl) detailsEl.open = false;
                                                        // Smart default: if currently on First Term 2026/2027, suggest Third Term 2025/2026
                                                        const curTerm = confirmedPeriod?.term || periodDraft.term;
                                                        const curYear = confirmedPeriod?.year || periodDraft.year;
                                                        if (curTerm === 'First Term' && /^\d{4}\/\d{4}$/.test(curYear)) {
                                                            const startYr = parseInt(curYear.split('/')[0], 10);
                                                            setInlineFixTerm('Third Term');
                                                            setInlineFixYear(`${startYr - 1}/${startYr}`);
                                                        } else {
                                                            setInlineFixTerm(curTerm === 'Third Term' ? 'Second Term' : 'Third Term');
                                                            setInlineFixYear(curYear || '2025/2026');
                                                        }
                                                        setShowInlineTermFix(true);
                                                    }}
                                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/10"
                                                >
                                                    <ClockIcon className="h-4 w-4 shrink-0" />
                                                    <span>Fix Term / Session…</span>
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </details>
                            )}
                        </div>
                    )}

                </div>

                {/* ── Quiet On-Demand Inline Term / Session Fix Strip (only visible when opened from More ▾) ── */}
                {showInlineTermFix && isEditor && (() => {
                    const selectedReportIds = [...selectedIds]
                        .map((sid) => reportsMap[sid]?.id)
                        .filter((rid): rid is string => Boolean(rid));
                    const visibleReportIds = filtered
                        .map((s) => reportsMap[s.id]?.id)
                        .filter((rid): rid is string => Boolean(rid));
                    const targetReportIds = selectedReportIds.length > 0 ? selectedReportIds : visibleReportIds;
                    const scopeLabel = selectedReportIds.length > 0
                        ? `${selectedReportIds.length} selected report${selectedReportIds.length === 1 ? '' : 's'}`
                        : `${visibleReportIds.length} filtered report${visibleReportIds.length === 1 ? '' : 's'}${filterSchool ? ` (${filterSchool})` : ''}`;
                    const fromPeriodLabel = [confirmedPeriod?.term, confirmedPeriod?.year].filter(Boolean).join(' ');
                    const yearChoices = Array.from(new Set([inlineFixYear, ...academicYearOptions()])).filter(Boolean);

                    return (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-black text-amber-900 dark:text-amber-200">
                                    Move {scopeLabel}
                                </span>
                                {fromPeriodLabel && (
                                    <span className="text-muted-foreground font-semibold">
                                        from {fromPeriodLabel} →
                                    </span>
                                )}
                                <select
                                    aria-label="Correct target term"
                                    value={inlineFixTerm}
                                    onChange={(e) => setInlineFixTerm(e.target.value)}
                                    className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                                >
                                    {REPORT_TERMS.map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                                <select
                                    aria-label="Correct target academic session"
                                    value={inlineFixYear}
                                    onChange={(e) => setInlineFixYear(e.target.value)}
                                    className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                                >
                                    {yearChoices.map((y) => (
                                        <option key={y} value={y}>{y}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={movingInlineTerm || targetReportIds.length === 0}
                                    onClick={async () => {
                                        if (targetReportIds.length === 0) return;
                                        const ok = window.confirm(
                                            `Move ${scopeLabel} from ${fromPeriodLabel || 'current term'} to ${inlineFixTerm} ${inlineFixYear}?`,
                                        );
                                        if (!ok) return;
                                        setMovingInlineTerm(true);
                                        try {
                                            const res = await fetch('/api/reports/reassign-period', {
                                                method: 'POST',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({
                                                    reportIds: targetReportIds,
                                                    targetTerm: inlineFixTerm,
                                                    targetPeriod: inlineFixYear,
                                                    fromLabel: fromPeriodLabel,
                                                }),
                                            });
                                            const json = await res.json().catch(() => ({}));
                                            if (!res.ok) throw new Error(json.error || 'Could not move reports');
                                            toast.success(`Moved ${json.movedCount} report${json.movedCount === 1 ? '' : 's'} to ${inlineFixTerm} ${inlineFixYear}`);
                                            setShowInlineTermFix(false);
                                            setSelectedIds(new Set());
                                            applyRosterPeriod({ year: inlineFixYear, term: inlineFixTerm });
                                            setRefreshTick((t) => t + 1);
                                        } catch (err: any) {
                                            toast.error(err?.message || 'Could not move reports');
                                        } finally {
                                            setMovingInlineTerm(false);
                                        }
                                    }}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-3 py-1 text-xs font-black text-white disabled:opacity-50 transition-colors"
                                >
                                    {movingInlineTerm ? 'Moving…' : `Move ${targetReportIds.length} Report${targetReportIds.length === 1 ? '' : 's'}`}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowInlineTermFix(false)}
                                    className="inline-flex min-h-8 items-center rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-muted-foreground hover:text-foreground"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    );
                })()}

                {/* ── What happened to the last "Publish Drafts" ── */}
                {bulkResult && (
                    <section aria-label="Publishing result" className="rounded-xl border border-border bg-card p-4 text-foreground print:hidden">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-sm font-bold">
                                    {bulkResult.published} published
                                    {bulkResult.failures.length > 0 && `, ${bulkResult.failures.length} still need${bulkResult.failures.length === 1 ? 's' : ''} work`}
                                </p>
                                {bulkResult.alerts > 0 && (
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        {bulkResult.alerts} family message{bulkResult.alerts === 1 ? ' was' : 's were'} not sent yet and will be tried again.
                                    </p>
                                )}
                            </div>
                            <button type="button" onClick={() => setBulkResult(null)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted">Close</button>
                        </div>
                        {bulkResult.failures.length > 0 && (
                            <ul className="mt-3 max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                                {bulkResult.failures.map((item) => {
                                    const student = students.find((s) => draftsOf(s.id).some((r) => r.id === item.id));
                                    return (
                                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm font-semibold">{item.student_name || 'Student'}</p>
                                                <p className="text-xs leading-5 text-muted-foreground">{item.issues.join(' ')}</p>
                                            </div>
                                            {student && (
                                                <button type="button" onClick={() => void loadStudentReport(student)} className="min-h-9 rounded-lg border border-primary/40 px-3 text-xs font-bold text-primary hover:bg-primary/10">
                                                    Open
                                                </button>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                )}

                {/* ── Batch progress bar ── */}
                {batchProgress && (
                    <div className={`border rounded-xl px-5 py-4 ${batchProgress.mode === 'print' ? 'bg-violet-500/10 border-violet-500/20' : batchProgress.mode === 'email' ? 'bg-blue-500/10 border-blue-500/20' : 'bg-emerald-500/10 border-emerald-500/20'}`}>
                        <div className="flex items-center justify-between mb-2">
                            <p className={`font-bold text-sm ${batchProgress.mode === 'print' ? 'text-violet-700 dark:text-violet-300' : batchProgress.mode === 'email' ? 'text-blue-700 dark:text-blue-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                                {batchProgress.mode === 'print'
                                    ? `Building print PDF — ${batchProgress.current} of ${batchProgress.total} rendered`
                                    : batchProgress.mode === 'email'
                                    ? `Emailing reports — ${batchProgress.current} of ${batchProgress.total} sent`
                                    : `Generating PDFs — ${batchProgress.current} of ${batchProgress.total} complete`}
                            </p>
                            <span className={`font-black text-sm ${batchProgress.mode === 'print' ? 'text-violet-600 dark:text-violet-400' : batchProgress.mode === 'email' ? 'text-blue-600 dark:text-blue-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                {Math.round((batchProgress.current / batchProgress.total) * 100)}%
                            </span>
                        </div>
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all duration-300 ${batchProgress.mode === 'print' ? 'bg-violet-500' : batchProgress.mode === 'email' ? 'bg-blue-500' : 'bg-emerald-500'}`}
                                style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%` }}
                            />
                        </div>
                        <p className={`text-xs mt-2 ${batchProgress.mode === 'print' ? 'text-violet-700/50 dark:text-violet-300/50' : batchProgress.mode === 'email' ? 'text-blue-700/50 dark:text-blue-300/50' : 'text-emerald-700/50 dark:text-emerald-300/50'}`}>
                            {batchProgress.mode === 'print'
                                ? 'Rendering each report — combined PDF will open for printing when done.'
                                : batchProgress.mode === 'email'
                                ? 'Sending each report PDF to the parent email on file. Do not navigate away.'
                                : 'Files are saved one at a time. Allow each download to complete.'}
                        </p>
                    </div>
                )}

                {isStaff && !staffPeriodReady && (
                    <div className="bg-card border border-dashed border-border rounded-3xl p-8 sm:p-12 text-center">
                        <AcademicCapIcon className="w-14 h-14 mx-auto text-muted-foreground/40 mb-4" />
                        <h2 className="text-lg font-black text-foreground">Confirm Academic Year And Term</h2>
                        <p className="text-sm text-muted-foreground mt-2 max-w-xl mx-auto">
                            Select the exact academic year and term above. The centre will then load only matching reports, so reports from other terms cannot mix into printing, export, or parent email workflows.
                        </p>
                    </div>
                )}

                {/* ── Admin Partner School Term Readiness Board ── */}
                {profile?.role === 'admin' && staffPeriodReady && !mobileReportFocus && students.length > 0 && (
                    <AdminTermReadinessBoard
                        summary={buildSchoolTermReadiness({
                            students,
                            reportsMap,
                            resolveSchoolName: (stu) => studentSchoolName(stu),
                            resolveTeacherName: (stu: any) => stu.classes?.teacher?.full_name ?? null,
                        })}
                        activeSchoolFilter={filterSchool}
                        term={confirmedPeriod?.term}
                        period={confirmedPeriod?.year}
                        onSelectSchool={(schoolName) => {
                            setFilterSchool(schoolName);
                            setFilterClass('');
                        }}
                    />
                )}

                {/* ── Main layout ── */}
                {staffPeriodReady && (
                <div className={isStaff ? 'flex flex-col lg:flex-row gap-5 items-start' : ''}>
                    
                    {/* ══ Sidebar — staff only ══ */}
                    {isStaff && (
                        <div className={`w-full lg:w-[320px] flex-shrink-0 space-y-3 lg:sticky lg:top-6 ${showSidebar ? 'block' : 'hidden lg:block'}`}>

                            {/* Single unified search + status pills */}
                            <div className="space-y-2">
                                <div className="relative">
                                    <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                                    <input
                                        aria-label="Search students"
                                        type="text"
                                        placeholder="Search name, class, or school…"
                                        value={search}
                                        onChange={e => setSearch(e.target.value)}
                                        className="w-full pl-9 pr-8 py-2.5 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors"
                                    />
                                    {search && (
                                        <button
                                            type="button"
                                            aria-label="Clear search"
                                            onClick={() => setSearch('')}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                        >
                                            <XMarkIcon className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                                <div className="grid grid-cols-4 gap-1">
                                    {([
                                        { key: 'all', label: `All (${students.length})` },
                                        { key: 'published', label: `Pub (${stats.published})` },
                                        { key: 'draft', label: `Draft (${stats.draft})` },
                                        { key: 'none', label: `New (${stats.none})` },
                                    ] as const).map((pill) => {
                                        const active = filterStatus === pill.key;
                                        return (
                                            <button
                                                key={pill.key}
                                                type="button"
                                                onClick={() => setFilterStatus(pill.key)}
                                                className={`min-h-8 rounded-lg border px-1.5 py-1 text-[10px] font-black transition-colors truncate ${
                                                    active
                                                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                                        : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                                                }`}
                                            >
                                                {pill.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="space-y-2">
                              <details className="group rounded-xl border border-border bg-card/40" open={Boolean(filterSchool || filterClass || filterGrade || filterParentEmail !== 'all' || filterTeacher || filterDateFrom || filterDateTo)}>
                                <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-black text-muted-foreground transition-colors hover:text-foreground">
                                  <span className="flex items-center gap-2">
                                    Filters &amp; sorting
                                    {anyFilterActive && (
                                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-black text-primary">on</span>
                                    )}
                                  </span>
                                  <span className="text-[10px] opacity-60 transition-transform group-open:rotate-180">▼</span>
                                </summary>
                                <div className="space-y-2 px-3 pb-3">
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                    <select
                                        aria-label="Filter by school"
                                        value={filterSchool}
                                        onChange={e => { setFilterSchool(e.target.value); setFilterClass(''); setFilterGrade(''); }}
                                        title="School"
                                        className={selectCls}
                                    >
                                        <option value="">All schools</option>
                                        {distinctSchools.map(s => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                    <select aria-label="Filter by class" value={filterClass} onChange={e => setFilterClass(e.target.value)} title="Section / cohort" className={selectCls}>
                                        <option value="">All classes</option>
                                        {distinctClasses.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <select aria-label="Filter by grade" value={filterGrade} onChange={e => setFilterGrade(e.target.value)} title="Grade / class level" className={selectCls}>
                                        <option value="">All grades</option>
                                        {distinctGrades.map(g => <option key={g} value={g}>{g}</option>)}
                                    </select>
                                    <select aria-label="Filter by parent email" value={filterParentEmail} onChange={e => setFilterParentEmail(e.target.value as 'all' | 'has' | 'missing')} title="Parent email on file" className={selectCls}>
                                        <option value="all">Email: all</option>
                                        <option value="has">✓ Has email</option>
                                        <option value="missing">⚠ Missing email</option>
                                    </select>
                                </div>
                                <div className="flex items-center justify-end">
                                    <button
                                        type="button"
                                        onClick={clearFilters}
                                        disabled={!anyFilterActive}
                                        className="min-h-8 w-full rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-bold text-muted-foreground shadow-sm transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                                    >
                                        Clear filters
                                    </button>
                                </div>
                                {profile?.role === 'admin' && distinctTeachers.length > 0 && (
                                    <select value={filterTeacher} onChange={e => setFilterTeacher(e.target.value)} title="Filter by class teacher" className={selectCls}>
                                        <option value="">All teachers</option>
                                        {distinctTeachers.map(([tid, tname]) => <option key={tid} value={tid}>{tname}</option>)}
                                    </select>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowMoreFilters(v => !v)}
                                    className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                                >
                                    <span>More filters · date &amp; sort</span>
                                    <span className="text-muted-foreground/70">{showMoreFilters ? 'Hide' : 'Show'}</span>
                                </button>
                                {showMoreFilters && (
                                    <div className="space-y-2 rounded-lg border border-border bg-muted/10 p-2">
                                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                                            <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground whitespace-nowrap">Date by</span>
                                            <select value={dateBasis} onChange={e => setDateBasis(e.target.value as 'report' | 'system')} title="Which date to filter and sort by" className={`${selectCls} flex-1`}>
                                                <option value="report">Report date (teacher-set)</option>
                                                <option value="system">System date (created/updated)</option>
                                            </select>
                                        </div>
                                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                            <label className="flex items-center gap-1.5">
                                                <span className="w-8 text-[11px] font-black uppercase tracking-wider text-muted-foreground">From</span>
                                                <input type="date" value={filterDateFrom} max={filterDateTo || undefined} onChange={e => setFilterDateFrom(e.target.value)} title="Date from" className={`${selectCls} flex-1`} />
                                            </label>
                                            <label className="flex items-center gap-1.5">
                                                <span className="w-8 text-[11px] font-black uppercase tracking-wider text-muted-foreground">To</span>
                                                <input type="date" value={filterDateTo} min={filterDateFrom || undefined} onChange={e => setFilterDateTo(e.target.value)} title="Date to" className={`${selectCls} flex-1`} />
                                            </label>
                                        </div>
                                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                                            <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground whitespace-nowrap">Sort by</span>
                                            <select value={sortBy} onChange={e => setSortBy(e.target.value as 'name' | 'grade' | 'score' | 'status' | 'school' | 'date')} title="Sort the student list" className={`${selectCls} flex-1`}>
                                                <option value="name">Name</option>
                                                <option value="grade">Class / Grade</option>
                                                <option value="score">Score (High → Low)</option>
                                                <option value="status">Report status (needs first)</option>
                                                <option value="school">School</option>
                                                <option value="date">Report date</option>
                                            </select>
                                            <button
                                                onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                                                title={sortDir === 'asc' ? 'Ascending (A→Z / oldest first)' : 'Descending (Z→A / newest first)'}
                                                className="min-h-8 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-black text-muted-foreground shadow-sm transition-colors hover:border-primary/50 hover:text-foreground"
                                            >
                                                {sortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                                </div>
                              </details>
                                {/* Kept outside the fold: this is the answer to what the
                                    filters did, and is useless hidden behind them. */}
                                {anyFilterActive && (
                                    <p className="px-1 text-[11px] text-muted-foreground">
                                        {filtered.length} of {termList.length} students match
                                    </p>
                                )}
                            </div>

                            {/* Grade Distribution (desktop sidebar; hidden on mobile so student names start immediately) */}
                            <div className="hidden lg:block">
                                <GradeDistribution students={filtered} reportsMap={reportsMap} />
                            </div>

                            {/* Select-all bar */}
                            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-2.5 py-1.5">
                                <button
                                    onClick={toggleSelectAll}
                                    className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
                                >
                                    <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border transition-colors ${selectedIds.size === filtered.length && filtered.length > 0 ? 'border-primary bg-primary' : 'border-border hover:border-primary'}`}>
                                        {selectedIds.size === filtered.length && filtered.length > 0 && (
                                            <CheckIcon className="h-3 w-3 text-primary-foreground" />
                                        )}
                                    </span>
                                    {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select all'}
                                </button>
                                <span className="text-[11px] text-muted-foreground">{filtered.length} shown</span>
                            </div>

                            {/* Parent email legend (desktop) */}
                            <div className="hidden lg:flex items-center gap-3 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-emerald-500" /> Parent email</span>
                                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-orange-500" /> No email</span>
                            </div>

                            {/* Student list */}
                            {termLoadError && (
                                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
                                    <p>{termLoadError} Saved results have not changed.</p>
                                    <button type="button" onClick={() => setRefreshTick(n => n + 1)} className="min-h-11 rounded-md border border-border bg-card px-3 font-medium">Try again</button>
                                </div>
                            )}
                            {filterNotice && (
                                <div role="status" className="flex items-start justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs text-foreground">
                                    <p>{filterNotice}</p>
                                    <button type="button" onClick={() => setFilterNotice(null)} className="shrink-0 font-bold underline">OK</button>
                                </div>
                            )}
                            {!termLoadError && unloadedGradeIds.size > 0 && (
                                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                                    <p>Some grades could not be loaded. Saved results have not changed.</p>
                                    <button type="button" onClick={() => setRefreshTick(n => n + 1)} className="min-h-11 rounded-md border border-border bg-card px-3 font-medium">Retry grades</button>
                                </div>
                            )}
                            <div className="space-y-1.5 lg:max-h-[calc(100vh-280px)] lg:overflow-y-auto lg:pr-0.5">
                                {filtered.length === 0 && !termLoadError && (
                                    <p className="py-8 text-center text-sm text-muted-foreground">
                                        {anyFilterActive
                                            ? 'No student matches these filters.'
                                            : isViewingLiveSession
                                                ? 'No students found.'
                                                : `No results were recorded for ${confirmedPeriod?.term ?? 'this term'} ${confirmedPeriod?.year ?? ''}.`}
                                    </p>
                                )}
                                {filtered.map(s => {
                                    const r = reportsMap[s.id];
                                    const isActive = selectedStudent?.id === s.id;
                                    const isChecked = selectedIds.has(s.id);
                                    const cls = studentClassName(s) || undefined;
                                    const sch = studentSchoolName(s) || undefined;
                                    const hasParentEmail = !!(s as any).parent_email;

                                    return (
                                        <div
                                            key={s.id}
                                            onClick={() => loadStudentReport(s, filterStatus === 'draft' ? draftsOf(s.id)[0]?.id : null)}
                                            className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 lg:p-2 transition-all ${isActive ? 'border-primary/40 bg-primary/20' : 'border-border bg-card shadow-sm hover:bg-muted'}`}
                                        >
                                            <button
                                                onClick={e => toggleSelect(s.id, e)}
                                                className={`flex h-5 w-5 lg:h-4 lg:w-4 flex-shrink-0 items-center justify-center rounded border transition-colors ${isChecked ? 'border-primary bg-primary' : 'border-border hover:border-primary'}`}
                                            >
                                                {isChecked && <CheckIcon className="h-3 w-3 text-primary-foreground" />}
                                            </button>

                                            <div className="relative flex-shrink-0">
                                                <div className="flex h-8 w-8 lg:h-7 lg:w-7 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary text-[11px] font-black text-primary-foreground">
                                                    {s.full_name ? s.full_name[0].toUpperCase() : '?'}
                                                </div>
                                                <span
                                                    title={hasParentEmail ? `Parent email: ${(s as any).parent_email}` : 'No parent email on file'}
                                                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 lg:h-2 lg:w-2 rounded-full border-2 border-card ${hasParentEmail ? 'bg-emerald-500' : 'bg-orange-500'}`}
                                                />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-start gap-2">
                                                    <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-foreground">{s.full_name ?? 'Unknown'}</p>
                                                    {r?.overall_grade && (!automaticResultHasNoEvidence(r) || r.is_published) && (
                                                        <span aria-label={`Grade ${r.overall_grade}`} className="shrink-0 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">{r.overall_grade}</span>
                                                    )}
                                                </div>
                                                <p className="truncate text-[11px] text-muted-foreground mt-0.5">
                                                    {[cls, sch].filter(Boolean).join(' · ') || s.email}
                                                </p>
                                                {movedTo(s) && (
                                                    <p className="truncate text-[11px] font-medium text-sky-700 dark:text-sky-300">Now in {movedTo(s)}</p>
                                                )}
                                            </div>

                                            <div className="flex flex-shrink-0 flex-col items-end gap-0.5">
                                                {r ? (
                                                    <>
                                                        <ResultStatusBadges report={r} />
                                                        {r.is_published === true && reportFlags(termReportsMap[s.id] ?? []).drafts > 0 && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => { e.stopPropagation(); void loadStudentReport(s, draftsOf(s.id)[0]?.id); }}
                                                                title={`Open draft: ${draftsOf(s.id).map((d) => d.course_name).filter(Boolean).join(', ')}`}
                                                                className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300"
                                                            >
                                                                + {draftsOf(s.id).length} draft
                                                            </button>
                                                        )}
                                                    </>
                                                ) : (
                                                    <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-black uppercase text-muted-foreground">
                                                        {unloadedGradeIds.has(s.id) ? 'Grade unavailable' : 'No report'}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* ══ Report panel ══ */}
                    <div className={cn(
                        'min-w-0 flex-1 w-full',
                        // On mobile roster mode, only show the list (student stays highlighted).
                        isStaff && showSidebar && 'hidden lg:block',
                    )}>
                        {(selectedStudent || !isStaff) ? (

                            (loadingReport || selectedReport) ? (
                                <div className={cn(
                                    'border border-border rounded-xl overflow-hidden shadow-2xl flex flex-col',
                                    mobileReportFocus && 'min-h-[calc(100dvh-var(--app-header-height,3.5rem)-var(--app-bottom-nav-height,4rem)-4.5rem)]',
                                )}>

                                    {/* Action bar */}
                                    <div className="flex flex-col gap-2.5 border-b border-border bg-card px-3 py-3">
                                        <div className={cn('min-w-0 flex-1 items-center gap-1.5', mobileReportFocus ? 'hidden lg:flex' : 'flex')}>
                                            {isStaff && !mobileReportFocus && (
                                                <button
                                                    onClick={returnToProgressReportsRoster}
                                                    className="flex min-h-11 flex-shrink-0 items-center gap-1 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted lg:hidden"
                                                >
                                                    <ArrowLeftIcon className="h-3 w-3" />
                                                    All reports
                                                </button>
                                            )}
                                            <DocumentTextIcon className="hidden h-3.5 w-3.5 flex-shrink-0 text-primary sm:block" />
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-xs font-bold text-foreground sm:text-sm">
                                                    {selectedReport?.student_name ?? selectedStudent?.full_name ?? 'Student'}
                                                </p>
                                                {selectedReport && (
                                                    <p className="truncate text-[10px] text-muted-foreground">
                                                        {[selectedReport.course_name, selectedReport.report_term, selectedReport.section_class]
                                                            .filter(Boolean).join(' · ')}
                                                    </p>
                                                )}
                                            </div>
                                            {selectedReport && (
                                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                    <ResultStatusBadges report={selectedReport} />
                                                </div>
                                            )}
                                        </div>

                                        {!loadingReport && reportToDisplay && <PublishedResultSummary report={reportToDisplay} />}
                                        {!loadingReport && isEditor && selectedReport && !selectedReport.is_published && (() => {
                                            const missing = progressReportPublishIssues(selectedReport as unknown as Record<string, unknown>);
                                            return missing.length ? (
                                                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-amber-950 dark:text-amber-100 print:hidden">
                                                    <p className="text-sm font-bold">Before you can publish</p>
                                                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm leading-6">
                                                        {missing.map((issue) => <li key={issue}>{issue}</li>)}
                                                    </ul>
                                                </div>
                                            ) : (
                                                <p className="rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-900 dark:text-emerald-100 print:hidden">
                                                    Ready to publish. The family cannot see it until you do.
                                                </p>
                                            );
                                        })()}
                                        <div aria-label="Report actions" className="flex flex-wrap items-center gap-2 [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:text-sm [&_a]:min-h-11 [&_a]:text-sm">
                                            {reportHistory.length > 1 && (
                                                <label className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-3 sm:w-auto sm:min-w-[16rem]">
                                                    <ClockIcon className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                                                    <span className="text-sm text-muted-foreground">Report</span>
                                                    <select
                                                        disabled={loadingReport}
                                                        value={selectedReport?.id ?? ''}
                                                        onChange={(e) => pickReport(reportHistory.find(x => x.id === e.target.value) ?? null)}
                                                        className="h-8 min-w-0 flex-1 cursor-pointer bg-transparent text-[11px] font-bold text-foreground outline-none"
                                                        title="Open another report for this student"
                                                        aria-label="Open another report for this student"
                                                    >
                                                        {reportHistory.map(r => (
                                                            <option key={r.id} value={r.id} className="bg-card text-foreground">{reportLabel(r)}</option>
                                                        ))}
                                                    </select>
                                                </label>
                                            )}

                                            {isStaff && currentIdx >= 0 && (
                                                <div className={cn('min-h-11 items-center gap-1 rounded-md border border-border bg-card px-1', mobileReportFocus ? 'hidden lg:flex' : 'flex')}>
                                                    <button
                                                        onClick={() => navigateTo(currentIdx - 1)}
                                                        disabled={currentIdx <= 0 || loadingReport}
                                                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-20"
                                                        title="Previous student"
                                                    >
                                                        <ArrowLeftIcon className="h-3 w-3" />
                                                    </button>
                                                    <span className="min-w-[2.75rem] px-0.5 text-center text-[10px] font-black tracking-tighter text-muted-foreground">{currentIdx + 1}/{filtered.length}</span>
                                                    <button
                                                        onClick={() => navigateTo(currentIdx + 1)}
                                                        disabled={currentIdx >= filtered.length - 1 || loadingReport}
                                                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-20"
                                                        title="Next student"
                                                    >
                                                        <ArrowRightIcon className="h-3 w-3" />
                                                    </button>
                                                </div>
                                            )}

                                            <ReportAppearanceControls template={template} style={modernTemplateId} onTemplateChange={setTemplate} onStyleChange={setModernTemplateId}
                                                everyone={{ ...cardFormats, period: reportToDisplay?.report_period, term: reportToDisplay?.report_term, isAdmin: profile?.role === 'admin' }} />

                                            {isEditor && (selectedStudent || selectedReport) && (
                                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                                    {selectedReport && (
                                                        <button
                                                            onClick={handlePublishToggle}
                                                            disabled={isTogglingPublish}
                                                            title={selectedReport.is_published ? 'Unpublish report before making corrections' : 'Publish report — makes it visible to student'}
                                                            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black uppercase tracking-wide transition-all disabled:opacity-50 ${selectedReport.is_published ? 'border border-amber-500/30 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300' : 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm'}`}
                                                        >
                                                            {isTogglingPublish
                                                                ? <div className={`h-3.5 w-3.5 animate-spin rounded-full border-2 border-t-transparent ${selectedReport.is_published ? 'border-amber-400' : 'border-white'}`} />
                                                                : selectedReport.is_published ? 'Unpublish' : 'Publish'}
                                                        </button>
                                                    )}
                                                    {selectedStudent && (
                                                        selectedReport?.is_published ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => void handleUnpublishAndEdit()}
                                                                disabled={isTogglingPublish}
                                                                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground transition-all hover:bg-muted disabled:opacity-50"
                                                            >
                                                                <PencilSquareIcon className="h-3.5 w-3.5 text-primary" /> Unpublish to edit
                                                            </button>
                                                        ) : (
                                                            <Link
                                                                href={reportBuilderEditHref(
                                                                    selectedStudent.id,
                                                                    selectedReport,
                                                                    confirmedPeriod,
                                                                    activeFilterClassId ?? selectedStudent.class_id,
                                                                    activeFilterSchoolId ?? selectedStudent.school_id,
                                                                )}
                                                                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary transition-all hover:bg-primary/20"
                                                            >
                                                                <PencilSquareIcon className="h-3.5 w-3.5" /> Edit draft
                                                            </Link>
                                                        )
                                                    )}
                                                </div>
                                            )}

                                            {selectedReport && (
                                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                                    <button
                                                        onClick={downloadSinglePDF}
                                                        disabled={isDownloadingPdf}
                                                        title="Download PDF"
                                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-black text-primary-foreground transition-all hover:opacity-90 disabled:opacity-50"
                                                    >
                                                        {isDownloadingPdf
                                                            ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                                                            : <ArrowDownTrayIcon className="h-3.5 w-3.5 flex-shrink-0" />}
                                                        Download PDF
                                                    </button>
                                                    <button
                                                        disabled={isSharingPdf || !selectedReport.is_published}
                                                        title={selectedReport.is_published ? 'Share published report via WhatsApp' : 'Publish this report before sharing it'}
                                                        onClick={async () => {
                                                            if (!printableRef.current || !reportToDisplay) return;
                                                            setIsSharingPdf(true);
                                                            try {
                                                                const name = (reportToDisplay.student_name || 'Student').replace(/\s+/g, '_');
                                                                const term = (reportToDisplay.report_term || 'Report').replace(/\s+/g, '_');
                                                                const filename = `${name}_${term}.pdf`;
                                                                const verifyUrl = reportToDisplay.verification_code
                                                                    ? `https://rillcod.com/result-check/${reportToDisplay.verification_code}?via=link`
                                                                    : null;
                                                                const shareMessage = [
                                                                    `Hello! Here is ${reportToDisplay.student_name || 'your child'}’s verified ${[reportToDisplay.report_term, (reportToDisplay as any).report_period].filter(Boolean).join(' ') || 'term'} Progress Report${reportToDisplay.course_name ? ` for ${reportToDisplay.course_name}` : ''} from Rillcod Technologies.`,
                                                                    verifyUrl ? `Verify online anytime: ${verifyUrl}` : null,
                                                                ].filter(Boolean).join('\n');
                                                                const result = await shareReportCard(
                                                                    printableRef.current,
                                                                    filename,
                                                                    shareMessage,
                                                                );
                                                                if (result === 'downloaded') {
                                                                    toast.success('PDF downloaded — you can attach and send it to parents.');
                                                                }
                                                            } catch (err: unknown) {
                                                                const msg = err instanceof Error ? err.message : '';
                                                                if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('abort')) {
                                                                    toast.error('Could not share PDF. Use Download PDF instead.');
                                                                }
                                                            } finally {
                                                                setIsSharingPdf(false);
                                                            }
                                                        }}
                                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-black text-white transition-all hover:bg-emerald-800 disabled:opacity-50"
                                                    >
                                                        {isSharingPdf
                                                            ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                                            : <WhatsAppIcon className="h-3.5 w-3.5 flex-shrink-0" />}
                                                        Share
                                                    </button>
                                                    <button
                                                        onClick={() => window.print()}
                                                        title="Print"
                                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground transition-all hover:bg-muted"
                                                    >
                                                        <PrinterIcon className="h-3.5 w-3.5 flex-shrink-0" /> Print
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={!selectedReport.is_published}
                                                        title={selectedReport.is_published ? 'Send published report via email' : 'Publish this report before emailing it'}
                                                        onClick={() => {
                                                            setEmailShareTo((selectedStudent as any)?.parent_email || selectedStudent?.email || '');
                                                            setEmailShareError(null);
                                                            setEmailShareOpen(true);
                                                        }}
                                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground transition-all hover:bg-muted disabled:opacity-40"
                                                    >
                                                        <svg className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                                        <span>Email</span>
                                                    </button>
                                                    <details className="relative">
                                                        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted marker:content-none">
                                                            <span>More</span>
                                                            <span className="text-[10px] opacity-60">▾</span>
                                                        </summary>
                                                        <div className="absolute right-0 z-40 mt-1.5 w-56 rounded-xl border border-border bg-card p-1.5 shadow-xl space-y-1">
                                                            {selectedReport?.verification_code && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const url = `https://rillcod.com/result-check/${selectedReport.verification_code}`;
                                                                        void navigator.clipboard?.writeText(url);
                                                                        toast.success('Copied parent verification link.');
                                                                    }}
                                                                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted"
                                                                >
                                                                    <span>Copy Verify Link</span>
                                                                    <span className="font-mono text-[10px] font-black text-emerald-700 dark:text-emerald-300">Copy</span>
                                                                </button>
                                                            )}
                                                            {selectedStudent?.id && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const rcCode = formatAccessCardCodeDisplay(accessCardCodeForStudent(selectedStudent.id));
                                                                        void navigator.clipboard?.writeText(rcCode);
                                                                        toast.success(`Copied RC Result Code: ${rcCode}`);
                                                                    }}
                                                                    title="Copy student RC Result Code"
                                                                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted"
                                                                >
                                                                    <span>Copy RC Code</span>
                                                                    <span className="font-mono text-[11px] font-black text-primary">{formatAccessCardCodeDisplay(accessCardCodeForStudent(selectedStudent.id))}</span>
                                                                </button>
                                                            )}
                                                            {isEditor && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => { setMoveNotice(null); setShowEditModal(true); }}
                                                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-amber-900 hover:bg-amber-500/10 dark:text-amber-200"
                                                                        title="Move this report to another term/year or rename course"
                                                                    >
                                                                        <PencilSquareIcon className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                                                        <span>Move / Change Term</span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={handleInvoiceToggle}
                                                                        disabled={isTogglingInvoice}
                                                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                                                                    >
                                                                        <span>{(selectedReport as any).show_payment_notice ? 'Hide payment notice' : 'Show payment notice'}</span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={handleDeleteReport}
                                                                        disabled={isDeletingReport}
                                                                        title="Delete report"
                                                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                                                                    >
                                                                        <TrashIcon className="h-3.5 w-3.5 shrink-0" />
                                                                        <span>Delete report</span>
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </details>
                                                </div>
                                            )}
                                        </div>
                                        {moveNotice && (
                                            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                                                <span>{moveNotice}</span>
                                                <button type="button" onClick={() => setMoveNotice(null)} className="text-muted-foreground hover:text-foreground">
                                                    <XMarkIcon className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {/* Email Activity Strip */}
                                    {isStaff && reportToDisplay && !loadingReport && (
                                        <details key={reportToDisplay.id} className="border-t border-border bg-muted/10">
                                            <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-foreground">Email history</summary>
                                            <div className="flex items-center justify-between px-3 py-1.5">
                                                <p className="text-sm text-muted-foreground">Report emails</p>
                                                {loadingEmailEvents && (
                                                    <div className="h-3 w-3 animate-spin rounded-full border border-border border-t-primary" />
                                                )}
                                                {!loadingEmailEvents && reportToDisplay.id && (
                                                    <button
                                                        onClick={() => {
                                                            setEmailHistoryRefresh(value => value + 1);
                                                        }}
                                                        className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                                                    >↺ Refresh</button>
                                                )}
                                            </div>

                                            {(() => {
                                                const meta = (reportToDisplay as any).metadata;
                                                const sentAt = meta?.email_sent_at as string | undefined;
                                                const sentTo = meta?.email_sent_to as string | undefined;
                                                if (!sentAt) return null;
                                                return (
                                                    <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/10 px-2.5 py-1.5">
                                                        <svg className="h-3.5 w-3.5 flex-shrink-0 text-sky-600 dark:text-sky-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                                        <div className="min-w-0 flex-1">
                                                            <p className="truncate text-[11px] font-bold text-sky-800 dark:text-sky-300">Sent to {sentTo || 'parent'}</p>
                                                            <p className="text-[10px] text-sky-700/70 dark:text-sky-400/60">{new Date(sentAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                                                        </div>
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-sky-700/70 dark:text-sky-400/60">Sent</span>
                                                    </div>
                                                );
                                            })()}

                                            {reportEmailEvents.length > 0 ? (
                                                <div className="space-y-1 px-3 pb-2">
                                                    {reportEmailEvents.map(ev => (
                                                        <div key={ev.id} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${ev.event === 'opened' ? 'border-emerald-500/20 bg-emerald-500/10' : 'border-border bg-muted/30'}`}>
                                                            <div className={`h-2 w-2 flex-shrink-0 rounded-full ${ev.event === 'opened' ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                                                            <div className="min-w-0 flex-1">
                                                                <p className={`truncate text-[11px] font-bold ${ev.event === 'opened' ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'}`}>
                                                                    {ev.email || 'Unknown recipient'}
                                                                </p>
                                                                <p className="text-[10px] text-muted-foreground">
                                                                    {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                                                                </p>
                                                            </div>
                                                            <span className={`flex-shrink-0 text-[10px] font-black uppercase tracking-widest ${ev.event === 'opened' ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                                                                {ev.event === 'opened' ? '✓ Opened' : ev.event}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : !loadingEmailEvents ? (
                                                <p className="px-3 pb-2 text-[11px] italic text-muted-foreground">No opens recorded yet.</p>
                                            ) : null}
                                        </details>
                                    )}

                                    {/* Email share modal */}
                                    {emailShareOpen && reportToDisplay && (
                                        <div className="mobile-native-dialog fixed inset-0 z-[300] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                                            <div role="dialog" aria-modal="true" className="w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl p-5 space-y-4">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-sm font-black text-foreground">Email Report PDF</p>
                                                    <button onClick={() => setEmailShareOpen(false)} className="text-muted-foreground hover:text-foreground">
                                                        <XMarkIcon className="w-4 h-4" />
                                                    </button>
                                                </div>
                                                <p className="text-[11px] text-muted-foreground">The report will be attached as a PDF. Enter the recipient's email address below.</p>
                                                {(selectedStudent as any)?.parent_email && (
                                                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                                                        ✓ Pre-filled with parent email on file
                                                    </p>
                                                )}
                                                <div>
                                                    <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">Recipient Email</label>
                                                    <input
                                                        type="email"
                                                        value={emailShareTo}
                                                        onChange={e => setEmailShareTo(e.target.value)}
                                                        placeholder="parent@example.com"
                                                        className="w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary rounded-lg font-mono"
                                                        autoFocus
                                                    />
                                                </div>
                                                {emailShareError && (
                                                    <p className="text-xs text-red-600 dark:text-red-400 font-bold">{emailShareError}</p>
                                                )}
                                                <div className="flex gap-2">
                                                    <button onClick={() => setEmailShareOpen(false)}
                                                        className="flex-1 min-h-10 py-2.5 border border-border text-muted-foreground hover:text-foreground text-[10px] font-black uppercase tracking-widest rounded-lg transition-colors">
                                                        Cancel
                                                    </button>
                                                    <button onClick={sendReportByEmail}
                                                        disabled={!emailShareTo.trim() || emailShareSending}
                                                        className="flex-1 min-h-10 py-2.5 bg-primary hover:opacity-90 disabled:opacity-40 text-primary-foreground text-[10px] font-black uppercase tracking-widest rounded-lg transition-colors flex items-center justify-center gap-2">
                                                        {emailShareSending
                                                            ? <><div className="w-3 h-3 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" /> Sending…</>
                                                            : <>Send PDF</>}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Bulk email summary modal */}
                                    {showBulkEmailSummary && bulkEmailResults.length > 0 && (
                                        <div className="mobile-native-dialog fixed inset-0 z-[300] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                                            <div role="dialog" aria-modal="true" className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl p-5 space-y-4 max-h-[80vh] flex flex-col">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-sm font-black text-foreground">Bulk Email Results</p>
                                                    <button onClick={() => setShowBulkEmailSummary(false)} className="text-muted-foreground hover:text-foreground">
                                                        <XMarkIcon className="w-4 h-4" />
                                                    </button>
                                                </div>
                                                <div className="flex gap-4 text-xs font-bold">
                                                    <span className="text-emerald-600 dark:text-emerald-400">{bulkEmailResults.filter(r => r.success).length} sent</span>
                                                    <span className="text-red-600 dark:text-red-400">{bulkEmailResults.filter(r => !r.success).length} failed</span>
                                                </div>
                                                <div className="overflow-y-auto flex-1 space-y-2 pr-1">
                                                    {bulkEmailResults.map((r, i) => (
                                                        <div key={i} className={`flex items-start gap-3 p-3 rounded-xl border ${r.success ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-red-500/20 bg-red-500/5'}`}>
                                                            <div className={`mt-0.5 flex-shrink-0 w-4 h-4 rounded-full flex items-center justify-center ${r.success ? 'bg-emerald-500' : 'bg-red-500'}`}>
                                                                {r.success
                                                                    ? <CheckIcon className="w-2.5 h-2.5 text-white" />
                                                                    : <XMarkIcon className="w-2.5 h-2.5 text-white" />}
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <p className="text-xs font-bold text-foreground truncate">{r.studentName}</p>
                                                                <p className="text-[10px] text-muted-foreground truncate">{r.email}</p>
                                                                {!r.success && r.error && (
                                                                    <p className="text-[10px] text-red-600 dark:text-red-400 mt-0.5">{r.error}</p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                                <button
                                                    onClick={() => setShowBulkEmailSummary(false)}
                                                    className="w-full min-h-10 py-2.5 bg-muted/40 hover:bg-muted text-foreground text-[10px] font-black uppercase tracking-widest rounded-lg transition-colors"
                                                >
                                                    Close
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {/* Report body */}
                                    {loadingReport ? (
                                        <div className="flex items-center justify-center h-72 bg-white/[0.02]">
                                            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                                        </div>
                                    ) : reportToDisplay ? (
                                         <div className="space-y-3">
                                            {selectedReport && automaticResultHasNoEvidence(selectedReport) ? (
                                                <NoScoresYetNotice />
                                            ) : null}
                                            {selectedReport ? (
                                                <AutoFillStatusBanner report={selectedReport} />
                                            ) : null}
                                         <div
                                            data-theme="light"
                                            onTouchStart={onReportTouchStart}
                                            onTouchEnd={onReportTouchEnd}
                                            className={cn(
                                                'overflow-auto p-2 sm:p-6 lg:p-8',
                                                mobileReportFocus && 'flex-1',
                                            )}
                                            style={{
                                                maxHeight: mobileReportFocus ? undefined : '75vh',
                                                background: '#e5e7eb',
                                                colorScheme: 'light',
                                            }}
                                        >
                                            <ScaledReportCard report={reportToDisplay} responsive={(cardFormatLock(cardFormats.rows, reportToDisplay)?.template ?? template) === 'modern'}>
                                                <ReportCardByFormat report={reportToDisplay} orgSettings={orgSettings} template={template} style={modernTemplateId} locks={cardFormats.rows} />
                                            </ScaledReportCard>
                                        </div>
                                        </div>
                                    ) : null}
                                </div>

                            ) : (
                                /* Student selected but has no report */
                                <div className="flex flex-col items-center justify-center min-h-[400px] bg-card shadow-sm border border-border rounded-xl gap-3 px-4">
                                    {isStaff && (
                                        <button
                                            type="button"
                                            onClick={returnToProgressReportsRoster}
                                            className="mb-2 flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-foreground lg:hidden"
                                        >
                                            <ArrowLeftIcon className="h-3.5 w-3.5" />
                                            All reports
                                        </button>
                                    )}
                                    <DocumentTextIcon className="w-12 h-12 text-muted-foreground" />
                                    <p className="text-muted-foreground text-sm font-semibold">
                                        {reportLoadError || `No report for ${selectedStudent?.full_name} in the selected term`}
                                    </p>
                                    {reportLoadError && selectedStudent && (
                                        <button type="button" onClick={() => void loadStudentReport(selectedStudent)} className="min-h-11 rounded-xl bg-primary px-5 py-2 text-primary-foreground">
                                            Try again
                                        </button>
                                    )}
                                    {!reportLoadError && reportHistory.length > 0 && (
                                        <label className="flex max-w-full flex-col gap-2 px-4 text-sm">
                                            Open another saved report
                                            <select value="" onChange={e => pickReport(reportHistory.find(r => r.id === e.target.value) ?? null)} className="min-h-11 max-w-full rounded-xl border border-border bg-card px-3 text-foreground">
                                                <option value="" disabled>Choose a term and course</option>
                                                {reportHistory.map(r => <option key={r.id} value={r.id}>{reportLabel(r)}</option>)}
                                            </select>
                                        </label>
                                    )}
                                    {!reportLoadError && isEditor && selectedStudent && (
                                        <Link
                                            href={reportBuilderEditHref(
                                                selectedStudent.id,
                                                selectedReport,
                                                confirmedPeriod,
                                                activeFilterClassId ?? selectedStudent.class_id,
                                                activeFilterSchoolId ?? selectedStudent.school_id,
                                            )}
                                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary/20 text-primary text-sm font-bold rounded-xl border border-primary/30 hover:bg-primary/30 transition-colors"
                                        >
                                            <PencilSquareIcon className="w-4 h-4" /> Write scores
                                        </Link>
                                    )}
                                    {!reportLoadError && !isEditor && (
                                        <p className="text-xs text-muted-foreground">
                                            {isStaff
                                                ? 'No report has been published for this student yet.'
                                                : 'Your report card has not been published yet.'}
                                        </p>
                                    )}
                                </div>
                            )

                        ) : (
                            /* Staff — no student selected yet */
                            <div className="flex flex-col items-center justify-center min-h-[500px] bg-card shadow-sm border border-border rounded-xl gap-3">
                                <AcademicCapIcon className="w-14 h-14 text-muted-foreground" />
                                <p className="text-muted-foreground text-sm font-semibold">Select a student to view their report</p>
                                <p className="text-muted-foreground text-xs">Or select multiple students and click Download PDFs</p>
                                {isEditor && (
                                    <Link
                                        href={
                                          confirmedPeriod?.term && confirmedPeriod?.year
                                            ? learnerReportHref('write', {
                                                term: confirmedPeriod.term,
                                                period: confirmedPeriod.year,
                                                classId: filterClass,
                                                schoolId: filterSchool,
                                                from: 'results',
                                              })
                                            : learnerReportHref('write', { from: 'results' })
                                        }
                                        className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 bg-primary/20 text-primary text-sm font-bold rounded-xl border border-primary/30 hover:bg-primary/30 transition-colors"
                                    >
                                        <PencilSquareIcon className="w-4 h-4" /> Write scores
                                    </Link>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                )}
            </div>

            {/* ══ Print view — branded letterhead + performance table (list only, no report selected) ══ */}
            <div className={(selectedReport || bulkPrintReports) ? 'hidden' : 'hidden print:block'} style={{ fontFamily: 'system-ui, sans-serif', color: '#111827' }}>

              {/* Letterhead */}
              <div style={{ borderBottom: '3px solid #1d4ed8', paddingBottom: '14px', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '16px' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo.png" alt="Rillcod Technologies" style={{ width: '64px', height: '64px', objectFit: 'contain', flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#1d4ed8', letterSpacing: '-0.5px', lineHeight: 1.1 }}>RILLCOD TECHNOLOGIES</div>
                  <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '2px' }}>Coding Today, Innovating Tomorrow</div>
                  <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>26 Ogiesoba Avenue, Off Airport Road, GRA, Benin City &nbsp;·&nbsp; {brandContact.phoneShort} &nbsp;·&nbsp; {brandContact.email}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '1.5px' }}>Document</div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase' }}>Performance Report</div>
                  <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '4px' }}>
                    {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* Summary strip + statistical KPIs + student table + accountability sign-off */}
              {(() => {
                  const printScores = filtered
                      .map((s) => {
                          const r = reportsMap[s.id];
                          const hb = hostSchoolScoreboard(r?.engagement_metrics);
                          if (hb) return hb.complete ? (hb.total?.percent ?? null) : null;
                          return r?.overall_score != null && Number.isFinite(Number(r.overall_score))
                              ? Math.round(Number(r.overall_score))
                              : null;
                      })
                      .filter((n): n is number => n !== null);
                  const printAvg = printScores.length
                      ? Math.round(printScores.reduce((a, b) => a + b, 0) / printScores.length)
                      : null;
                  const printPassCount = printScores.filter((v) => v >= 50).length;
                  const printPassRate = printScores.length
                      ? Math.round((printPassCount / printScores.length) * 100)
                      : null;
                  const printPubCount = filtered.filter((s) => reportsMap[s.id]?.is_published).length;
                  const printDraftCount = filtered.filter((s) => reportsMap[s.id] && !reportsMap[s.id]?.is_published).length;
                  const printAnyHost = filtered.some((s) => !!hostSchoolScoreboard(reportsMap[s.id]?.engagement_metrics));

                  return (
                      <>
                          <div style={{
                              background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
                              borderRadius: '10px', padding: '12px 20px', marginBottom: '12px',
                              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          }}>
                              <div>
                                  <div style={{ fontSize: '16px', fontWeight: 900, color: '#fff' }}>Official Student Performance &amp; Result Summary</div>
                                  <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>
                                      {confirmedPeriod?.term && `${confirmedPeriod.term}${confirmedPeriod.year ? ` · ${confirmedPeriod.year}` : ''}  ·  `}
                                      {filterSchool && `School: ${filterSchool}  ·  `}
                                      {filterClass && `Class: ${filterClass}  ·  `}
                                      {filtered.length} student{filtered.length !== 1 ? 's' : ''}
                                  </div>
                              </div>
                              <div style={{ display: 'flex', gap: '10px' }}>
                                  {WAEC_TIERS.map(tier => {
                                      const cnt = filtered.filter(s => {
                                          const g = (reportsMap[s.id]?.overall_grade ?? '').toUpperCase().trim();
                                          return tier.codes.includes(g) ||
                                              (g.length === 1 && tier.codes.some(c => c[0] === g));
                                      }).length;
                                      const hexMap: Record<string, string> = {
                                          'A1': '#10b981', 'B2/B3': '#22c55e', 'C': '#60a5fa',
                                          'D7': '#fbbf24', 'E8': '#fb923c', 'F9': '#f87171',
                                      };
                                      return cnt > 0 ? (
                                          <div key={tier.label} style={{ textAlign: 'center', color: '#fff' }}>
                                              <div style={{ fontSize: '16px', fontWeight: 900, lineHeight: 1 }}>{cnt}</div>
                                              <div style={{ fontSize: '9px', fontWeight: 700, color: hexMap[tier.label] ?? '#e5e7eb', background: 'rgba(255,255,255,0.15)', borderRadius: '4px', padding: '1px 5px', marginTop: '2px' }}>{tier.label}</div>
                                          </div>
                                      ) : null;
                                  })}
                              </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '14px' }}>
                              <div style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#f8fafc' }}>
                                  <div style={{ fontSize: '8px', fontWeight: 800, textTransform: 'uppercase', color: '#64748b' }}>Published / Draft</div>
                                  <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>{printPubCount} Published · {printDraftCount} Draft</div>
                              </div>
                              <div style={{ padding: '7px 10px', border: '1px solid #a7f3d0', borderRadius: '6px', background: '#ecfdf5' }}>
                                  <div style={{ fontSize: '8px', fontWeight: 800, textTransform: 'uppercase', color: '#047857' }}>Class Average</div>
                                  <div style={{ fontSize: '14px', fontWeight: 900, color: '#065f46', marginTop: '2px' }}>{printAvg != null ? `${printAvg}%` : '—'}</div>
                              </div>
                              <div style={{ padding: '7px 10px', border: '1px solid #c7d2fe', borderRadius: '6px', background: '#eef2ff' }}>
                                  <div style={{ fontSize: '8px', fontWeight: 800, textTransform: 'uppercase', color: '#4338ca' }}>Credit / Pass Rate</div>
                                  <div style={{ fontSize: '14px', fontWeight: 900, color: '#312e81', marginTop: '2px' }}>{printPassRate != null ? `${printPassRate}% (≥50%)` : '—'}</div>
                              </div>
                              <div style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#f8fafc' }}>
                                  <div style={{ fontSize: '8px', fontWeight: 800, textTransform: 'uppercase', color: '#64748b' }}>Pending Entry</div>
                                  <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>{Math.max(0, filtered.length - printPubCount - printDraftCount)} Learner{filtered.length - printPubCount - printDraftCount === 1 ? '' : 's'}</div>
                              </div>
                          </div>

                          {/* Students table */}
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px' }}>
                              <thead>
                                  <tr style={{ background: '#0f172a', color: '#fff' }}>
                                      <th style={{ padding: '7px 8px', textAlign: 'left', fontWeight: 800, width: '4%' }}>#</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'left', fontWeight: 800, width: '24%' }}>Student Name</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'left', fontWeight: 800, width: '16%' }}>Class &amp; Section</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'left', fontWeight: 800, width: '20%' }}>
                                          {printAnyHost ? 'Official Papers (1st · 2nd · Exam)' : 'School / Course'}
                                      </th>
                                      <th style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800, width: '10%' }}>Score</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800, width: '8%' }}>WAEC</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800, width: '9%' }}>Status</th>
                                      <th style={{ padding: '7px 8px', textAlign: 'left', fontWeight: 800, width: '9%' }}>Ref Code</th>
                                  </tr>
                              </thead>
                              <tbody>
                                  {filtered.map((s, i) => {
                                      const r = reportsMap[s.id];
                                      const hb = hostSchoolScoreboard(r?.engagement_metrics);
                                      const clsIdentity = resolveReportClassIdentity({
                                          studentGrade: studentEffectiveGrade(s),
                                          sectionClass: studentClassName(s),
                                      });
                                      const grade = hb && !hb.complete ? null : (r?.overall_grade ?? null);
                                      const scoreDisplay = hb
                                          ? formatHostTotalWithPercent(hb.total)
                                          : r?.overall_score != null && Number.isFinite(Number(r.overall_score))
                                              ? `${Math.round(Number(r.overall_score))}%`
                                              : '—';
                                      const papersSummary = hb
                                          ? hb.papers.map((p) => formatHostMark(p.mark)).join(' · ')
                                          : (r?.course_name || studentSchoolName(s) || '—');
                                      const gradeColors: Record<string, string> = {
                                          A1: '#059669', B2: '#0891b2', B3: '#4f46e5',
                                          C4: '#2563eb', C5: '#2563eb', C6: '#2563eb',
                                          D7: '#d97706', E8: '#ea580c', F9: '#dc2626',
                                      };
                                      return (
                                          <tr key={s.id} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                                              <td style={{ padding: '6px 8px', color: '#64748b', fontWeight: 700 }}>{i + 1}</td>
                                              <td style={{ padding: '6px 8px', fontWeight: 700, color: '#0f172a' }}>{s.full_name ?? '—'}</td>
                                              <td style={{ padding: '6px 8px', color: '#475569', fontWeight: 600 }}>{clsIdentity.combinedLabel}</td>
                                              <td style={{ padding: '6px 8px', color: '#334155', fontSize: '10px' }}>{papersSummary}</td>
                                              <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 800, color: '#0f172a' }}>{scoreDisplay}</td>
                                              <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                                                  {hb && !hb.complete ? (
                                                      <span style={{ fontSize: '9px', fontWeight: 800, color: '#b45309' }}>Pending</span>
                                                  ) : grade ? (
                                                      <span style={{ fontWeight: 900, fontSize: '12px', color: gradeColors[grade] ?? '#374151' }}>{grade}</span>
                                                  ) : (
                                                      <span style={{ color: '#cbd5e1' }}>—</span>
                                                  )}
                                              </td>
                                              <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                                                  {!r ? (
                                                      <span style={{ fontSize: '8.5px', fontWeight: 800, background: '#f1f5f9', color: '#64748b', borderRadius: '4px', padding: '2px 6px' }}>PENDING</span>
                                                  ) : r.is_published ? (
                                                      <span style={{ fontSize: '8.5px', fontWeight: 800, background: '#dcfce7', color: '#065f46', borderRadius: '4px', padding: '2px 6px' }}>PUBLISHED</span>
                                                  ) : (
                                                      <span style={{ fontSize: '8.5px', fontWeight: 800, background: '#fef3c7', color: '#92400e', borderRadius: '4px', padding: '2px 6px' }}>DRAFT</span>
                                                  )}
                                              </td>
                                              <td style={{ padding: '6px 8px', color: '#475569', fontFamily: 'monospace', fontSize: '9.5px', fontWeight: 700 }}>
                                                  {r?.verification_code || '—'}
                                              </td>
                                          </tr>
                                      );
                                  })}
                              </tbody>
                          </table>

                          {/* Official Accountability Sign-Off Block */}
                          <div style={{ marginTop: '22px', paddingTop: '14px', borderTop: '1.5px solid #cbd5e1', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', pageBreakInside: 'avoid' }}>
                              <div style={{ textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', fontWeight: 700, color: '#334155', minHeight: '16px', marginBottom: '12px' }}>{profile?.full_name || '\u00a0'}</div>
                                  <div style={{ borderBottom: '1.5px solid #0f172a', width: '85%', margin: '0 auto 4px' }} />
                                  <div style={{ fontSize: '8.5px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: '#64748b' }}>Facilitator / Instructor Signature &amp; Date</div>
                              </div>
                              <div style={{ textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', fontWeight: 700, color: '#334155', minHeight: '16px', marginBottom: '12px' }}>&nbsp;</div>
                                  <div style={{ borderBottom: '1.5px solid #0f172a', width: '85%', margin: '0 auto 4px' }} />
                                  <div style={{ fontSize: '8.5px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: '#64748b' }}>Rillcod Academic QA Verification</div>
                              </div>
                              <div style={{ textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', fontWeight: 700, color: '#334155', minHeight: '16px', marginBottom: '12px' }}>&nbsp;</div>
                                  <div style={{ borderBottom: '1.5px solid #0f172a', width: '85%', margin: '0 auto 4px' }} />
                                  <div style={{ fontSize: '8.5px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: '#64748b' }}>School Principal / Head of School Stamp</div>
                              </div>
                          </div>

                          <div style={{ marginTop: '14px', fontSize: '9px', color: '#64748b', borderTop: '1px solid #e5e7eb', paddingTop: '8px', display: 'flex', justifyContent: 'space-between' }}>
                              <span>Official Academic Performance Ledger · Verify codes at rillcod.com/result-check</span>
                              <span>Generated {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                          </div>
                      </>
                  );
              })()}

            </div>

            {/* ══ Print view — individual report card (untouched) ══ */}
            {bulkPrintReports ? (
                <div className="hidden print:block print:w-[794px] print:mx-auto">
                    {bulkPrintReports.map((report, idx) => (
                        <div key={report.id || idx} style={{ pageBreakAfter: 'always' }}>
                            <ReportCardByFormat report={report} orgSettings={orgSettings} template={template} style={modernTemplateId} locks={cardFormats.rows} />
                        </div>
                    ))}
                </div>
            ) : reportToDisplay ? (
                <div className="hidden print:block print:w-[794px] print:mx-auto">
                    <ReportCardByFormat report={reportToDisplay} orgSettings={orgSettings} template={template} style={modernTemplateId} locks={cardFormats.rows} />
                </div>
            ) : null}

            {/* ══ Off-screen div — single PDF capture ══ */}
            <div className="print:hidden" style={{ position: 'fixed', left: -9999, top: 0, pointerEvents: 'none', zIndex: -100 }} aria-hidden="true">
                {/* Force LIGHT so the report renders/downloads correctly even when the app is in dark
                    mode (otherwise inherited dark colours poisoned the PDF capture). */}
                <div ref={printableRef} data-theme="light" style={{ background: '#ffffff', color: '#111827', colorScheme: 'light' }}>
                    {reportToDisplay && (
                        <ReportCardByFormat report={reportToDisplay} orgSettings={orgSettings} template={template} style={modernTemplateId} locks={cardFormats.rows} />
                    )}
                </div>
            </div>

            {/* ══ Off-screen div — batch PDF capture (one at a time) ══ */}
            <div className="print:hidden" style={{ position: 'fixed', left: -9999, top: 0, pointerEvents: 'none', zIndex: -100 }} aria-hidden="true">
                <div ref={captureRef} data-theme="light" style={{ background: '#ffffff', color: '#111827', colorScheme: 'light' }}>
                    {captureReport && (
                        <ReportCardByFormat report={captureReport} orgSettings={orgSettings} template={template} style={modernTemplateId} locks={cardFormats.rows} />
                    )}
                </div>
            </div>

            <MoveReportTermModal
                open={showEditModal && Boolean(selectedReport?.id)}
                report={selectedReport}
                studentName={selectedStudent?.full_name || selectedReport?.student_name}
                onClose={() => setShowEditModal(false)}
                onMoved={(moved) => {
                    setShowEditModal(false);
                    const updatedReport = selectedReport
                        ? ({
                              ...selectedReport,
                              course_name: moved.course_name,
                              report_term: moved.report_term,
                              report_period: moved.report_period,
                              is_published: moved.is_published,
                              updated_at: moved.updated_at ?? selectedReport.updated_at,
                          } as StudentReport)
                        : null;
                    if (updatedReport) {
                        setSelectedReport(updatedReport);
                        setReportHistory((prev) =>
                            prev
                                .map((item) => (item.id === moved.id ? updatedReport : item))
                                .sort(compareReportsByPeriodDesc),
                        );
                    }
                    if (moved.sessionChanged) {
                        setMoveNotice(`Report moved cleanly to ${moved.report_term} · ${moved.report_period}.`);
                        applyRosterPeriod({ year: moved.report_period, term: moved.report_term });
                    } else {
                        setMoveNotice(`Updated course title to "${moved.course_name}".`);
                        if (selectedStudent && updatedReport) {
                            setReportsMap((prev) => ({ ...prev, [selectedStudent.id]: updatedReport }));
                        }
                    }
                }}
            />

            <MoveReportTermModal
                open={showBulkMoveModal && selectedIds.size > 0}
                report={null}
                batchReports={[...selectedIds]
                    .map((sid) => {
                        const r = reportsMap[sid];
                        if (!r?.id) return null;
                        const stu = students.find((s) => s.id === sid);
                        return {
                            id: String(r.id),
                            student_name: r.student_name || stu?.full_name || 'Student',
                            course_name: r.course_name || null,
                            report_term: r.report_term || confirmedPeriod?.term || null,
                            report_period: r.report_period || confirmedPeriod?.year || null,
                            is_published: Boolean(r.is_published),
                            updated_at: r.updated_at || null,
                        };
                    })
                    .filter((item): item is NonNullable<typeof item> => Boolean(item))}
                onClose={() => setShowBulkMoveModal(false)}
                onBatchMoved={(summary) => {
                    setShowBulkMoveModal(false);
                    setSelectedIds(new Set());
                    const detail = summary.skippedCount > 0
                        ? ` (${summary.skippedCount} skipped${summary.firstError ? ` — ${summary.firstError}` : ''})`
                        : '';
                    setMoveNotice(
                        `Moved ${summary.movedCount} report${summary.movedCount === 1 ? '' : 's'} to ${summary.report_term} · ${summary.report_period}${detail}.`,
                    );
                    applyRosterPeriod({ year: summary.report_period, term: summary.report_term });
                    setRefreshTick((t) => t + 1);
                }}
            />
            {namesOpen && (
                <ClassListMaker
                    people={filtered.map((s) => ({
                        id: s.id, full_name: s.full_name ?? 'Student', email: s.email, gender: (s as any).gender ?? null,
                        grade: studentEffectiveGrade(s), class_name: studentClassName(s), school_name: studentSchoolName(s),
                        parent_email: (s as any).parent_email ?? null,
                        result: resultWord(reportsMap[s.id]?.is_published, draftsOf(s.id).length || Boolean(reportsMap[s.id])),
                    }))}
                    session={confirmedPeriod ? `${confirmedPeriod.term} · ${confirmedPeriod.year}` : ''}
                    onClose={() => setNamesOpen(false)}
                />
            )}
        </div>
        </>
    );
}

// ── Suspense boundary (useSearchParams requirement) ────────────────────────────
export default function ResultsPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
                <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
        }>
            <ResultsPageInner />
        </Suspense>
    );
}
