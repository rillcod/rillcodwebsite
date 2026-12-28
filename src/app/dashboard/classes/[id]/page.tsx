// @refresh reset
'use client';

import { printHtml } from '@/lib/print/print-document';
import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import {
  ArrowLeftIcon, BookOpenIcon, UserGroupIcon, CalendarIcon,
  PencilIcon, CheckCircleIcon, AcademicCapIcon,
  ClipboardDocumentCheckIcon, PlusIcon, ExclamationTriangleIcon,
  ChevronDownIcon, ArrowPathIcon, TrashIcon, ChartBarIcon,
  ClipboardDocumentListIcon,
  CloudArrowDownIcon,
  PencilSquareIcon as PencilSquareIconOutline, CheckIcon as CheckIconOutline,
  CloudArrowUpIcon, UserPlusIcon, MagnifyingGlassIcon, ArrowsRightLeftIcon, PrinterIcon, CameraIcon
} from '@/lib/icons';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import {
  downloadClassCredentialsPdf,
  openClassCredentialsPrintSheet,
  type CredentialSheetStudent,
} from '@/lib/classes/print-credentials-sheet';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { getWAECGrade } from '@/lib/grading';
import { parseBandLabel, bandCoversGrade, parseGrade, canonicalGrade, isClosedClass, SINGLE_GRADES } from '@/lib/classes/naming';
import { getSessionBoundary } from '@/lib/academic/session-scope';
import { IssuedCredentialsCard } from '@/components/classes/IssuedCredentialsCard';
import { ClassAssessmentResultsHub } from '@/components/classes/ClassAssessmentResultsHub';
import { fetchActionJson, withTimeout } from '@/lib/async-timeout';
import {
  buildAssignmentNewHref,
  buildCbtNewHref,
  buildResultsHref,
} from '@/lib/curriculum/href';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { assessmentExperience, type AssessmentExperience } from '@/lib/academic/assessment-experience';
import { resolveSchoolProgrammePolicy, type SchoolProgrammePolicy } from '@/lib/academic/school-programme-standing';

import { ClassPromotionPanel } from '@/components/classes/ClassPromotionPanel';
import { ClassParents } from '@/components/classes/ClassParents';
import { ReturningLearners } from '@/components/classes/ReturningLearners';
import { askIfStillHere, sayNames } from '@/lib/classes/returning-words';
import { ClassMissingDetails } from '@/components/classes/ClassMissingDetails';
import type { CarryOver } from '@/components/classes/AddLearners';
import { PastListCorrection, correctPastList } from '@/components/classes/PastListCorrection';
import { toast } from 'sonner';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';
import { printBlankClassMarkSheet } from '@/lib/reports/office-printables';

const Opening = () => <p role="status" className="p-4 text-sm text-muted-foreground">Opening…</p>;
// Each of these is fetched when it is first opened, so the class itself shows sooner.
const AddLearnersWindow = dynamic(() => import('@/components/classes/AddLearnersWindow').then((m) => m.AddLearnersWindow), { loading: Opening });
const ClassworkMarks = dynamic(() => import('@/components/classes/ClassworkMarks').then((m) => m.ClassworkMarks), { loading: Opening });
const ClassListMaker = dynamic(() => import('@/components/classes/ClassListMaker').then((m) => m.ClassListMaker), { loading: Opening });
const ClassIntakeAndSessionPanel = dynamic(() => import('@/components/classes/ClassIntakeAndSessionPanel').then((m) => m.ClassIntakeAndSessionPanel), { loading: Opening });
const ClassTeachingWorkspace = dynamic(() => import('@/components/classes/ClassTeachingWorkspace').then((m) => m.ClassTeachingWorkspace), { loading: Opening });
const ClassBroadcastModal = dynamic(() => import('@/components/classes/ClassBroadcastModal').then((m) => m.ClassBroadcastModal), { loading: Opening });
const ClassCredentialsSheetCard = dynamic(() => import('@/components/classes/ClassCredentialsSheetCard').then((m) => m.ClassCredentialsSheetCard), { loading: Opening });
const AddStudentModal = dynamic(() => import('@/features/students/components/AddStudentModal').then((m) => m.AddStudentModal), { loading: Opening });

// Turn an enroll PUT response into a human message about students that were NOT added,
// so a silent school-boundary / other-teacher drop never looks like a successful add.
function enrollSkipMessage(json: any, requested: number): string | null {
  const school: string[] = Array.isArray(json?.rejectedSchoolBoundary) ? json.rejectedSchoolBoundary : [];
  const otherTeacher: string[] = Array.isArray(json?.rejectedOtherTeacher) ? json.rejectedOtherTeacher : [];
  const totalSkipped = typeof json?.skipped === 'number' ? json.skipped : Math.max(0, requested - (json?.enrolled ?? requested));
  if (totalSkipped <= 0 && school.length === 0 && otherTeacher.length === 0) return null;
  const lines: string[] = [`⚠ ${totalSkipped || school.length + otherTeacher.length} not added:`];
  if (school.length) lines.push(`• Different school (blocked): ${school.join(', ')}`);
  if (otherTeacher.length) lines.push(`• Owned by another teacher - use the transfer request: ${otherTeacher.join(', ')}`);
  const accounted = school.length + otherTeacher.length;
  if (totalSkipped > accounted) lines.push(`• ${totalSkipped - accounted} skipped (already enrolled or ineligible).`);
  return lines.join('\n');
}

// Every job on this page is a button in plain sight. Green is the main job, white is any other.
const JOB = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-left text-sm font-semibold text-foreground transition-colors hover:border-primary/50 disabled:opacity-50';
const MAIN_JOB = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50';

export default function ClassDetailPage() {
  const params = useParams();
  const id = params?.id as string;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile, loading: authLoading } = useAuth();

  const [cls, setCls] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [destinationClasses, setDestinationClasses] = useState<any[]>([]);
  const [listMakerOpen, setListMakerOpen] = useState(false);
  const [passAroundOpen, setPassAroundOpen] = useState(false);
  const [movingStudent, setMovingStudent] = useState<string | null>(null);
  const [formerEnrollments, setFormerEnrollments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [operationLoadState, setOperationLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [operationLoadError, setOperationLoadError] = useState<string | null>(null);
  const [studentRecordsLoaded, setStudentRecordsLoaded] = useState(false);
  const [assessmentRecordsLoaded, setAssessmentRecordsLoaded] = useState(false);
  const [assessmentPolicy, setAssessmentPolicy] = useState<SchoolProgrammePolicy | null>(null);
  const [assessmentCopy, setAssessmentCopy] = useState<AssessmentExperience | null>(null);
  const [assessmentSummary, setAssessmentSummary] = useState({ open: 0, marked: 0, awaiting_review: 0 });

  const [activeTab, setActiveTab] = useState<'overview' | 'assignments' | 'gradebook' | 'sessions'>('overview');
  // Students first: new teachers opening a class immediately see their learners,
  // while deep links (?operation=teaching or ?course_id=...) still jump straight to Teaching.
  const [activeOperation, setActiveOperation] = useState<'roster' | 'teaching' | 'assessment' | 'communication'>('roster');
  const [teachingAttention, setTeachingAttention] = useState({
    weeksNeedingWork: 0,
    weeksFullyLive: 0,
    planned: 0,
    missingContent: 0,
    readyToShare: 0,
  });
  // Adding learners opens over this page. Names typed but not added stay for next time.
  const wantsAdd = searchParams.get('add') === '1';
  const [addOpen, setAddOpen] = useState(wantsAdd);
  const addCarry = useRef<CarryOver>({ text: searchParams.get('name') ?? '', logins: [], busy: false, changed: false });
  const openAdd = (name?: string) => {
    if (name) addCarry.current.text = [addCarry.current.text.trim(), name].filter(Boolean).join('\n');
    setAddOpen(true);
  };
  const [parentsOpen, setParentsOpen] = useState(searchParams.get('parents') === '1');
  const requestedOperation = searchParams.get('operation');
  const requestedCourseId = searchParams.get('course_id');

  useEffect(() => {
    const requested = requestedOperation;
    if (requested === 'teaching' || requested === 'assessment' || requested === 'communication' || requested === 'roster') {
      setActiveOperation(requested);
      return;
    }
    // Deep links with a course should open Teaching — not leave curriculum buried under Roster.
    if (requestedCourseId) setActiveOperation('teaching');
  }, [requestedOperation, requestedCourseId]);

  const selectOperation = (operation: 'roster' | 'teaching' | 'assessment' | 'communication') => {
    setActiveOperation(operation);
    if (operation === 'roster') setRosterOpen(true);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('operation', operation);
    window.history.replaceState(null, '', url.toString());
  };

  // The record strip belongs to the work mode, so switching mode lands on that mode's
  // first record rather than leaving a tab selected that the strip no longer offers.
  useEffect(() => {
    setActiveTab(
      activeOperation === 'teaching' ? 'overview'
        : activeOperation === 'assessment' ? (marksWanted ? 'gradebook' : 'assignments')
          : activeOperation === 'communication' ? 'sessions'
            : 'overview',
    );
  }, [activeOperation]);
  const [items, setItems] = useState<{ lessons: any[], assignments: any[], cbt: any[], submissions: any[], cbtSessions: any[] }>({ lessons: [], assignments: [], cbt: [], submissions: [], cbtSessions: [] });
  /**
   * Curriculum delivery for this class — the difference between a roster and a monitor.
   * `planned` is every week tracked for the class, `delivered` the ones marked taught.
   */
  const [coverage, setCoverage] = useState<{ delivered: number; planned: number } | null>(null);
  /** This class's assignment and exam ids, so the realtime handler can ignore other classes. */
  const classWorkIds = useRef<{ assignments: Set<string>; exams: Set<string> }>({
    assignments: new Set(),
    exams: new Set(),
  });
  // The marking page opens this one ready for typing: ?operation=assessment&marks=1
  const marksWanted = searchParams.get('marks') === '1';
  const [manualEntry, setManualEntry] = useState(marksWanted);
  const [marksFor, setMarksFor] = useState('');

  // Student Management State
  const [processingStudent, setProcessingStudent] = useState<string | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  // Session Roster Confirmation
  const [showSessionConfirm, setShowSessionConfirm] = useState(false);
  const [currentSessionLabel, setCurrentSessionLabel] = useState<string>(() => getSessionBoundary().periodLabel);
  const [showCredSheet, setShowCredSheet] = useState(false);
  const [credSheetRows, setCredSheetRows] = useState<CredentialSheetStudent[]>([]);
  const [credSheetLoading, setCredSheetLoading] = useState(false);
  const [credSheetBusy, setCredSheetBusy] = useState(false);
  const [credSheetNotice, setCredSheetNotice] = useState<string | null>(null);
  const [credIncludeRc, setCredIncludeRc] = useState(false);
  const [confirmKeepIds, setConfirmKeepIds] = useState<Set<string>>(new Set());
  const [confirmGrades, setConfirmGrades] = useState<Record<string, string>>({});
  const [lastSavedGradeSnapshot, setLastSavedGradeSnapshot] = useState<Array<{ studentId: string; grade: string }> | null>(null);
  const [lastClearedReturningIds, setLastClearedReturningIds] = useState<string[]>([]);
  const [savingSessionConfirm, setSavingSessionConfirm] = useState(false);
  const [sessionConfirmNotice, setSessionConfirmNotice] = useState<{
    summary: string;
    added: Array<{ fullName: string; grade: string | null; mode: string; email?: string; password?: string | null }>;
    ambiguous?: Array<{ input: string; candidates: Array<{ id: string; full_name: string; grade: string | null; current_class_name: string | null }> }>;
    errors: Array<{ input: string; error: string }>;
  } | null>(null);
  const [savingGradeId, setSavingGradeId] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState(''); // Search/filter on the class roster itself
  const rosterSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [rosterFilter, setRosterFilter] = useState<'active' | 'current_session' | 'prior_session' | 'off_band' | 'needs_report' | 'withdrawn' | 'all'>('current_session');
  const [showNeedsReportOnly, setShowNeedsReportOnly] = useState(false); // roster: only students needing a report
  const [comingUp, setComingUp] = useState(0);
  const [reportIndicatorEnabled, setReportIndicatorEnabled] = useState(true); // admin setting: show report status?
  const [pasteClaimEnabled, setPasteClaimEnabled] = useState(false); // admin setting: paste-name claim (sensitive, off by default)
  // Inline identity edit (name + grade) on the roster — source of truth, round-trips everywhere.
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editGrade, setEditGrade] = useState('');
  const [editClassId, setEditClassId] = useState('');
  const [editResetPassword, setEditResetPassword] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [resettingPasswords, setResettingPasswords] = useState<string | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<
    Array<{ studentId: string; fullName: string; email: string; password: string; grade?: string | null }>
  >([]);

  // Bulk-action checkboxes + sort for enrolled students list
  const [checkedEnrollIds, setCheckedEnrollIds] = useState<Set<string>>(new Set());
  // Per-term roster history & automatic past-term lock
  const [termHistoryList, setTermHistoryList] = useState<Array<{
    id: string;
    term_label: string;
    academic_year: string;
    is_current: boolean;
    student_count: number;
    elsewhere_count?: number;
  }>>([]);
  const [selectedHistoryTermId, setSelectedHistoryTermId] = useState<string>('');
  const [loadingTermSnapshot, setLoadingTermSnapshot] = useState(false);
  const [termSnapshot, setTermSnapshot] = useState<{
    term: { id: string; term_label: string; academic_year: string; is_current: boolean };
    locked: boolean;
    /** The class has no list for that term; these learners were in other classes. */
    elsewhere?: boolean;
    counts: { total: number; active: number; withdrawn: number; withReports: number };
    students: Array<{
      id: string;
      class_then?: string | null;
      class_then_id?: string | null;
      full_name: string;
      email: string | null;
      grade: string | null;
      status: 'active' | 'completed' | 'withdrawn';
      started_at: string | null;
      ended_at: string | null;
      has_report: boolean;
      report_published: boolean;
      report_id: string | null;
      overall_score: number | null;
      overall_grade: string | null;
    }>;
  } | null>(null);
  const [lastCheckedEnrollId, setLastCheckedEnrollId] = useState<string | null>(null);
  const [rosterSort, setRosterSort] = useState<'attention' | 'name_asc' | 'name_desc' | 'grade'>('attention');
  const [bulkSettingGrade, setBulkSettingGrade] = useState(false);
  const [bulkRemoving, setBulkRemoving] = useState(false);

  // Roster collapse: open by default when viewing the Students work mode so teachers
  // immediately see who is in their class without a second click.
  const [rosterOpen, setRosterOpen] = useState(true);
  const [assignmentsOpen, setAssignmentsOpen] = useState(true);
  const [cbtOpen, setCbtOpen] = useState(true);
  const [deletingAssessmentId, setDeletingAssessmentId] = useState<string | null>(null);
  const [showWithdrawnList, setShowWithdrawnList] = useState(false);
  const [expandedStudentIds, setExpandedStudentIds] = useState<Set<string>>(new Set());
  const toggleStudentExpanded = (studentId: string) => {
    setExpandedStudentIds(prev => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId); else next.add(studentId);
      return next;
    });
  };

  // Tick-and-wipe: hard-delete withdrawn students entirely from the system.
  const [checkedWithdrawnIds, setCheckedWithdrawnIds] = useState<Set<string>>(new Set());
  const [hardDeleting, setHardDeleting] = useState(false);

  const [transferRequests, setTransferRequests] = useState<any[]>([]);
  const [transferBusy, setTransferBusy] = useState<string | null>(null);
  const [declineCandidate, setDeclineCandidate] = useState<any | null>(null);
  const [declineNote, setDeclineNote] = useState('');

  const [editingSession, setEditingSession] = useState<any>(null);
  const [sessionForm, setSessionForm] = useState({ topic: '', session_date: '', start_time: '', end_time: '', notes: '' });
  const [savingSession, setSavingSession] = useState(false);
  const [pathStudentModes, setPathStudentModes] = useState<Record<string, 'inherit' | 'full' | 'milestone'>>({});
  const [pathVisibilitySaving, setPathVisibilitySaving] = useState<string | null>(null);

  // Persist the course the class teaches. The only caller is the Teaching workspace's
  // picker — the duplicate "Course Focus Settings" dropdown that also wrote this column
  // is gone, so there is one control for one field.
  const handleSaveCourseFocus = async (courseId: string | null) => {
    try {
      const res = await fetch(`/api/classes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_course_id: courseId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update');
      setCls((prev: any) => prev ? { ...prev, current_course_id: courseId } : null);
    } catch (e: any) {
      alert(e.message || 'Failed to update course focus');
    }
  };

  // Broadcast State
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [broadcastForm, setBroadcastForm] = useState({ text: '', mediaUrl: '', use_template: false, template_name: '', template_variables: '' });
  const [broadcasting, setBroadcasting] = useState(false);
  const [reachableStudents, setReachableStudents] = useState<any[]>([]);
  const [broadcastAudience, setBroadcastAudience] = useState<any | null>(null);
  const [loadingReachable, setLoadingReachable] = useState(false);

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';
  const isSchool = profile?.role === 'school';
  const canView = isStaff || isSchool;

  const fetchData = async (opts?: { silent?: boolean }) => {
    if (!id || !profile) return;
    // Once this class is already on screen, default all post-mutation refreshes to silent
    // background updates so POST/PATCH/DELETE actions NEVER wipe the page with a full reload spinner.
    const silent = opts?.silent ?? Boolean(cls && cls.id === id);
    if (!silent) setLoading(true);
    setError(null);
    const supabase = createClient();
    let classLoaded = false;
    // Asked for together with the class itself, so the list does not wait for it.
    const wantsStudents = activeOperation !== 'teaching';
    const early = <T,>(ask: Promise<T>) => { ask.catch(() => {}); return ask; };
    const studentsEarly = wantsStudents
      ? early(fetchActionJson<{
        students: any[];
        former_students: any[];
        current_session?: string;
        report_indicator_enabled: boolean;
        paste_claim_enabled: boolean;
        error: string;
      }>(
        `/api/classes/${id}/students${activeOperation === 'roster' || activeOperation === 'assessment' ? '' : '?light=1'}`,
        { cache: 'no-store' },
        'Student records are taking longer than expected. Please retry this work area.',
        30_000,
      ))
      : null;
    try {
      const [clsJson, sessRes] = await Promise.all([
        (async () => {
          try {
            const res = await fetch(`/api/classes/${id}`, { cache: 'no-store' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
              return { data: null, error: json.error || `Class request failed (${res.status})` };
            }
            return json;
          } catch (err: any) {
            return { data: null, error: err?.message || 'Class not found' };
          }
        })(),
        withTimeout(
          supabase.from('class_sessions').select('*').eq('class_id', id!).order('session_date', { ascending: false }).limit(10),
          { data: [], error: null },
          'class recent sessions',
        ),
      ]);

      const clsData = clsJson.data as any;
      if (!clsData) throw new Error(String(clsJson.error || 'Class not found'));
      setCls(clsData);
      setSessions(sessRes.data ?? []);
      const schoolRecord = Array.isArray(clsData.schools) ? clsData.schools[0] : clsData.schools;
      const classPolicy = resolveSchoolProgrammePolicy({
        programme_standing: schoolRecord?.programme_standing,
        exam_capture: schoolRecord?.exam_capture,
        test_capture: schoolRecord?.test_capture,
      });
      setAssessmentPolicy(classPolicy);
      setAssessmentCopy(assessmentExperience(classPolicy));
      classLoaded = true;

      // Show the teacher's class and daily-work controls as soon as the class
      // itself is known. Secondary records continue loading progressively.
      setLoading(false);
      const needsStudentRecords = activeOperation !== 'teaching';
      if (needsStudentRecords) {
        setOperationLoadState('loading');
        setOperationLoadError(null);
        const isRosterWork = activeOperation === 'roster';
        const studentPromise = studentsEarly!;
        const destinationPromise = isRosterWork
          ? fetchActionJson<{ data: any[]; error: string }>(
            `/api/classes?mine=true${clsData.school_id ? `&school_id=${clsData.school_id}` : ''}`,
            { cache: 'no-store' },
            'Class transfer choices are taking longer than expected.',
            30_000,
          )
          : Promise.resolve(null);
        const visibilityPromise = isRosterWork && isStaff
          ? fetchActionJson<{ data: { class_mode: string; students: any[] }; error: string }>(
            `/api/progression/path-visibility?class_id=${id}`,
            { cache: 'no-store' },
            'Learner visibility settings are taking longer than expected.',
            30_000,
          )
          : Promise.resolve(null);
        const assessmentPromise = activeOperation === 'assessment'
          ? fetchActionJson<{
            data: {
              programme_policy: SchoolProgrammePolicy;
              experience: AssessmentExperience;
              assignments: any[];
              exams: any[];
              submissions: any[];
              cbt_sessions: any[];
              summary: { open: number; marked: number; awaiting_review: number };
            };
            error: string;
          }>(
            `/api/classes/${id}/assessment-workspace`,
            { cache: 'no-store' },
            'The class assessment record is taking longer than expected. Please retry; no marks have been changed.',
            30_000,
          )
          : Promise.resolve(null);

        const [studentResult, assessmentResult] = await Promise.all([
          studentPromise,
          assessmentPromise,
        ]);
        const { response: studentResponse, data: studentsRes } = studentResult;
        if (!studentResponse.ok) {
          throw new Error(studentsRes.error || 'Student records could not be loaded.');
        }
        setEnrollments(studentsRes.students ?? []);
        setFormerEnrollments(studentsRes.former_students ?? []);
        if (studentsRes.current_session) setCurrentSessionLabel(studentsRes.current_session);
        setStudentRecordsLoaded(true);
        setReportIndicatorEnabled(studentsRes.report_indicator_enabled !== false);
        setPasteClaimEnabled(studentsRes.paste_claim_enabled === true);

        if (assessmentResult) {
          if (!assessmentResult.response.ok) {
            throw new Error(assessmentResult.data.error || 'The class assessment record could not be loaded.');
          }
          const workspace = assessmentResult.data.data;
          if (!workspace) {
            throw new Error('The class assessment record returned no data. Please retry.');
          }
          setAssessmentPolicy(workspace.programme_policy);
          setAssessmentCopy(workspace.experience);
          setAssessmentSummary(workspace.summary);
          setItems({
            lessons: [],
            assignments: workspace.assignments ?? [],
            cbt: workspace.exams ?? [],
            submissions: workspace.submissions ?? [],
            cbtSessions: workspace.cbt_sessions ?? [],
          });
          setAssessmentRecordsLoaded(true);
        }

        const [destinationOutcome, visibilityOutcome] = await Promise.allSettled([
          destinationPromise,
          visibilityPromise,
        ]);
        const unavailableTools: string[] = [];
        if (destinationOutcome.status === 'fulfilled' && destinationOutcome.value) {
          const destinationResult = destinationOutcome.value;
          if (destinationResult.response.ok) {
            const currentEnrollmentType = clsData.academic_offerings?.enrollment_type ?? null;
            setDestinationClasses((destinationResult.data.data ?? []).filter((candidate: any) => {
              if (candidate.id === id || isClosedClass(candidate)) return false;
              if (!currentEnrollmentType) return true;
              return candidate.academic_offerings?.enrollment_type === currentEnrollmentType;
            }));
          } else unavailableTools.push('class transfer choices');
        } else if (destinationOutcome.status === 'rejected') {
          unavailableTools.push('class transfer choices');
        }
        if (visibilityOutcome.status === 'fulfilled' && visibilityOutcome.value) {
          const visibilityResult = visibilityOutcome.value;
          if (visibilityResult.response.ok) {
            const nextModes: Record<string, 'inherit' | 'full' | 'milestone'> = {};
            for (const row of (visibilityResult.data.data?.students ?? [])) {
              const mode = row.mode === 'full' || row.mode === 'milestone' ? row.mode : 'inherit';
              nextModes[row.student_id] = mode;
            }
            setPathStudentModes(nextModes);
          } else unavailableTools.push('learner visibility settings');
        } else if (visibilityOutcome.status === 'rejected') {
          unavailableTools.push('learner visibility settings');
        }
        if (unavailableTools.length > 0) {
          setOperationLoadError(`${unavailableTools.join(' and ')} did not load. Student records are still available; retry before using those tools.`);
        }
      }

      if (needsStudentRecords) setOperationLoadState('ready');
    } catch (e: any) {
      if (!classLoaded) setError(e.message);
      else {
        setOperationLoadState('error');
        setOperationLoadError(e.message || 'This work area did not finish loading. Please retry.');
        console.warn('[class workspace] secondary records did not finish loading', e);
      }
    } finally {
      setLoading(false);
    }
  };

  const saveStudentPathMode = async (studentId: string, mode: 'inherit' | 'full' | 'milestone') => {
    setPathVisibilitySaving(studentId);
    try {
      const res = await fetch('/api/progression/path-visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: studentId, mode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save');
      setPathStudentModes((prev) => ({ ...prev, [studentId]: mode }));
    } catch (e: any) {
      alert(e.message ?? 'Failed to save student visibility mode');
    } finally {
      setPathVisibilitySaving(null);
    }
  };

  const loadTransferRequests = async () => {
    if (!profile || !['admin', 'teacher'].includes(profile.role)) return;
    try {
      const res = await fetch('/api/student-transfer-requests', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok) setTransferRequests(json.requests ?? []);
    } catch { /* non-blocking panel */ }
  };

  const decideTransfer = async (requestId: string, decision: 'approve' | 'decline', note: string | null = null) => {
    setTransferBusy(requestId);
    try {
      const res = await fetch('/api/student-transfer-requests', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId, decision, note }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || ('Failed to ' + decision + ' transfer'));
      setDeclineCandidate(null); setDeclineNote('');
      await Promise.all([loadTransferRequests(), fetchData()]);
    } catch (e: any) { alert(e.message); }
    finally { setTransferBusy(null); }
  };
  useEffect(() => {
    if (authLoading) return;
    if (profile && id) {
      void fetchData();
      if (activeOperation === 'roster') void loadTransferRequests();
    }
    else setLoading(false);
  }, [id, profile?.id, authLoading, activeOperation]);

  // Past terms this class has a list for.
  useEffect(() => {
    if (activeOperation !== 'roster' || !id || !profile?.role || !['admin', 'teacher', 'school'].includes(profile.role)) return;
    let cancelled = false;
    fetch(`/api/classes/${id}/term-history`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json && Array.isArray(json.terms)) {
          setTermHistoryList(json.terms);
        }
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, [activeOperation, id, profile?.role, enrollments.length]);

  // Only an empty class needs to know who could come up into it.
  const classIsEmpty = !loading && enrollments.length === 0;
  useEffect(() => {
    if (activeOperation !== 'roster' || !id || !classIsEmpty || !['admin', 'teacher', 'school'].includes(profile?.role ?? '')) {
      setComingUp(0);
      return;
    }
    let cancelled = false;
    fetch(`/api/classes/${id}/enroll`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && Array.isArray(json?.students)) {
          setComingUp(json.students.filter((s: any) => s.is_feeder_promotion && !s.requires_transfer_request).length);
        }
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, [activeOperation, id, profile?.role, classIsEmpty]);

  const [correctingPast, setCorrectingPast] = useState(false);
  const [pastListNote, setPastListNote] = useState('');
  const takeOffPastList = async (student: { id: string; full_name: string; has_report: boolean }) => {
    if (!termSnapshot) return;
    const term = `${termSnapshot.term.term_label} ${termSnapshot.term.academic_year}`;
    const reportNote = student.has_report ? '\n\nThey have a report for that term. The report is kept, and results still show it.' : '';
    if (!window.confirm(`Take ${student.full_name} off this class's ${term} list? You can add them back.${reportNote}`)) return;
    const message = await correctPastList(id, { term_id: termSnapshot.term.id, action: 'remove', student_ids: [student.id] });
    setPastListNote(message ?? `${student.full_name} was taken off the ${term} list.`);
    if (!message) void handleSelectHistoryTerm(termSnapshot.term.id);
  };

  const handleSelectHistoryTerm = async (termId: string) => {
    setSelectedHistoryTermId(termId);
    if (!termId) {
      setTermSnapshot(null);
      return;
    }
    setLoadingTermSnapshot(true);
    try {
      const res = await fetch(`/api/classes/${id}/term-history?term_id=${encodeURIComponent(termId)}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.term) {
        setTermSnapshot({
          term: json.term,
          locked: Boolean(json.locked),
          elsewhere: Boolean(json.elsewhere),
          counts: json.counts ?? { total: 0, active: 0, withdrawn: 0, withReports: 0 },
          students: Array.isArray(json.students) ? json.students : [],
        });
      }
    } catch {
      setTermSnapshot(null);
    } finally {
      setLoadingTermSnapshot(false);
    }
  };

  // Opened from the class list on an earlier term: ?term=…
  const askedTerm = searchParams.get('term');
  const askedTermKey = askedTerm && termHistoryList.some((t) => t.id === askedTerm && !t.is_current) ? `${id}:${askedTerm}` : null;
  const openedTerm = useRef<string | null>(null);
  useEffect(() => {
    if (!askedTermKey || openedTerm.current === askedTermKey) return;
    openedTerm.current = askedTermKey;
    void handleSelectHistoryTerm(askedTermKey.split(':')[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedTermKey]);

  // Keep the realtime matcher in step with this class's loaded work.
  // Must stay above early returns — conditional hooks crash the page after load.
  useEffect(() => {
    classWorkIds.current = {
      assignments: new Set(items.assignments.map((a: any) => a.id)),
      exams: new Set(items.cbt.map((e: any) => e.id)),
    };
  }, [items.assignments, items.cbt]);

  // Live monitor. A week marked taught, a script submitted, an exam finished — wherever it
  // happens, the class reflects it without a refresh.
  //
  // Teaching coverage is owned by ClassTeachingWorkspace's unified response.
  // Learner work still re-runs fetchData because submissions and CBT sessions
  // are keyed on assignment and exam ids already resolved by this page.
  useEffect(() => {
    if (!id || !profile) return;
    const supabase = createClient();

    // assignment_submissions and cbt_sessions carry no class_id, so the subscription
    // cannot be filtered server-side and every submission in the school arrives here.
    // Match the row against this class's own assignments and exams before refetching,
    // or one busy class would refetch every other open class page.
    //
    // A burst still coalesces: marking a whole class's work should cost one refetch.
    let pending: ReturnType<typeof setTimeout> | undefined;
    const refreshLearners = (payload: { new?: Record<string, any>; old?: Record<string, any> }) => {
      const row = payload.new ?? payload.old ?? {};
      const work = classWorkIds.current;
      const mine =
        (row.assignment_id && work.assignments.has(row.assignment_id)) ||
        (row.exam_id && work.exams.has(row.exam_id));
      if (!mine) return;
      clearTimeout(pending);
      pending = setTimeout(() => { void fetchData({ silent: true }); }, 1200);
    };

    const channel = supabase
      .channel(`class_monitor_${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'assignment_submissions' }, refreshLearners)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cbt_sessions' }, refreshLearners)
      .subscribe();

    return () => {
      clearTimeout(pending);
      void supabase.removeChannel(channel);
    };
  }, [id, profile?.id]);



  const assignStudent = async (
    studentId: string,
    targetGradeOverride?: string,
  ) => {
    if (!cls) return;
    setProcessingStudent(studentId);
    try {
      const effectiveTargetGrade = (targetGradeOverride ?? '').trim() || undefined;
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId,
          forceClaim: pasteClaimEnabled === true,
          // Joining or coming back is not a promotion: keep the grade if this class covers it.
          gradeAction: 'fit',
          targetGrade: effectiveTargetGrade,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to enroll student');
      void fetchData({ silent: true });
    } catch (e: any) {
      alert(e.message);
    } finally {
      setProcessingStudent(null);
    }
  };

  const nextStepGradeLabel = (currentGrade?: string | null): string => {
    const canon = canonicalGrade(currentGrade) ?? (currentGrade || '').trim();
    if (!canon) return defaultEntryGradeForClass();
    const idx = (SINGLE_GRADES as readonly string[]).indexOf(canon);
    if (idx >= 0 && idx < SINGLE_GRADES.length - 1) return SINGLE_GRADES[idx + 1];
    return canon;
  };

  const prevStepGradeLabel = (currentGrade?: string | null): string => {
    const canon = canonicalGrade(currentGrade) ?? (currentGrade || '').trim();
    if (!canon) return defaultEntryGradeForClass();
    const idx = (SINGLE_GRADES as readonly string[]).indexOf(canon);
    if (idx > 0) return SINGLE_GRADES[idx - 1];
    return canon;
  };

  const defaultEntryGradeForClass = (): string => {
    if (cls?.qa_grade_key && (SINGLE_GRADES as readonly string[]).includes(cls.qa_grade_key)) {
      return cls.qa_grade_key;
    }
    const band = parseBandLabel(cls?.name?.split('·').pop()?.trim());
    if (band) return `${band.lvl} ${band.low}`;
    return '';
  };

  const buildInitialConfirmGrades = (active: any[]): Record<string, string> => {
    const nextMap: Record<string, string> = {};
    const fallback = defaultEntryGradeForClass();
    for (const s of active) {
      const canon = canonicalGrade(s.grade);
      nextMap[s.id] = canon || (s.grade || '').trim() || fallback;
    }
    return nextMap;
  };

  const openSessionConfirm = () => {
    const active = currentTermStudents;
    setConfirmKeepIds(new Set(active.map((s: any) => s.id)));
    setConfirmGrades(buildInitialConfirmGrades(active));
    setSessionConfirmNotice(null);
    setShowSessionConfirm(true);
    setShowCredSheet(false);
    setRosterOpen(true);
  };

  const loadCredSheet = async () => {
    if (!id) return;
    setCredSheetLoading(true);
    setCredSheetNotice(null);
    try {
      const res = await fetch(`/api/classes/${id}/students?with_credentials=1`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not load student login details');
      const list: CredentialSheetStudent[] = (json.students ?? [])
        .filter((s: any) => s.is_current_term_active !== false && s.session_status !== 'carryover_unconfirmed')
        .map((s: any) => ({
          id: s.id,
          full_name: s.full_name || 'Student',
          grade: s.grade ?? null,
          email: s.email ?? null,
          temp_password: s.temp_password ?? null,
        }))
        .sort((a: CredentialSheetStudent, b: CredentialSheetStudent) => a.full_name.localeCompare(b.full_name));
      setCredSheetRows(list);
    } catch (e: any) {
      setCredSheetNotice(e?.message || 'Could not load student login details');
    } finally {
      setCredSheetLoading(false);
    }
  };

  const openCredSheet = () => {
    setShowCredSheet(true);
    setShowSessionConfirm(false);
    setRosterOpen(true);
    void loadCredSheet();
  };

  const fixOrGenerateClassCreds = async (includeMissingPasswords: boolean) => {
    if (!id) return;
    setCredSheetBusy(true);
    setCredSheetNotice(null);
    try {
      const res = await fetch(`/api/classes/${id}/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'normalize_credentials',
          includeMissingPasswords,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not update credentials');
      setCredSheetNotice(
        json.fixed_count > 0
          ? `Updated ${json.fixed_count} student account${json.fixed_count === 1 ? '' : 's'} with clean firstname123@rillcod.com & Rillcod@XXXX credentials.`
          : 'All students in this class already have clean emails & passwords ready to print.',
      );
      await loadCredSheet();
      await fetchData();
    } catch (e: any) {
      setCredSheetNotice(e?.message || 'Could not update credentials');
    } finally {
      setCredSheetBusy(false);
    }
  };

  const syncAllClassLogins = async () => {
    if (!id) return;
    if (!confirm('Sync every student account in this class so their printed password works immediately in login (and confirm any unconfirmed old emails)?')) return;
    setCredSheetBusy(true);
    setCredSheetNotice(null);
    try {
      const [res, allocRes] = await Promise.all([
        fetch(`/api/classes/${id}/students`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync_class_logins' }),
        }),
        fetch(`/api/classes/${id}/sync-access`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
      ]);
      const json = await res.json().catch(() => ({}));
      const allocJson = await allocRes.json().catch(() => ({}));
      if (!res.ok && !allocRes.ok) throw new Error(json?.error || allocJson?.error || 'Could not sync student logins');
      const syncedTotal = Math.max(Number(json.fixed_count ?? 0), Number(allocJson.syncedCount ?? 0));
      setCredSheetNotice(
        `Synced ${syncedTotal} student account${syncedTotal === 1 ? '' : 's'} — current session placement, CBT exam allocations, and instant login readiness are all active.`,
      );
      await loadCredSheet();
      await fetchData();
    } catch (e: any) {
      setCredSheetNotice(e?.message || 'Could not sync student logins');
    } finally {
      setCredSheetBusy(false);
    }
  };

  const printClassCredSheet = () => {
    const ok = openClassCredentialsPrintSheet({
      className: cls?.name || 'Class',
      schoolName: cls?.schools?.name ?? null,
      students: credSheetRows,
      includeRc: credIncludeRc,
    });
    if (!ok) alert('Could not open print preview. Try Download PDF instead.');
  };

  const downloadClassCredPdf = async () => {
    if (!credSheetRows.length) return;
    setCredSheetBusy(true);
    try {
      await downloadClassCredentialsPdf({
        className: cls?.name || 'Class',
        schoolName: cls?.schools?.name ?? null,
        students: credSheetRows,
        includeRc: credIncludeRc,
      });
      setCredSheetNotice(`Downloaded PDF list for ${credSheetRows.length} student${credSheetRows.length === 1 ? '' : 's'}${credIncludeRc ? ' (with RC)' : ' (Username & Password only)'}.`);
    } catch {
      setCredSheetNotice('Could not generate PDF. Please try Print List instead.');
    } finally {
      setCredSheetBusy(false);
    }
  };

  const copyClassCredSheet = async () => {
    if (!credSheetRows.length) return;
    const host = window.location.origin.replace(/^https?:\/\//, '');
    const text = [
      `${cls?.name || 'Class'} — Student Portal Login${credIncludeRc ? ' & RC' : ''} List`,
      credIncludeRc
        ? `Portal Login: ${host}/login | Result Check: ${host}/result-check`
        : `Portal Login: ${host}/login`,
      '',
      ...credSheetRows.map((s, idx) => {
        const rc = credIncludeRc ? ` | RC: ${formatAccessCardCodeDisplay(accessCardCodeForStudent(s.id))}` : '';
        return `${idx + 1}. ${s.full_name}${s.grade ? ` (${s.grade})` : ''} | Email: ${s.email || '—'} | Pass: ${s.temp_password || '—'}${rc}`;
      }),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCredSheetNotice(`Copied ${credSheetRows.length} student login detail${credSheetRows.length === 1 ? '' : 's'} to clipboard.`);
    } catch {
      setCredSheetNotice('Could not copy — browser blocked clipboard access.');
    }
  };

  const promoteAllConfirmGrades = () => {
    const hasUnconfirmed = currentTermStudents.some((s: any) => s.session_status !== 'confirmed_current');
    setConfirmGrades((prev) => {
      const next = { ...prev };
      for (const s of currentTermStudents) {
        if (!confirmKeepIds.has(s.id)) continue;
        // Avoid double-promoting students who are already confirmed in the current session
        if (hasUnconfirmed && (s as any).session_status === 'confirmed_current') continue;
        const cur = next[s.id] || canonicalGrade(s.grade) || s.grade || '';
        const stepped = nextStepGradeLabel(cur);
        if (stepped) next[s.id] = stepped;
      }
      return next;
    });
  };

  const demoteAllConfirmGrades = () => {
    setConfirmGrades((prev) => {
      const next = { ...prev };
      for (const s of currentTermStudents) {
        if (!confirmKeepIds.has(s.id)) continue;
        const cur = next[s.id] || canonicalGrade(s.grade) || s.grade || '';
        const stepped = prevStepGradeLabel(cur);
        if (stepped) next[s.id] = stepped;
      }
      return next;
    });
  };

  const revertConfirmGrades = () => {
    setConfirmKeepIds(new Set(currentTermStudents.map((s: any) => s.id)));
    setConfirmGrades(buildInitialConfirmGrades(currentTermStudents));
  };

  const undoLastSessionConfirmSave = async () => {
    if (!id || !lastSavedGradeSnapshot || lastSavedGradeSnapshot.length === 0) return;
    setSavingSessionConfirm(true);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: lastSavedGradeSnapshot }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not revert saved grades');
      const restoredMap: Record<string, string> = {};
      for (const item of lastSavedGradeSnapshot) restoredMap[item.studentId] = item.grade;
      setConfirmGrades((prev) => ({ ...prev, ...restoredMap }));
      setLastSavedGradeSnapshot(null);
      setSessionConfirmNotice({
        summary: `Reverted ${lastSavedGradeSnapshot.length} student grade${lastSavedGradeSnapshot.length === 1 ? '' : 's'} back to previous values.`,
        added: [],
        errors: [],
      });
      await fetchData();
    } catch (e: any) {
      alert(e?.message || 'Could not revert saved grades');
    } finally {
      setSavingSessionConfirm(false);
    }
  };

  /** The whole class answered at once: who is here this session, and who left. */
  const saveReturning = async (hereIds: string[], leftIds: string[]) => {
    if (!id || savingSessionConfirm) return;
    const fallbackGrade = defaultEntryGradeForClass() || '';
    const targets = currentTermStudents.filter((s: any) => hereIds.includes(s.id));
    const updates = targets.map((s: any) => ({ studentId: s.id as string, grade: (canonicalGrade(s.grade) || s.grade || '').trim() || fallbackGrade }));
    const without = targets.filter((_: any, i: number) => !updates[i].grade);
    if (without.length > 0) {
      alert(`Choose the grade for ${sayNames(without.map((s: any) => s.full_name))} first.`);
      return;
    }
    setSavingSessionConfirm(true);
    setSessionConfirmNotice(null);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates, withdrawStudentIds: leftIds, defaultGrade: fallbackGrade || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The class was not saved. Please try again.');
      const gone = new Set(leftIds);
      const leaving = currentTermStudents.filter((s: any) => gone.has(s.id));
      setLastClearedReturningIds(leftIds);
      setSessionConfirmNotice({
        summary: [
          hereIds.length ? `${hereIds.length} ${hereIds.length === 1 ? 'learner is' : 'learners are'} here for ${currentSessionLabel}.` : '',
          leaving.length ? `${sayNames(leaving.map((s: any) => s.full_name))} left. The results are kept.` : '',
          'Did anybody new come?',
        ].filter(Boolean).join(' '),
        added: [],
        errors: [],
      });
      setEnrollments((prev) => prev.filter((s: any) => !gone.has(s.id)).map((s: any) => (hereIds.includes(s.id) ? { ...s, session_status: 'confirmed_current' } : s)));
      setFormerEnrollments((prev) => [...leaving.map((s: any) => ({ ...s, roster_status: 'withdrawn' })), ...prev.filter((s: any) => !gone.has(s.id))]);
      setRosterFilter('current_session');
      void refreshRosterSilently();
    } catch (e: any) {
      alert(e?.message || 'The class was not saved. Please try again.');
    } finally {
      setSavingSessionConfirm(false);
    }
  };

  /**
   * 1-tap "Start Afresh": remove all unconfirmed carryover students from this
   * class roster (their historical reports & records stay untouched).
   */
  // Lightweight background roster refresh (no full-page reload or input blocking)
  const closeAdd = () => {
    const { logins, changed } = addCarry.current;
    setAddOpen(false);
    if (logins.length) {
      // New logins move to the class page's own card, where they can be printed.
      setIssuedCredentials((prev) => [
        ...logins.map((a) => ({ studentId: a.id, fullName: a.name, email: a.email ?? '', password: a.password ?? '', grade: a.grade })),
        ...prev.filter((p) => !logins.some((a) => a.id === p.studentId)),
      ]);
    }
    addCarry.current = { ...addCarry.current, logins: [], changed: false };
    const url = new URL(window.location.href);
    if (url.searchParams.has('add')) {
      url.searchParams.delete('add');
      url.searchParams.delete('name');
      window.history.replaceState(null, '', url.toString());
    }
    if (changed) {
      setRosterFilter('current_session');
      setRosterSearch('');
      void refreshRosterSilently();
    }
  };

  const refreshRosterSilently = async () => {
    if (!id) return;
    try {
      const res = await fetch(`/api/classes/${id}/students?light=1`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        if (Array.isArray(json.students)) setEnrollments(json.students);
        if (Array.isArray(json.former_students)) setFormerEnrollments(json.former_students);
      }
    } catch { /* non-blocking background sync */ }
  };

  const clearReturningStudentsAfresh = async (mode: 'unconfirmed_only' | 'all' = 'unconfirmed_only', only?: string) => {
    if (!id || savingSessionConfirm) return;
    const unconfirmedTargets = currentTermStudents.filter(
      (s: any) => s.session_status === 'carryover_unconfirmed',
    );
    const targets = only
      ? unconfirmedTargets.filter((s: any) => s.id === only)
      : mode === 'all' || unconfirmedTargets.length === 0
        ? currentTermStudents
        : unconfirmedTargets;
    if (targets.length === 0) return;
    // One learner answered for by name can be undone at once, so no second question is asked.
    const here = targets.filter((s: any) => s.session_status === 'confirmed_current').length;
    const confirmed = Boolean(only) || window.confirm(
      (here ? `Careful: ${here === 1 ? '1 of them is' : `${here} of them are`} in this class this school year.\n\n` : '') +
      `Take ${targets.length === 1 ? 'this learner' : `these ${targets.length} learners`} out of ${cls?.name || 'this class'}?\n\n${targets.map((s: any) => s.full_name).join(', ')}\n\nTheir results are kept, and you can undo this.`,
    );
    if (!confirmed) return;
    setSavingSessionConfirm(true);
    setSessionConfirmNotice(null);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: [],
          withdrawStudentIds: targets.map((s: any) => s.id),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not clear returning students');
      const clearedIds = targets.map((s: any) => s.id as string).filter(Boolean);
      const clearedSet = new Set(clearedIds);
      setLastClearedReturningIds((before) => (only ? [...new Set([...before, ...clearedIds])] : clearedIds));
      // Instant optimistic update — zero waiting for full page reload
      setEnrollments((prev) => prev.filter((s: any) => !clearedSet.has(s.id)));
      setFormerEnrollments((prev) => [
        ...targets.map((t: any) => ({ ...t, roster_status: 'withdrawn' })),
        ...prev.filter((p: any) => !clearedSet.has(p.id)),
      ]);
      setRosterFilter('current_session');
      setSessionConfirmNotice({
        summary: `${sayNames(targets.map((s: any) => s.full_name))} ${targets.length === 1 ? 'was' : 'were'} taken out of this class. The results are kept.`,
        added: [],
        errors: [],
      });
      void refreshRosterSilently();
      if (!only) setTimeout(() => rosterSearchInputRef.current?.focus(), 60);
    } catch (e: any) {
      alert(e?.message || 'Could not take them out of the class');
    } finally {
      setSavingSessionConfirm(false);
    }
  };

  const undoLastClearReturning = async () => {
    if (!id || savingSessionConfirm || lastClearedReturningIds.length === 0) return;
    setSavingSessionConfirm(true);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reinstateStudentIds: lastClearedReturningIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not restore cleared students');
      const restoredCount = lastClearedReturningIds.length;
      setLastClearedReturningIds([]);
      setSessionConfirmNotice({
        summary: `${restoredCount} learner${restoredCount === 1 ? ' is' : 's are'} back in this class.`,
        added: [],
        errors: [],
      });
      await refreshRosterSilently();
    } catch (e: any) {
      alert(e?.message || 'Could not restore cleared students');
    } finally {
      setSavingSessionConfirm(false);
    }
  };

  const submitSessionConfirm = async () => {
    if (!id) return;
    const leaving = currentTermStudents.filter((s: any) => !confirmKeepIds.has(s.id));
    const leavingHere = leaving.filter((s: any) => s.session_status === 'confirmed_current').length;
    if (leaving.length > 0 && !window.confirm(
      (leavingHere ? `Careful: ${leavingHere === 1 ? '1 of them is' : `${leavingHere} of them are`} in this class this school year.\n\n` : '') +
      `Take ${leaving.length} learner${leaving.length === 1 ? '' : 's'} off this class?\n\n${leaving.map((s: any) => s.full_name).join(', ')}\n\nTheir results stay safe.`,
    )) return;
    setSavingSessionConfirm(true);
    setSessionConfirmNotice(null);
    try {
      const updates: Array<{ studentId: string; grade: string }> = [];
      const previousSnapshot: Array<{ studentId: string; grade: string }> = [];
      for (const s of currentTermStudents) {
        if (!confirmKeepIds.has(s.id)) continue;
        const targetG = (confirmGrades[s.id] || s.grade || '').trim();
        const prevG = (canonicalGrade(s.grade) || s.grade || '').trim();
        if (!targetG) continue;
        updates.push({ studentId: s.id, grade: targetG });
        if (prevG && prevG !== targetG) previousSnapshot.push({ studentId: s.id, grade: prevG });
      }
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates, withdrawStudentIds: leaving.map((s: any) => s.id) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save the class list');
      if (previousSnapshot.length > 0) setLastSavedGradeSnapshot(previousSnapshot);
      const parts: string[] = [];
      if (json.updatedCount) parts.push(`${json.updatedCount} in the class`);
      if (json.withdrawnCount) parts.push(`${json.withdrawnCount} taken off`);
      setSessionConfirmNotice({ summary: parts.length ? `Saved: ${parts.join(', ')}.` : 'Nothing needed changing.', added: [], errors: [] });
      const resetCreds = Array.isArray(json.resetCredentials) ? json.resetCredentials : [];
      if (resetCreds.length > 0) {
        setIssuedCredentials((prev) => [...resetCreds, ...prev.filter((p) => !resetCreds.some((r: any) => r.studentId === p.studentId))]);
      }
      await refreshRosterSilently();
    } catch (e: any) {
      alert(e.message || 'Could not update roster');
    } finally {
      setSavingSessionConfirm(false);
    }
  };

  const resetStudentPasswords = async (ids: string[]) => {
    if (!id || ids.length === 0) return;
    setResettingPasswords(ids.length === 1 ? ids[0] : 'bulk');
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetPasswordIds: ids }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not reset password(s)');
      const creds = Array.isArray(json.resetCredentials) ? json.resetCredentials : [];
      if (creds.length > 0) {
        setIssuedCredentials((prev) => [
          ...creds,
          ...prev.filter((p) => !creds.some((c: any) => c.studentId === p.studentId)),
        ]);
      }
    } catch (e: any) {
      alert(e.message || 'Failed to reset password');
    } finally {
      setResettingPasswords(null);
    }
  };

  const printIssuedCredentials = (
    creds = issuedCredentials,
  ) => {
    if (!creds.length) return;
    const cards = creds
      .map(
        (c, i) => `
      <div style="border:1.5px solid #cbd5e1;border-radius:10px;padding:12px 14px;page-break-inside:avoid;background:#fff;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:8px;">
          <strong style="font-size:13px;color:#0f172a;">${i + 1}. ${c.fullName}</strong>
          <span style="font-size:10px;font-weight:700;color:#4338ca;background:#eef2ff;padding:2px 8px;border-radius:99px;">${c.grade || cls?.name || 'Student'}</span>
        </div>
        <div style="font-size:11px;color:#334155;line-height:1.6;">
          <div><strong>Class:</strong> ${cls?.name || '—'}</div>
          <div><strong>Login Email:</strong> <span style="font-family:monospace;">${c.email}</span></div>
          <div><strong>Auto Password:</strong> <span style="font-family:monospace;font-weight:800;color:#047857;">${c.password}</span></div>
          <div style="font-size:10px;color:#64748b;margin-top:4px;">Portal: ${window.location.origin}/login</div>
        </div>
      </div>`,
      )
      .join('');
    printHtml(`<!doctype html><html><head><title>Login Slips — ${cls?.name || 'Class'}</title></head><body style="font-family:system-ui,-apple-system,sans-serif;padding:20px;background:#f8fafc;">
      <div style="max-width:860px;margin:0 auto;">
        <h2 style="margin:0 0 4px;font-size:18px;color:#0f172a;">Student Login Slips — ${cls?.name || ''}</h2>
        <p style="margin:0 0 16px;font-size:12px;color:#64748b;">Generated ${new Date().toLocaleDateString('en-GB')} · ${creds.length} account(s)</p>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;">${cards}</div>
      </div>
    </body></html>`);
  };







  const beginEditIdentity = (s: any) => {
    setEditingStudentId(s.id);
    setEditName(s.full_name || '');
    setEditGrade(s.grade || '');
    setEditClassId(s.class_id || id || '');
    setEditResetPassword(false);
  };

  // Save a corrected name/grade. The endpoint cleans the name, normalises the grade, and
  // round-trips both to portal_users (source of truth), the students shadow, and auth.
  const saveIdentity = async (studentId: string) => {
    if (!editName.trim()) { alert('Name cannot be empty'); return; }
    setSavingIdentity(true);
    try {
      if (editClassId && editClassId !== id) {
        const moveRes = await fetch(`/api/classes/${editClassId}/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentId }) });
        const moveJson = await moveRes.json();
        if (!moveRes.ok) throw new Error(moveJson.error || 'Failed to change section');
      }
      const res = await fetch(`/api/portal-users/${studentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: editName.trim(), grade: editGrade || null }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to save');
      if (editResetPassword) {
        await resetStudentPasswords([studentId]);
      }
      setEditingStudentId(null);
      setEditResetPassword(false);
      await fetchData();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSavingIdentity(false);
    }
  };

  const moveStudentToClass = async (student: any, destinationClassId: string) => {
    if (!destinationClassId || destinationClassId === id) return;
    const destination = destinationClasses.find((candidate: any) => candidate.id === destinationClassId);
    if (!destination) return;
    const term = destination.academic_terms ? `${destination.academic_terms.term_label} ${destination.academic_terms.academic_year}` : 'its assigned term';
    if (!window.confirm(`Move ${student.full_name} to ${destination.name} (${term})? This updates the official grade, section and term roster.`)) return;
    setMovingStudent(student.id);
    try {
      const res = await fetch(`/api/classes/${destinationClassId}/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentId: student.id, promoteToClassGrade: true }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to move student');
      await fetchData();
    } catch (error: any) {
      alert(error.message || 'Failed to move student. If another teacher owns the destination, use Transfer for approval.');
    } finally { setMovingStudent(null); }
  };

  const bulkMoveSelectedToClass = async (destinationClassId: string) => {
    if (!destinationClassId || destinationClassId === id || checkedEnrollIds.size === 0) return;
    const destination = destinationClasses.find((candidate: any) => candidate.id === destinationClassId);
    if (!destination) return;
    const ids = [...checkedEnrollIds];
    const term = destination.academic_terms ? `${destination.academic_terms.term_label} ${destination.academic_terms.academic_year}` : 'its assigned term';
    if (!window.confirm(`Move ${ids.length} selected student${ids.length !== 1 ? 's' : ''} to ${destination.name} (${term})?`)) return;
    setMovingStudent('bulk');
    try {
      const res = await fetch(`/api/classes/${destinationClassId}/enroll`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentIds: ids, promoteToClassGrade: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to move selected students');
      const skipMsg = enrollSkipMessage(json, ids.length);
      if (skipMsg) alert(skipMsg);
      setCheckedEnrollIds(new Set());
      await fetchData();
    } catch (error: any) {
      alert(error.message || 'Failed to move selected students.');
    } finally {
      setMovingStudent(null);
    }
  };
  const bulkSetSelectedGrade = async (targetGrade: string) => {
    const chosen = enrollments.filter((s: any) => checkedEnrollIds.has(s.id));
    if (!targetGrade || chosen.length === 0) return;
    const save = async (list: Array<{ studentId: string; grade: string }>) => {
      const byId = new Map(list.map((u) => [u.studentId, u.grade]));
      setBulkSettingGrade(true);
      setEnrollments((prev) => prev.map((s: any) => (byId.has(s.id) ? { ...s, grade: byId.get(s.id) } : s)));
      try {
        const res = await fetch(`/api/classes/${id}/enroll`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmUpdates: list }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'The grades were not saved. Please try again.');
        return true;
      } catch (error: any) {
        toast.error(error.message || 'The grades were not saved. Please try again.');
        return false;
      } finally {
        setBulkSettingGrade(false);
        void fetchData({ silent: true });
      }
    };
    if (!(await save(chosen.map((s: any) => ({ studentId: s.id, grade: targetGrade }))))) return;
    setCheckedEnrollIds(new Set());
    const before = chosen.filter((s: any) => s.grade).map((s: any) => ({ studentId: s.id, grade: s.grade as string }));
    toast.success(`${chosen.length} learner${chosen.length === 1 ? ' is' : 's are'} now in ${targetGrade}.`, {
      duration: 10_000,
      action: before.length === chosen.length ? { label: 'Undo', onClick: () => void save(before) } : undefined,
    });
  };
  const removeStudent = async (studentId: string) => {
    if (!confirm(
      'Withdraw this learner from the active class roster?\n\n'
      + 'They leave live attendance and grading for this term. Published reports stay on file.\n'
      + 'Parents and the learner can still log in to view report cards and other history.',
    )) return;
    setProcessingStudent(studentId);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to remove student');
      await fetchData();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setProcessingStudent(null);
    }
  };

  // Withdraw every ticked learner in one call — the roster's bulk arm of removeStudent.
  const bulkUnenrol = async () => {
    if (checkedEnrollIds.size === 0) return;
    const names = enrollments
      .filter((e: any) => checkedEnrollIds.has(e.id))
      .map((e: any) => e.full_name)
      .join(', ');
    if (!confirm(
      `Withdraw ${checkedEnrollIds.size} student${checkedEnrollIds.size > 1 ? 's' : ''} from this class?\n\n${names}\n\n`
      + 'They leave live attendance and grading for this term. Published reports stay on file.\n'
      + 'Parents and learners can still log in to view report cards and other history.',
    )) return;
    setBulkRemoving(true);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentIds: [...checkedEnrollIds] }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        alert(json.error || 'Unenrol failed');
        return;
      }
      await fetchData();
      setCheckedEnrollIds(new Set());
    } finally {
      setBulkRemoving(false);
    }
  };

  const toggleWithdrawn = (studentId: string) => {
    setCheckedWithdrawnIds(prev => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId); else next.add(studentId);
      return next;
    });
  };

  // Permanently wipe the given (or ticked) withdrawn students from the whole system.
  const bulkHardDelete = async (confirmDestroy = false, idsArg?: string[]) => {
    const ids = idsArg ?? [...checkedWithdrawnIds];
    if (ids.length === 0) return;
    if (!confirmDestroy && !confirm(`Permanently delete ${ids.length} withdrawn student${ids.length > 1 ? 's' : ''} from the ENTIRE system?\n\nThis erases their account, records and history everywhere. This cannot be undone.`)) return;
    setHardDeleting(true);
    try {
      const res = await fetch('/api/portal-users/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, confirmDestroy, classId: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to delete');

      // Some accounts hold paid cards / published reports — confirm a second time to wipe those.
      if (Array.isArray(json.needsConfirmation) && json.needsConfirmation.length > 0) {
        const lines = json.needsConfirmation.map((n: any) => `• ${n.name}: ${n.valuables?.summary ?? 'has records'}`).join('\n');
        if (confirm(`${json.deleted?.length ?? 0} deleted.\n\nThese still hold PAID cards or PUBLISHED reports:\n\n${lines}\n\nDelete these too — permanently?`)) {
          const flaggedIds = json.needsConfirmation.map((n: any) => n.id);
          await fetchData();
          await bulkHardDelete(true, flaggedIds); // force-wipe only the flagged ones
          return;
        }
      }
      if (Array.isArray(json.blocked) && json.blocked.length > 0) {
        alert(`${json.deleted?.length ?? 0} deleted. ${json.blocked.length} skipped:\n\n${json.blocked.map((b: any) => `• ${b.reason}`).join('\n')}`);
      }
      setCheckedWithdrawnIds(new Set());
      await fetchData();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setHardDeleting(false);
    }
  };

  const handleEditSession = (s: any) => {
    setEditingSession(s);
    setSessionForm({
      topic: s.topic || '',
      session_date: s.session_date || '',
      start_time: s.start_time || '',
      end_time: s.end_time || '',
      notes: s.notes || ''
    });
  };

  // saveEditedSession lived here: an edit-only copy of the save the session
  // modal already performs inline, where one handler covers both new and edit.
  // It had no callers.

  const deleteSession = async (sessId: string) => {
    if (!confirm('Remove this session? Test registers can be cleared while cleanup is Flexible.')) return;
    try {
      const res = await fetch(`/api/class-sessions/${sessId}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Delete failed');
      await fetchData();
    } catch (e: any) {
      alert(e.message);
    }
  };

  const loadReachableStudents = async () => {
    if (!id) return;
    setLoadingReachable(true);
    try {
      const res = await fetch(`/api/classes/${id}/broadcast`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not resolve WhatsApp audience');
      const eligible = new Set<string>(json.eligible_student_ids ?? []);
      setReachableStudents(enrollments.filter((student: any) => eligible.has(student.id || student.portal_user_id)));
      setBroadcastAudience(json);
    } catch (error) {
      console.error('Error loading WhatsApp audience:', error);
      setReachableStudents([]);
      setBroadcastAudience(null);
    } finally {
      setLoadingReachable(false);
    }
  };
  const handleBroadcast = async () => {
    if (!broadcastForm.text.trim()) return;
    setBroadcasting(true);
    try {
      const res = await fetch(`/api/classes/${id}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...broadcastForm, template_variables: broadcastForm.template_variables.split(',').map(v => v.trim()).filter(Boolean) })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to broadcast');

      // Show detailed success message with actual counts
      const message = json.message || `WhatsApp broadcast sent to ${json.messages_sent || json.queued} students`;
      alert(message);

      setShowBroadcastModal(false);
      setBroadcastForm({ text: '', mediaUrl: '', use_template: false, template_name: '', template_variables: '' });
      setReachableStudents([]);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setBroadcasting(false);
    }
  };

  const handleExportLogins = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const issuedDate = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const docRef = `RC-${cls.id?.slice(0, 8).toUpperCase()}-${Date.now().toString().slice(-6)}`;

    // Deduplicate enrollments and default to confirmed current-session learners
    const exportSource = confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : currentTermStudents;
    const uniqueEnrollments = Array.from(new Map(exportSource.map((e: any) => [e.portal_user_id || e.id, e])).values());

    const enrRows = uniqueEnrollments.map((enr: any, idx: number) => `
      <tr style="page-break-inside: avoid;">
        <td style="text-align:center; font-weight:700; color:#64748b;">${idx + 1}</td>
        <td>
          <div style="font-weight:700; color:#1e293b; font-size:13px;">${enr.full_name || '—'}</div>
          ${enr.section_class ? `<div style="font-size:10px; color:#94a3b8; margin-top:2px;">Section: ${enr.section_class}</div>` : ''}
        </td>
        <td style="font-size:12px; color:#334155;">${cls.name}</td>
        <td style="font-size:12px; color:#334155;">${enr.email || 'N/A'}</td>
        <td style="text-align:center;">
          <div style="display:inline-block; width:130px; border-bottom:1.5px solid #94a3b8; margin-top:10px;">&nbsp;</div>
        </td>
        <td style="text-align:center;">
          <div style="border:1px solid #e2e8f0; border-radius:4px; padding:6px 4px; font-size:10px; color:#94a3b8;">Acknowledgement</div>
        </td>
      </tr>
    `).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Student Access Register — ${cls.name} — ${issuedDate}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4; margin: 18mm 15mm 20mm 15mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; background: #fff; font-size: 12px; line-height: 1.5; }

    /* ─ Letterhead ─ */
    .letterhead { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 12px; border-bottom: 3px solid #1e293b; margin-bottom: 16px; }
    .brand-logo { display: flex; align-items: center; gap: 10px; }
    .brand-logo img { height: 52px; width: auto; object-fit: contain; }
    .brand-text .name { font-size: 20px; font-weight: 900; color: #1e293b; letter-spacing: 0.5px; text-transform: uppercase; }
    .brand-text .tag { font-size: 8.5px; font-weight: 700; color: #64748b; letter-spacing: 2.5px; text-transform: uppercase; }
    .partner-block { text-align: right; }
    .partner-block .school-logo { height: 48px; width: auto; max-width: 140px; object-fit: contain; margin-bottom: 4px; display: block; margin-left: auto; }
    .partner-block .school-name { font-size: 12px; font-weight: 800; color: #4F46E5; text-transform: uppercase; letter-spacing: 0.5px; }
    .partner-block .school-tag { font-size: 9px; color: #94a3b8; }

    /* ─ Title block ─ */
    .doc-title-block { text-align: center; margin: 14px 0 10px; border: 1px solid #e2e8f0; padding: 10px 20px; border-radius: 6px; background: #f8fafc; }
    .doc-title { font-size: 16px; font-weight: 900; text-transform: uppercase; letter-spacing: 1.5px; color: #0f172a; }
    .doc-subtitle { font-size: 9.5px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; margin-top: 2px; }
    .doc-ref { font-size: 9px; color: #94a3b8; margin-top: 4px; }

    /* ─ Metadata grid ─ */
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; margin: 12px 0; }
    .meta-cell { padding: 8px 12px; border-right: 1px solid #e2e8f0; }
    .meta-cell:last-child { border-right: none; }
    .meta-cell .meta-label { font-size: 8.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; }
    .meta-cell .meta-value { font-size: 12px; font-weight: 700; color: #1e293b; margin-top: 2px; }

    /* ─ Instruction box ─ */
    .instruction { font-size: 10px; color: #64748b; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; padding: 7px 12px; margin-bottom: 12px; }
    .instruction strong { color: #92400e; }

    /* ─ Table ─ */
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    thead { background: #1e293b; color: #fff; }
    thead th { padding: 9px 10px; text-align: left; font-weight: 800; font-size: 9.5px; letter-spacing: 0.8px; text-transform: uppercase; }
    thead th:first-child { text-align: center; width: 36px; }
    tbody tr { border-bottom: 1px solid #f1f5f9; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody td { padding: 9px 10px; vertical-align: middle; }

    /* ─ Footer ─ */
    .doc-footer { margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .signature-box { text-align: center; }
    .sig-line { display: inline-block; width: 180px; border-bottom: 1.5px solid #334155; margin-bottom: 4px; }
    .sig-label { font-size: 9px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; }
    .footer-note { font-size: 9px; color: #94a3b8; text-align: right; max-width: 300px; }
    .footer-note strong { color: #64748b; }

    /* ─ Print controls (screen only) ─ */
    .screen-only { margin: 24px 0; text-align: center; }
    .print-btn { padding: 12px 32px; background: #1e293b; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 14px; letter-spacing: 0.5px; }
    .print-btn:hover { background: #334155; }
    @media print { .screen-only { display: none; } }
  </style>
</head>
<body>

  <!-- LETTERHEAD -->
  <div class="letterhead">
    <div class="brand-logo">
      <img src="/images/logo.png" alt="Rillcod Technologies Logo" onerror="this.style.display='none'" />
      <div class="brand-text">
        <div class="name">Rillcod Technologies</div>
        <div class="tag">Future-Proof STEM Education</div>
      </div>
    </div>
    <div class="partner-block">
      ${cls.schools?.logo_url ? `<img src="${cls.schools.logo_url}" alt="${cls.schools?.name || 'School'} Logo" class="school-logo" onerror="this.style.display='none'" />` : ''}
      <div class="school-name">${cls.schools?.name || 'Partner Institution'}</div>
      <div class="school-tag">Affiliated Academic Partner</div>
    </div>
  </div>

  <!-- DOCUMENT TITLE -->
  <div class="doc-title-block">
    <div class="doc-title">Student Access Register</div>
    <div class="doc-subtitle">Official Portal Login Credentials — Confidential</div>
    <div class="doc-ref">Document Ref: ${docRef} &nbsp;|&nbsp; Issued: ${issuedDate}</div>
  </div>

  <!-- METADATA GRID -->
  <div class="meta-grid">
    <div class="meta-cell">
      <div class="meta-label">Class / Group</div>
      <div class="meta-value">${cls.name}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-label">Programme</div>
      <div class="meta-value">${cls.programs?.name || 'N/A'}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-label">Facilitator</div>
      <div class="meta-value">${cls.portal_users?.full_name || 'N/A'}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-label">Total Students</div>
      <div class="meta-value">${enrollments.length}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-label">Class Status</div>
      <div class="meta-value" style="text-transform:capitalize;">${cls.status || 'Active'}</div>
    </div>
    <div class="meta-cell">
      <div class="meta-label">Date Issued</div>
      <div class="meta-value">${issuedDate}</div>
    </div>
  </div>

  <!-- INSTRUCTION -->
  <div class="instruction">
    <strong>INSTRUCTIONS:</strong> Distribute this register to each student. Each student must write their assigned password in the designated field and sign the acknowledgement column upon receipt. This document is <strong>CONFIDENTIAL</strong> — do not share publicly. Passwords should be changed by students upon first login.
  </div>

  <!-- STUDENTS TABLE -->
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Student Full Name</th>
        <th>Class / Group</th>
        <th>Portal Email Address (Login ID)</th>
        <th style="text-align:center; width:140px;">Assigned Password</th>
        <th style="text-align:center; width:80px;">Signature</th>
      </tr>
    </thead>
    <tbody>
      ${enrRows}
    </tbody>
  </table>

  <!-- FOOTER / SIGNATURES -->
  <div class="doc-footer">
    <div class="signature-box">
      <div class="sig-line">&nbsp;</div><br/>
      <div class="sig-label">Facilitator Signature &amp; Date</div>
    </div>
    <div class="signature-box">
      <div class="sig-line">&nbsp;</div><br/>
      <div class="sig-label">School Authority / Stamp</div>
    </div>
    <div class="footer-note">
      <strong>Rillcod Technologies Portal</strong><br/>
      Powered by Rillcod Technologies — rillcod.com<br/>
      This document is an official school record.<br/>
      Ref: ${docRef}
    </div>
  </div>

  <!-- PRINT BUTTON (screen only) -->
  <div class="screen-only">
    <button class="print-btn" onclick="window.print()">🖨 Print Official Register (A4)</button>
  </div>

</body>
</html>`;

    printWindow.document.write(html);
    printWindow.document.close();
    // Auto-trigger print dialog after load
    printWindow.onload = () => { printWindow.focus(); };
  };

  if (authLoading || loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-muted-foreground text-sm">Loading class...</p>
      </div>
    </div>
  );

  if (!canView) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="bg-card shadow-sm border border-border rounded-xl p-8 text-center max-w-sm">
        <ExclamationTriangleIcon className="w-12 h-12 text-rose-600/40 dark:text-rose-400/40 mx-auto mb-4" />
        <p className="text-muted-foreground text-sm">You need staff access to view this page.</p>
      </div>
    </div>
  );

  if (error || !cls) return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-6 mobile-page-root">
      <div className="w-16 h-16 bg-rose-500/10 flex items-center justify-center border border-rose-500/20">
        <ExclamationTriangleIcon className="w-8 h-8 text-rose-600 dark:text-rose-400" />
      </div>
      <div className="text-center space-y-2">
        <p className="text-rose-600 dark:text-rose-400 font-bold text-sm">{error ?? 'Class not found'}</p>
        <p className="text-muted-foreground text-xs">The class could not be loaded.</p>
      </div>
      <Link href="/dashboard/classes" className="px-6 py-2.5 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-sm font-bold transition-all">
        Back to Classes
      </Link>
    </div>
  );

  const enrollmentType = cls.academic_offerings?.enrollment_type ?? 'school';
  const isTermBased = enrollmentType === 'school' || enrollmentType === 'online';
  const pathwayLabel = enrollmentType === 'online'
    ? 'Online School'
    : enrollmentType === 'special'
      ? 'Special Programme'
      : enrollmentType === 'in_person'
        ? 'In-person Programme'
        : 'Regular School';
  const liveSessionBoundary = getSessionBoundary();
  const termLabel = isTermBased
    ? (cls.academic_terms
      ? `${cls.academic_terms.term_label} ${cls.academic_terms.academic_year}`
      : cls.academic_offering_periods?.label || `${liveSessionBoundary.termLabel} ${liveSessionBoundary.periodLabel}`)
    : (cls.academic_offering_periods?.label
      || (cls.academic_terms ? `${cls.academic_terms.term_label} ${cls.academic_terms.academic_year}` : null)
      || `${liveSessionBoundary.termLabel} ${liveSessionBoundary.periodLabel}`);
  /**
   * Per-learner signal for the roster, built from the submissions and CBT sessions the
   * page already loads — no extra queries. Deliberately shallow: enough to spot who is
   * behind at a glance, with the Learner Progress workspace carrying the real analysis.
   * `enr.id` is the portal_users id, which is what both tables key on.
   */
  const classWorkTotal = items.assignments.length + items.cbt.length;
  const learnerSignal = (() => {
    const totalWork = classWorkTotal;
    const map = new Map<string, { done: number; total: number; average: number | null }>();
    for (const enr of enrollments as any[]) {
      const subs = items.submissions.filter((s: any) => (s.portal_user_id ?? s.user_id) === enr.id);
      const sessions = items.cbtSessions.filter((s: any) => s.user_id === enr.id);
      const scores = [
        ...subs.map((s: any) => s.grade),
        ...sessions.map((s: any) => s.score),
      ].filter((v): v is number => typeof v === 'number');
      map.set(enr.id, {
        done: subs.length + sessions.length,
        total: totalWork,
        average: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      });
    }
    return map;
  })();

  const currentTermStudents = enrollments.filter((student: any) => student.is_current_term_active !== false);
  const confirmedCurrentStudents = currentTermStudents.filter((student: any) => student.session_status !== 'carryover_unconfirmed');
  const unconfirmedCarryoverStudents = currentTermStudents.filter((student: any) => student.session_status === 'carryover_unconfirmed');
  const inactiveTermStudents = [
    ...enrollments.filter((student: any) => student.is_current_term_active === false),
    ...formerEnrollments,
  ];

  // ── Band-fit health: the class name's last segment is its grade band ("Basic 1-3").
  //    A student is "off-band" when their canonical grade parses to a real level/number the
  //    class band does not cover. The grade comes from the clean portal_users.grade column;
  //    section_class is only a legacy fallback. Unparseable grades are never flagged.
  //    Only confirmed current-session students trigger off-band or missing-report alarms. ──
  const classBand = parseBandLabel(cls.name?.split('·').pop()?.trim());
  const studentGrade = (student: any) => student.grade || student.section_class;
  const isOffBand = (student: any): boolean => {
    if (!classBand) return false;
    const g = studentGrade(student);
    if (!parseGrade(g)) return false; // unknown grade — don't flag
    return !bandCoversGrade(classBand, g);
  };
  /** This class's grades: from its name, or from who is in it when the class mixes levels. */
  const classGrades = SINGLE_GRADES.filter((g) => (classBand ? bandCoversGrade(classBand, g) : currentTermStudents.some((s: any) => canonicalGrade(s.grade) === g)));
  const changeGrade = async (student: any, grade: string) => {
    const show = (g: string | null) => setEnrollments((prev) => prev.map((s: any) => (s.id === student.id ? { ...s, grade: g } : s)));
    setSavingGradeId(student.id);
    show(grade);
    try {
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updateStudent: { studentId: student.id, grade } }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      toast.success(`${student.full_name} is now in ${grade}.`);
    } catch (e: any) {
      show(student.grade ?? null);
      toast.error(e?.message || 'The grade was not saved. Please try again.');
    } finally {
      setSavingGradeId(null);
    }
  };
  /** Shown when everyone ticked has the same grade. */
  const tickedGrades = new Set(enrollments.filter((s: any) => checkedEnrollIds.has(s.id)).map((s: any) => s.grade || ''));
  const tickedGrade: string = tickedGrades.size === 1 ? [...tickedGrades][0] : '';
  const offBandCount = confirmedCurrentStudents.filter(isOffBand).length;
  // Progress-report coverage — how many confirmed current-session students have a PUBLISHED report.
  const reportedCount = confirmedCurrentStudents.filter((s: any) => s.has_published_report).length;
  const needsReportCount = confirmedCurrentStudents.length - reportedCount;

  // ── Smart roster search: token-order-independent match across name, email, grade, section ──
  const tokenMatches = (haystack: string, rawQuery: string): boolean => {
    const tokens = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    const lower = haystack.toLowerCase();
    return tokens.every((t) => lower.includes(t));
  };
  const rosterQ = rosterSearch.trim().toLowerCase();
  const rosterMultiTerms = rosterQ.includes(',') || rosterQ.includes(';')
    ? rosterQ.split(/[,;]+/).map((t) => t.trim()).filter((t) => t.length >= 2)
    : [];
  const matchesRosterText = (student: any) => {
    if (!rosterQ) return true;
    if (rosterMultiTerms.length > 0) {
      return rosterMultiTerms.some((term) => matchesStudentQuery(student, term));
    }
    return matchesStudentQuery(student, rosterQ);
  };
  const matchesRoster = (student: any) =>
    matchesRosterText(student) &&
    (!showNeedsReportOnly || !student.has_published_report) &&
    (Boolean(rosterQ) || rosterFilter !== 'current_session' || student.session_status !== 'carryover_unconfirmed') &&
    (Boolean(rosterQ) || rosterFilter !== 'prior_session' || student.session_status === 'carryover_unconfirmed') &&
    (rosterFilter !== 'off_band' || (student.session_status !== 'carryover_unconfirmed' && isOffBand(student))) &&
    (rosterFilter !== 'needs_report' || !student.has_published_report);
  // Sort active roster by teacher's chosen sort order (default: needs-report attention first, then A-Z).
  const sortRosterStudents = (a: any, b: any) => {
    if (rosterSort === 'name_asc') return String(a.full_name || '').localeCompare(String(b.full_name || ''));
    if (rosterSort === 'name_desc') return String(b.full_name || '').localeCompare(String(a.full_name || ''));
    if (rosterSort === 'grade') {
      const gCmp = String(a.grade || a.section_class || 'zzz').localeCompare(String(b.grade || b.section_class || 'zzz'));
      if (gCmp !== 0) return gCmp;
      return String(a.full_name || '').localeCompare(String(b.full_name || ''));
    }
    const repCmp = a.has_published_report === b.has_published_report ? 0 : a.has_published_report ? 1 : -1;
    return repCmp !== 0 ? repCmp : String(a.full_name || '').localeCompare(String(b.full_name || ''));
  };
  const visibleCurrent = rosterFilter === 'withdrawn'
    ? []
    : currentTermStudents.filter(matchesRoster).slice().sort(sortRosterStudents);
  const visibleInactive = (rosterFilter === 'off_band' || rosterFilter === 'needs_report')
    ? []
    : inactiveTermStudents.filter(matchesRosterText);
  // The view chosen may be hiding someone who is in the class.
  const nameIsHere = [...currentTermStudents, ...inactiveTermStudents].some(matchesRosterText);
  const rosterShowSearch = currentTermStudents.length + inactiveTermStudents.length > 0;
  // Ordered by real daily teacher priority: Students first, then Exams & Reports, Teaching, and Attendance.
  // `attention` is work waiting on a person — it is the only thing that gets a red badge.
  const operationCards = [
    {
      id: 'roster' as const,
      title: 'Students',
      desc: 'Roster, enrollment, login cards & transfers',
      icon: UserGroupIcon,
      stat: (() => {
        if (!studentRecordsLoaded) {
          if (typeof cls?.confirmed_students === 'number') {
            const unconf = typeof cls?.unconfirmed_students === 'number' ? cls.unconfirmed_students : 0;
            return unconf > 0
              ? `${unconf} to confirm`
              : `${cls.confirmed_students} in class`;
          }
          return 'See the class list';
        }
        const unconfirmedCnt = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length;
        const confirmedCnt = Math.max(0, currentTermStudents.length - unconfirmedCnt);
        const asked = transferRequests.filter((request: any) => request.status === 'pending').length;
        return asked > 0 ? `${asked} asking to move class` : unconfirmedCnt > 0 ? `${unconfirmedCnt} to confirm` : offBandCount > 0 ? `${offBandCount} in a different grade` : `${confirmedCnt} in class`;
      })(),
      progress: null as number | null,
      attention:
        transferRequests.filter((request: any) => request.status === 'pending').length
        + (studentRecordsLoaded ? currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length : (cls?.unconfirmed_students ?? 0))
        + offBandCount,
      attentionLabel: 'Learners waiting for your answer',
      tone: 'text-primary',
    },
    {
      id: 'assessment' as const,
      title: assessmentPolicy?.usesHostEvaluation ? 'Exams and results' : 'Exams and reports',
      desc: assessmentCopy?.resultLabel ?? 'Tests, grading & report cards',
      icon: ChartBarIcon,
      stat: assessmentRecordsLoaded
        ? assessmentSummary.awaiting_review > 0 ? `${assessmentSummary.awaiting_review} to mark` : `${assessmentSummary.marked} marked`
        : 'Tests, exams, results',
      progress: null as number | null,
      attention: assessmentSummary.awaiting_review,
      attentionLabel: 'Submissions still to mark',
      tone: 'text-amber-600 dark:text-amber-400',
    },
    {
      id: 'teaching' as const,
      title: 'Teaching',
      desc: 'Course plan, lessons & materials',
      icon: BookOpenIcon,
      stat: teachingAttention.readyToShare > 0
        ? `${teachingAttention.readyToShare} ready to review`
        : teachingAttention.missingContent > 0
          ? `${teachingAttention.missingContent} lesson${teachingAttention.missingContent === 1 ? '' : 's'} to prepare`
        : coverage && coverage.planned > 0
          ? `${coverage.delivered} of ${coverage.planned} taught`
          : 'What to teach',
      progress: coverage && coverage.planned > 0
        ? Math.round((coverage.delivered / coverage.planned) * 100)
        : null,
      attention: teachingAttention.missingContent,
      attentionLabel: 'Teaching sessions still missing learning items',
      tone: 'text-cyan-600 dark:text-cyan-400',
    },
    {
      id: 'communication' as const,
      title: 'Register',
      desc: 'Roll call, sessions & parent updates',
      icon: ClipboardDocumentCheckIcon,
      stat: 'Lessons and messages',
      progress: null as number | null,
      attention: 0,
      attentionLabel: '',
      tone: 'text-emerald-700 dark:text-emerald-400',
    },
  ];
  const toConfirm = studentRecordsLoaded
    ? currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length
    : (typeof cls?.unconfirmed_students === 'number' ? cls.unconfirmed_students : 0);
  const headCount = studentRecordsLoaded
    ? Math.max(0, currentTermStudents.length - toConfirm)
    : (typeof cls?.confirmed_students === 'number' ? cls.confirmed_students : 0);
  const waiting: string[] = studentRecordsLoaded
    ? currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').map((s: any) => s.full_name || 'Learner')
    : [];
  // The one thing this class needs next. It is left out where the open tab already asks for it.
  const nextJob: { say: string; press: string; go?: () => void; href?: string } | null =
    toConfirm > 0 && activeOperation !== 'roster'
      ? {
        say: waiting.length > 0
          ? `${askIfStillHere(waiting, liveSessionBoundary.previousPeriodLabel, currentSessionLabel).known} ${askIfStillHere(waiting, null, currentSessionLabel).ask}`
          : `${toConfirm} learner${toConfirm === 1 ? '' : 's'} from last session${liveSessionBoundary.previousPeriodLabel ? ` (${liveSessionBoundary.previousPeriodLabel})` : ''} still to confirm for ${currentSessionLabel}.`,
        press: 'Answer for each one',
        go: () => { selectOperation('roster'); window.setTimeout(() => document.getElementById('returning-learners')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); },
      }
      : studentRecordsLoaded && headCount === 0 && toConfirm === 0 && activeOperation !== 'roster'
        ? { say: 'Nobody is in this class yet.', press: 'Add learners', go: () => { selectOperation('roster'); openAdd(); } }
        : assessmentSummary.awaiting_review > 0 && activeOperation !== 'assessment'
          ? { say: `${assessmentSummary.awaiting_review} piece${assessmentSummary.awaiting_review === 1 ? '' : 's'} of work to mark.`, press: 'Mark work', href: `/dashboard/grades?class_id=${id}` }
          : null;
  const selectedOperation = operationCards.find(card => card.id === activeOperation) ?? operationCards[0];

  const canMark = profile?.role === 'admin' || profile?.role === 'teacher';
  const enterMarks = (workId = '') => {
    setMarksFor(workId);
    setManualEntry(true);
    setActiveTab('gradebook');
    window.setTimeout(() => document.getElementById('class-marks')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  // Records follow the work mode instead of forming a second, competing navigation.
  // "Class record" (details + session history) is reachable from every mode; the rest
  // only appear where they are the work in hand.
  const recordTabs = [
    { id: 'assignments', label: assessmentCopy?.workLabel ?? 'Assessment work', icon: ClipboardDocumentListIcon, count: items.assignments.length + items.cbt.length, modes: ['assessment'] },
    { id: 'gradebook', label: 'Marks', icon: ChartBarIcon, count: undefined, modes: ['assessment'], staffOnly: true },
    { id: 'sessions', label: 'Sessions', icon: CalendarIcon, count: sessions.length, modes: ['communication'] },
    { id: 'overview', label: 'Class details', icon: UserGroupIcon, count: undefined, modes: ['roster'] },
  ].filter(tab => (!tab.staffOnly || isStaff) && tab.modes.includes(activeOperation));
  const pendingIncomingTransfers = transferRequests.filter((request: any) => request.status === 'pending' && (profile?.role === 'admin' || request.from_teacher_id === profile?.id));
  const pendingOutgoingTransfers = profile?.role === 'admin' ? [] : transferRequests.filter((request: any) => request.status === 'pending' && request.requested_by === profile?.id);
  return (
    <div className="min-w-0 w-full max-w-full overflow-x-clip text-foreground">
      <div className={`space-y-4 sm:space-y-6 ${MOBILE_PAGE_BOTTOM}`}>

        {/* The class, how many are in it, the daily jobs, and the one thing it needs next. */}
        <div className="rounded-3xl border border-border bg-card p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href="/dashboard/classes" className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 font-semibold text-muted-foreground hover:text-foreground">
              <ArrowLeftIcon className="h-4 w-4" />
              Classes
            </Link>
            <span className="rounded-full bg-brand-red-accent px-3 py-1 text-xs font-bold text-white">{pathwayLabel}</span>
            {cls.status !== 'active' && (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-bold capitalize text-amber-800 dark:text-amber-300">{cls.status}</span>
            )}
          </div>

          <div className="mt-1 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="break-words text-xl font-bold leading-snug tracking-tight text-foreground sm:text-3xl">{cls.name}</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {[termLabel, cls.portal_users?.full_name || 'No teacher yet', cls.schedule].filter(Boolean).join(', ')}
              </p>
            </div>
            {canView && !isClosedClass(cls) && (
              <p className="shrink-0 text-right text-sm text-muted-foreground">
                <span className="block text-4xl font-bold leading-none tabular-nums text-foreground sm:text-5xl">{headCount}</span>
                {headCount === 1 ? 'learner' : 'learners'}
              </p>
            )}
          </div>

          {isStaff && !isClosedClass(cls) && (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Link href={`/dashboard/attendance?class_id=${id}`} className={MAIN_JOB}>
                <ClipboardDocumentCheckIcon className="h-4 w-4 shrink-0" />
                Take register
              </Link>
              <Link href={learnerReportHref('write', {
                        classId: id,
                        schoolId: cls?.school_id ?? undefined,
                        courseId: cls?.current_course_id ?? undefined,
                        term: cls?.academic_terms?.term_label ?? liveSessionBoundary.termLabel,
                        period: cls?.academic_terms?.academic_year ?? liveSessionBoundary.periodLabel,
                        from: 'class',
                      })} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-90">
                <PencilSquareIconOutline className="h-4 w-4 shrink-0" />
                Write reports
              </Link>
            </div>
          )}

          {isClosedClass(cls) && (
            <p className="mt-4 rounded-xl border border-border bg-muted px-3 py-2 text-sm">
              This class is closed. Its past lists are kept: open Students and choose the term.
            </p>
          )}

          {isStaff && !isClosedClass(cls) && nextJob && (
            <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <p className="text-sm font-semibold text-foreground">{nextJob.say}</p>
              {nextJob.href
                ? <Link href={nextJob.href} className={`${JOB} shrink-0 justify-center`}>{nextJob.press}</Link>
                : <button type="button" onClick={nextJob.go} className={`${JOB} shrink-0 justify-center`}>{nextJob.press}</button>}
            </div>
          )}
        </div>

        {cls?.max_students > 0 && currentTermStudents.filter((s: any) => s.session_status !== 'carryover_unconfirmed').length >= cls?.max_students && (
          <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-semibold leading-snug text-rose-600 dark:text-rose-400">
            This class is full. Move some learners to another class, or raise the number it can take in Class setup.
          </div>
        )}

        {/* ── Single Unified Class Workspace (1 clean 4-tab bar on mobile & desktop, full-width content) ── */}
        <div className="rounded-3xl border border-border bg-card shadow-sm overflow-hidden">

          {/* All four parts of the class, always in sight. */}
          <div className="grid grid-cols-2 gap-2 border-b border-border bg-muted/20 p-2.5 sm:p-3 lg:grid-cols-4" role="tablist" aria-label="Parts of this class">
            {operationCards.map((card) => {
              const active = activeOperation === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectOperation(card.id)}
                  className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors touch-manipulation ${active
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                    : 'border-border bg-card hover:border-primary/40'
                    }`}
                >
                  <card.icon className={`hidden h-6 w-6 shrink-0 min-[400px]:block ${card.tone}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold leading-tight text-foreground sm:text-base">{card.title}</span>
                    <span title={card.attention > 0 ? card.attentionLabel : undefined} className={`mt-0.5 block text-xs sm:text-sm ${card.attention > 0 ? 'font-semibold text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>{card.stat}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="min-w-0">

            <div
              id={`class-operation-${activeOperation}`}
              className="min-h-0 min-w-0 scroll-mt-20 p-3 sm:p-5"
            >
              {activeOperation !== 'teaching' && operationLoadState === 'loading' && (
                <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs font-semibold text-muted-foreground">
                  <ArrowPathIcon className="h-4 w-4 animate-spin text-primary" />
                  Loading {selectedOperation.title.toLowerCase()} records…
                </div>
              )}
              {activeOperation !== 'teaching' && operationLoadError && operationLoadState !== 'loading' && (
                <div className={`mb-4 flex flex-col gap-3 rounded-xl border p-3 text-xs sm:flex-row sm:items-center sm:justify-between ${operationLoadState === 'error'
                  ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  }`}>
                  <span className="font-semibold">{operationLoadError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchData()}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-current/30 bg-background px-3 py-1.5 text-xs font-bold"
                  >
                    <ArrowPathIcon className="h-3.5 w-3.5" /> Retry
                  </button>
                </div>
              )}

              {activeOperation === 'roster' && (
                <div className="min-w-0 space-y-3 sm:space-y-4">
                  {(pendingIncomingTransfers.length > 0 || pendingOutgoingTransfers.length > 0) && (
                    <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-3 sm:p-4">
                      <div>
                        <h3 className="text-sm font-bold text-foreground">Student transfer requests</h3>
                      </div>
                      {pendingIncomingTransfers.map((request: any) => (
                        <div key={request.id} className="rounded-xl border border-amber-500/20 bg-background p-3">
                          <p className="break-words text-sm font-bold text-foreground">{request.student?.full_name}</p>
                          <p className="mt-1 break-words text-xs text-muted-foreground">{request.requester?.full_name} requests transfer from <strong>{request.from_class?.name}</strong> to <strong>{request.to_class?.name}</strong>.</p>
                          <p className="mt-2 break-words rounded-lg bg-muted px-2 py-1.5 text-xs text-foreground">“{request.reason}”</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" disabled={transferBusy === request.id} onClick={() => decideTransfer(request.id, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Approve & Move</button>
                            <button type="button" disabled={transferBusy === request.id} onClick={() => { setDeclineCandidate(request); setDeclineNote(''); }} className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 disabled:opacity-50">Decline</button>
                          </div>
                        </div>
                      ))}
                      {pendingOutgoingTransfers.map((request: any) => (
                        <div key={request.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-bold text-foreground">{request.student?.full_name}</p>
                            <p className="break-words text-xs text-muted-foreground">Awaiting {request.from_teacher?.full_name} · {request.from_class?.name} → {request.to_class?.name}</p>
                          </div>
                          <span className="w-fit flex-shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">Pending</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex flex-col gap-3">
                      {isStaff && (() => {
                        const pastTerms = termHistoryList.filter((t) => !t.is_current);
                        const viewingLockedTerm = Boolean(selectedHistoryTermId);
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            {pastTerms.length > 0 && (
                              <select
                                aria-label="View class roster by term"
                                value={selectedHistoryTermId}
                                onChange={(e) => void handleSelectHistoryTerm(e.target.value)}
                                className="min-h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none sm:w-auto"
                              >
                                <option value="">This term</option>
                                {pastTerms.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.term_label} {t.academic_year} ({t.student_count || (t.elsewhere_count ? `${t.elsewhere_count} in other classes` : 0)})
                                  </option>
                                ))}
                              </select>
                            )}
                            {!viewingLockedTerm && (
                              <button
                                type="button"
                                onClick={() => openAdd()}
                                className={MAIN_JOB}
                              >
                                <UserPlusIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>Add learners</span>
                              </button>
                            )}
                            {isStaff && (
                              <button
                                type="button"
                                onClick={() => setListMakerOpen(true)}
                                className={JOB}
                              >
                                <PrinterIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                                <span>Print a list</span>
                              </button>
                            )}
                            <button type="button" onClick={() => { if (showCredSheet) setShowCredSheet(false); else openCredSheet(); }} className={JOB}>
                              <ClipboardDocumentListIcon className="h-4 w-4 shrink-0 text-primary" />
                              {showCredSheet ? 'Hide logins' : 'See logins'}
                            </button>
                            <Link href={`/dashboard/card-studio?type=student&class_id=${id}`} className={JOB}>
                              <PrinterIcon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                              ID and login cards
                            </Link>
                            <button type="button" onClick={() => document.getElementById('class-jobs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary">
                              All other jobs
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                    {addOpen && (
                      <AddLearnersWindow classId={String(id)} className={cls?.name || 'This class'} carry={addCarry.current} onClose={closeAdd} />
                    )}
                    {listMakerOpen && cls && (
                      <ClassListMaker
                        terms={termHistoryList.filter((t) => !t.is_current && (t.student_count > 0 || (t.elsewhere_count ?? 0) > 0)).map((t) => ({ id: t.id, label: `${t.term_label} ${t.academic_year}` }))}
                        initialTerm={selectedHistoryTermId}
                        classes={[{ id: String(id), name: cls.name, schoolName: cls.schools?.name || cls.school_name || '' }]}
                        initialIds={[String(id)]}
                        session={currentSessionLabel}
                        onClose={() => setListMakerOpen(false)}
                      />
                    )}
                    {passAroundOpen && cls && (
                      <ClassIntakeAndSessionPanel
                        classId={String(id)}
                        className={cls.name}
                        schoolName={cls.schools?.name || cls.school_name || ''}
                        classGradeKey={cls.qa_grade_key}
                        classGradeBand={cls.qa_grade_band}
                        currentSession={currentSessionLabel}
                        students={currentTermStudents}
                        formerStudents={inactiveTermStudents}
                        destinationClasses={destinationClasses}
                        onClose={() => setPassAroundOpen(false)}
                        onRefresh={() => fetchData({ silent: true })}
                      />
                    )}

                    {rosterOpen && showCredSheet && isStaff && (
                      <ClassCredentialsSheetCard
                        rows={credSheetRows}
                        loading={credSheetLoading}
                        busy={credSheetBusy}
                        notice={credSheetNotice}
                        includeRc={credIncludeRc}
                        onToggleIncludeRc={setCredIncludeRc}
                        getRcCode={(sid) => formatAccessCardCodeDisplay(accessCardCodeForStudent(sid))}
                        onDownloadPdf={() => void downloadClassCredPdf()}
                        onPrint={printClassCredSheet}
                        onCopy={() => void copyClassCredSheet()}
                        onSyncAllLogins={() => void syncAllClassLogins()}
                        onFixLegacyEmails={() => void fixOrGenerateClassCreds(false)}
                        onGenerateMissingPasswords={() => void fixOrGenerateClassCreds(true)}
                        onClose={() => setShowCredSheet(false)}
                      />
                    )}

                    {rosterOpen && showSessionConfirm && isStaff && (
                      <div id="class-check" className="scroll-mt-20 space-y-3.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5 sm:p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-foreground">
                              Who is in this class this term?
                            </h3>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Untick anyone who has left. Correct a grade if it is wrong. Then save.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {currentTermStudents.length > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={promoteAllConfirmGrades}
                                  title="Step each checked student up by +1 from their own grade (e.g. JSS 1 → JSS 2, SS 1 → SS 2)"
                                  className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 transition-colors"
                                >
                                  ⬆ Promote All (+1)
                                </button>
                                <button
                                  type="button"
                                  onClick={demoteAllConfirmGrades}
                                  title="Step each checked student down by -1 grade (e.g. JSS 2 → JSS 1)"
                                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                                >
                                  ⬇ Demote (-1)
                                </button>
                                <button
                                  type="button"
                                  onClick={revertConfirmGrades}
                                  title="Revert all unsaved grade & checkbox changes back to current saved values"
                                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-500/20 transition-colors"
                                >
                                  ↺ Revert
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowSessionConfirm(false)}
                              className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
                            >
                              Close
                            </button>
                          </div>
                        </div>

                        {/* Existing roster confirmation rows */}
                        {currentTermStudents.length > 0 && (
                          <div className="max-h-72 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
                            <div className="flex items-center justify-between gap-2 bg-muted/40 px-3 py-2 text-xs font-bold text-muted-foreground">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-emerald-700"
                                  checked={currentTermStudents.length > 0 && currentTermStudents.every((s: any) => confirmKeepIds.has(s.id))}
                                  onChange={(e) =>
                                    setConfirmKeepIds(
                                      e.target.checked ? new Set(currentTermStudents.map((s: any) => s.id)) : new Set(),
                                    )
                                  }
                                />
                                Returning ({confirmKeepIds.size}/{currentTermStudents.length})
                              </label>
                              <span>New Session Grade</span>
                            </div>
                            {currentTermStudents.map((s: any) => {
                              const kept = confirmKeepIds.has(s.id);
                              const chosenGrade = confirmGrades[s.id] ?? s.grade ?? '';
                              const changed = kept && chosenGrade && s.grade && chosenGrade !== s.grade;
                              return (
                                <div
                                  key={`confirm-${s.id}`}
                                  className={`flex flex-wrap items-center gap-2.5 px-3 py-2 text-xs transition-colors ${kept ? 'bg-card' : 'bg-rose-500/5 opacity-75'
                                    }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={kept}
                                    onChange={(e) =>
                                      setConfirmKeepIds((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(s.id);
                                        else next.delete(s.id);
                                        return next;
                                      })
                                    }
                                    aria-label={`Keep ${s.full_name} in class`}
                                    className="h-4 w-4 shrink-0 accent-emerald-700"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="font-bold text-foreground truncate">{s.full_name}</p>
                                    <p className="text-xs text-muted-foreground">
                                      Was: {s.grade || 'No grade'}
                                      {changed ? (
                                        <span className="ml-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                                          → {chosenGrade}
                                        </span>
                                      ) : null}
                                      {!kept && (
                                        <span className="ml-1.5 font-bold text-rose-600 dark:text-rose-400">
                                          · Will withdraw (history kept)
                                        </span>
                                      )}
                                    </p>
                                  </div>
                                  {kept ? (
                                    <select
                                      aria-label={`Grade for ${s.full_name}`}
                                      value={chosenGrade}
                                      onChange={(e) =>
                                        setConfirmGrades((prev) => ({ ...prev, [s.id]: e.target.value }))
                                      }
                                      className="min-h-11 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground"
                                    >
                                      <option value="">Select grade</option>
                                      <optgroup label="Nursery">
                                        {SINGLE_GRADES.filter((g) => g.startsWith('Nursery')).map((g) => <option key={g} value={g}>{g}</option>)}
                                      </optgroup>
                                      <optgroup label="Basic (Primary)">
                                        {SINGLE_GRADES.filter((g) => g.startsWith('Basic')).map((g) => <option key={g} value={g}>{g}</option>)}
                                      </optgroup>
                                      <optgroup label="Junior Secondary (JSS)">
                                        {SINGLE_GRADES.filter((g) => g.startsWith('JSS')).map((g) => <option key={g} value={g}>{g}</option>)}
                                      </optgroup>
                                      <optgroup label="Senior Secondary (SS)">
                                        {SINGLE_GRADES.filter((g) => g.startsWith('SS')).map((g) => <option key={g} value={g}>{g}</option>)}
                                      </optgroup>
                                    </select>
                                  ) : (
                                    <span className="rounded-md bg-rose-500/15 px-2 py-1 text-xs font-bold text-rose-700 dark:text-rose-300">
                                      Withdraw
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {sessionConfirmNotice && (
                          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-bold text-emerald-800 dark:text-emerald-200">{sessionConfirmNotice.summary}</p>
                              {lastSavedGradeSnapshot && lastSavedGradeSnapshot.length > 0 && (
                                <button
                                  type="button"
                                  disabled={savingSessionConfirm}
                                  onClick={() => void undoLastSessionConfirmSave()}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-background px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
                                >
                                  ↺ Undo Last Save ({lastSavedGradeSnapshot.length})
                                </button>
                              )}
                            </div>
                            {sessionConfirmNotice.errors.length > 0 && (
                              <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
                                {sessionConfirmNotice.errors.map((e) => `${e.input}: ${e.error}`).join(' · ')}
                              </p>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={savingSessionConfirm}
                            onClick={() => void submitSessionConfirm()}
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {savingSessionConfirm ? (
                              <><ArrowPathIcon className="h-4 w-4 animate-spin" /> Saving &amp; Syncing…</>
                            ) : (
                              <>
                                <CheckCircleIcon className="h-4 w-4" />
                                Save &amp; Confirm Roster
                                {currentTermStudents.length - confirmKeepIds.size > 0
                                  ? ` (${confirmKeepIds.size} keep · ${currentTermStudents.length - confirmKeepIds.size} withdraw)`
                                  : ''}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {rosterOpen && isStaff && !selectedHistoryTermId && cls && (
                      <ClassParents
                        classId={String(id)}
                        className={cls.name}
                        students={currentTermStudents as any[]}
                        canChange={isStaff}
                        startOpen={parentsOpen}
                        onRefresh={() => fetchData({ silent: true })}
                      />
                    )}
                    {rosterOpen && isStaff && !selectedHistoryTermId && cls && <ClassMissingDetails students={currentTermStudents as any[]} />}

                    {rosterOpen && isStaff && (
                      <IssuedCredentialsCard
                        credentials={issuedCredentials}
                        onPrint={printIssuedCredentials}
                        onDismiss={() => setIssuedCredentials([])}
                      />
                    )}

                    {rosterOpen && selectedHistoryTermId && (
                      <div className="rounded-2xl border border-primary/30 bg-card p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/10 border border-primary/25 text-xs font-bold text-primary">
                                Finished term
                              </span>
                              <span className="text-sm font-bold text-foreground">
                                {termSnapshot?.term.term_label || 'Past Term'} {termSnapshot?.term.academic_year || ''}
                              </span>
                            </div>
                          </div>
                          {isStaff && termSnapshot && (
                            <button
                              type="button"
                              aria-expanded={correctingPast}
                              onClick={() => { setPastListNote(''); setCorrectingPast((v) => !v); }}
                              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-3.5 text-sm font-bold text-foreground hover:border-primary/50"
                            >
                              {correctingPast ? 'Finish correcting' : "Correct this term's list"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => { setCorrectingPast(false); setPastListNote(''); void handleSelectHistoryTerm(''); }}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity"
                          >
                            ← Back to Current Term (Live)
                          </button>
                        </div>

                        {pastListNote && <p role="status" className="text-sm text-foreground">{pastListNote}</p>}
                        {correctingPast && termSnapshot && (
                          <PastListCorrection
                            key={termSnapshot.term.id}
                            classId={id}
                            termId={termSnapshot.term.id}
                            termName={`${termSnapshot.term.term_label} ${termSnapshot.term.academic_year}`}
                            onList={new Set(termSnapshot.elsewhere ? [] : termSnapshot.students.map((s) => s.id))}
                            onChanged={() => void handleSelectHistoryTerm(termSnapshot.term.id)}
                          />
                        )}

                        {loadingTermSnapshot ? (
                          <div className="flex items-center justify-center py-10 gap-2 text-xs font-bold text-muted-foreground">
                            <ArrowPathIcon className="h-4 w-4 animate-spin text-primary" />
                            Loading that term's list…
                          </div>
                        ) : !termSnapshot || termSnapshot.students.length === 0 ? (
                          <p className="text-xs text-muted-foreground py-6 text-center">
                            No students are on this class's list for that term.
                          </p>
                        ) : (
                          <>
                            {termSnapshot.elsewhere && (
                              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-sm text-foreground">
                                <p>This class has no list of its own for {termSnapshot.term.term_label}. Its learners were in these classes then:</p>
                                <div className="flex flex-wrap gap-2">
                                  {[...new Map(termSnapshot.students.map((s) => [s.class_then_id ?? s.class_then, s])).values()].map((first) => {
                                    const n = termSnapshot.students.filter((s) => s.class_then_id === first.class_then_id && s.class_then === first.class_then).length;
                                    return first.class_then_id ? (
                                      <Link key={first.class_then_id} href={`/dashboard/classes/${first.class_then_id}?operation=roster&term=${termSnapshot.term.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-3 font-bold text-primary hover:border-primary/50">{first.class_then} ({n})</Link>
                                    ) : <span key={first.class_then ?? 'other'} className="inline-flex min-h-11 items-center px-3 font-bold">{first.class_then} ({n})</span>;
                                  })}
                                </div>
                              </div>
                            )}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div className="rounded-xl border border-border bg-muted/30 px-3 py-2">
                                <p className="text-xs font-bold text-muted-foreground">Total in Term</p>
                                <p className="text-base font-bold text-foreground tabular-nums">{termSnapshot.counts.total}</p>
                              </div>
                              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
                                <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">Active / Completed</p>
                                <p className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{termSnapshot.counts.active}</p>
                              </div>
                              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2">
                                <p className="text-xs font-bold text-amber-800 dark:text-amber-300">Left / Withdrawn</p>
                                <p className="text-base font-bold text-amber-800 dark:text-amber-200 tabular-nums">{termSnapshot.counts.withdrawn}</p>
                              </div>
                              <div className="rounded-xl border border-primary/25 bg-primary/10 px-3 py-2">
                                <p className="text-xs font-bold text-primary">Reports Recorded</p>
                                <p className="text-base font-bold text-primary tabular-nums">{termSnapshot.counts.withReports}</p>
                              </div>
                            </div>
                            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                              {termSnapshot.students.map((s, idx) => (
                                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-background/60 text-xs">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="text-xs font-mono font-bold text-muted-foreground w-5">{idx + 1}.</span>
                                    <div className="min-w-0">
                                      <p className="font-bold text-foreground truncate">{s.full_name}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {s.class_then || s.grade || cls?.name || 'Learner'}
                                        {s.overall_score != null ? ` · Score: ${s.overall_score}%${s.overall_grade ? ` (${s.overall_grade})` : ''}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className={`px-2 py-0.5 rounded-md text-xs font-bold border ${
                                      s.status === 'withdrawn'
                                        ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
                                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    }`}>
                                      {s.status === 'withdrawn' ? 'Left during term' : 'In class'}
                                    </span>
                                    {correctingPast && !termSnapshot.elsewhere && (
                                      <button type="button" onClick={() => void takeOffPastList(s)}
                                        className="min-h-11 rounded-lg border border-border bg-card px-3 text-xs font-bold text-foreground hover:border-rose-500/50">
                                        Take off
                                      </button>
                                    )}
                                    {(s.has_report || isStaff) && (
                                      <Link
                                        href={learnerReportHref(s.report_published ? 'publish' : 'write', {
                                          studentId: s.id,
                                          classId: id,
                                          reportId: s.report_id ?? undefined,
                                          term: termSnapshot.term.term_label,
                                          period: termSnapshot.term.academic_year,
                                        })}
                                        className="px-2 py-0.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20"
                                      >
                                        {s.report_published ? 'View report' : s.has_report ? 'Open draft' : 'Write report'}
                                      </Link>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {rosterOpen && !selectedHistoryTermId && (isStaff || rosterShowSearch || currentTermStudents.length + inactiveTermStudents.length > 0) && (() => {
                      const unconfirmedReturning = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed');
                      const confirmedCount = currentTermStudents.length - unconfirmedReturning.length;
                      return (
                        <div className="space-y-2.5">
                          {/* What the class needs next: returning learners, a fresh start, or who can come up */}
                          {isStaff && (
                            <ReturningLearners
                              learners={unconfirmedReturning}
                              grades={classGrades}
                              lastSession={liveSessionBoundary.previousPeriodLabel}
                              busy={savingSessionConfirm}
                              savingGradeId={savingGradeId}
                              onGrade={(learner, grade) => void changeGrade(learner, grade)}
                              onSave={(hereIds, leftIds) => void saveReturning(hereIds, leftIds)}
                            />
                          )}
                          {isStaff && (lastClearedReturningIds.length > 0 || Boolean(sessionConfirmNotice && !showSessionConfirm) || (confirmedCount === 0 && comingUp > 0)) && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-600/40 bg-emerald-500/10 px-4 py-2">
                              <div className="min-w-0 flex-1">
                                {sessionConfirmNotice && !showSessionConfirm ? (
                                  <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 leading-snug">
                                    {sessionConfirmNotice.summary}
                                  </p>
                                ) : lastClearedReturningIds.length > 0 ? (
                                  <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 leading-snug">
                                    The class is ready for {currentSessionLabel}. Press Add learners to fill it.
                                  </p>
                                ) : (
                                  <p className="text-sm font-semibold text-foreground leading-snug">
                                    {comingUp} learner{comingUp === 1 ? '' : 's'} can come up into {cls?.name || 'this class'}.
                                  </p>
                                )}
                              </div>
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                {unconfirmedReturning.length === 0 && confirmedCount === 0 && comingUp > 0 && !sessionConfirmNotice && (
                                  <button type="button" onClick={() => openAdd()} className="inline-flex min-h-11 items-center text-sm font-bold text-primary">
                                    See who
                                  </button>
                                )}
                                {sessionConfirmNotice && !showSessionConfirm && (
                                  <button type="button" onClick={() => openAdd()} className="inline-flex min-h-11 items-center rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800">
                                    Add who came
                                  </button>
                                )}
                                {lastClearedReturningIds.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={savingSessionConfirm}
                                    onClick={() => void undoLastClearReturning()}
                                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50 touch-manipulation"
                                  >
                                    Undo, bring {lastClearedReturningIds.length === 1 ? 'the learner' : `all ${lastClearedReturningIds.length}`} back
                                  </button>
                                )}
                                {sessionConfirmNotice && !showSessionConfirm && (
                                  <button
                                    type="button"
                                    aria-label="Dismiss notice"
                                    onClick={() => setSessionConfirmNotice(null)}
                                    className="px-1.5 text-sm font-bold text-muted-foreground hover:text-foreground"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                            <div className="relative flex-1 min-w-0">
                              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                              <input
                                ref={rosterSearchInputRef}
                                aria-label="Find a learner in this class"
                                value={rosterSearch}
                                onChange={(e) => setRosterSearch(e.target.value)}
                                onKeyDown={(e) => {
                                  if (
                                    e.key === 'Enter' &&
                                    isStaff &&
                                    rosterSearch.trim().length >= 2 &&
                                    !nameIsHere
                                  ) {
                                    e.preventDefault();
                                    openAdd(rosterSearch.trim());
                                  }
                                }}
                                placeholder={
                                  isStaff
                                    ? 'Find a learner'
                                    : 'Search name, grade, email…'
                                }
                                className="min-h-11 w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-9 text-sm text-foreground outline-none focus:border-primary/50"
                              />
                              {rosterSearch && (
                                <button
                                  type="button"
                                  aria-label="Clear search"
                                  onClick={() => setRosterSearch('')}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                            <select
                              aria-label="Sort class roster"
                              value={rosterSort}
                              onChange={(e) => setRosterSort(e.target.value as any)}
                              className="min-h-11 shrink-0 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground outline-none focus:border-primary/50"
                            >
                              <option value="attention">No report first</option>
                              <option value="name_asc">Name A to Z</option>
                              <option value="name_desc">Name Z to A</option>
                              <option value="grade">By grade</option>
                            </select>
                          </div>
                          {(() => {
                            const unconfirmedCnt = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length;
                            const basicChips: Array<{ id: typeof rosterFilter; label: string }> = [
                              {
                                id: 'current_session',
                                label: `In class (${currentTermStudents.length - unconfirmedCnt})`,
                              },
                              ...(unconfirmedCnt > 0
                                ? [
                                  {
                                    id: 'prior_session' as typeof rosterFilter,
                                    label: `To confirm (${unconfirmedCnt})`,
                                  },
                                ]
                                : []),
                              ...(offBandCount > 0 ? [{ id: 'off_band' as typeof rosterFilter, label: `Different grade (${offBandCount})` }] : []),
                              { id: 'active', label: `Everyone (${currentTermStudents.length})` },
                              ...(reportIndicatorEnabled && needsReportCount > 0
                                ? [{ id: 'needs_report' as typeof rosterFilter, label: `No report yet (${needsReportCount})` }]
                                : []),
                              ...(inactiveTermStudents.length > 0 ? [{ id: 'withdrawn' as typeof rosterFilter, label: `Left (${inactiveTermStudents.length})` }] : []),
                            ];
                            return (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {basicChips.map((chip) => (
                                  <button
                                    key={chip.id}
                                    type="button"
                                    onClick={() => {
                                      setRosterFilter(chip.id);
                                      if (chip.id === 'withdrawn' || chip.id === 'all') setShowWithdrawnList(true);
                                    }}
                                    className={`shrink-0 min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${rosterFilter === chip.id
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                      }`}
                                  >
                                    {chip.label}
                                  </button>
                                ))}
                                {rosterFilter === 'off_band' && (
                                  <p className="w-full text-xs text-muted-foreground">
                                    This class takes {classBand?.label}. Correct a learner&apos;s grade if it is wrong, or move them to the class for their grade.
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })()}
                  </div>

                  {!rosterOpen ? null : (
                    <div className="space-y-3">
                      {visibleCurrent.length === 0 && visibleInactive.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border p-5 text-center space-y-3">
                          {!rosterSearch.trim() && rosterFilter === 'current_session' && unconfirmedCarryoverStudents.length > 0 ? (
                            <>
                              <div className="mx-auto max-w-lg space-y-1">
                                <p className="text-sm font-bold text-amber-800 dark:text-amber-200">
                                  Nobody is confirmed for {currentSessionLabel} yet
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {askIfStillHere(unconfirmedCarryoverStudents.map((s: any) => s.full_name || 'Learner'), liveSessionBoundary.previousPeriodLabel, currentSessionLabel).known} Tap who left in the list above, then save.
                                </p>
                              </div>
                              {isStaff && (
                                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setRosterFilter('prior_session')}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card hover:border-primary/40 px-3.5 py-2 text-xs font-bold text-foreground transition-colors"
                                  >
                                    See {unconfirmedCarryoverStudents.length === 1 ? 'this learner' : `all ${unconfirmedCarryoverStudents.length}`}
                                  </button>
                                </div>
                              )}
                            </>
                          ) : !rosterSearch.trim() && rosterFilter === 'current_session' && confirmedCurrentStudents.length === 0 && unconfirmedCarryoverStudents.length === 0 ? (
                            <div className="mx-auto max-w-md space-y-2.5 py-2">
                              <p className="text-sm font-bold text-foreground">
                                Ready for {currentSessionLabel}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Nobody is in this class yet.{isStaff ? ' Press Add learners to start.' : ''}
                              </p>
                            </div>
                          ) : (
                            <p className="text-sm font-semibold text-muted-foreground">
                              {!rosterSearch.trim() ? 'No students in this view yet.' : nameIsHere ? 'This learner is in the class, but not in this view. ' : `“${rosterSearch.trim()}” is not in this class. `}
                              {rosterSearch.trim() && nameIsHere && (
                                <button type="button" onClick={() => { setRosterFilter('all'); setShowWithdrawnList(true); }} className="inline-flex min-h-11 items-center font-bold text-primary">Show them</button>
                              )}
                              {isStaff && !nameIsHere && rosterSearch.trim().length >= 2 && (
                                <button type="button" onClick={() => openAdd(rosterSearch.trim())} className="inline-flex min-h-11 items-center font-bold text-primary">Add them</button>
                              )}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {visibleCurrent.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2">
                              {/* Selection is `canView`, not `isStaff` — partner schools could bulk-unenrol
                              from the old Active learners panel and keep that here. */}
                              {canView ? (
                                <label className="flex cursor-pointer select-none items-center gap-2 text-xs font-bold text-muted-foreground">
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4 accent-primary"
                                    checked={checkedEnrollIds.size > 0 && visibleCurrent.every((s: any) => checkedEnrollIds.has(s.id))}
                                    ref={el => { if (el) el.indeterminate = checkedEnrollIds.size > 0 && !visibleCurrent.every((s: any) => checkedEnrollIds.has(s.id)); }}
                                    onChange={e => setCheckedEnrollIds(e.target.checked ? new Set(visibleCurrent.map((s: any) => s.id)) : new Set())}
                                  />
                                  {checkedEnrollIds.size > 0 ? `${checkedEnrollIds.size} selected` : 'Select all'}
                                </label>
                              ) : <span />}
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setExpandedStudentIds(prev =>
                                    prev.size >= visibleCurrent.length ? new Set() : new Set(visibleCurrent.map((s: any) => s.id))
                                  )}
                                  className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
                                >
                                  {expandedStudentIds.size >= visibleCurrent.length ? 'Hide details' : 'Show all details'}
                                </button>
                                {isStaff && checkedEnrollIds.size > 0 && destinationClasses.length > 0 && (
                                  <select
                                    aria-label="Move selected students to another class"
                                    value=""
                                    disabled={movingStudent === 'bulk'}
                                    onChange={(e) => void bulkMoveSelectedToClass(e.target.value)}
                                    className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs font-bold text-primary outline-none transition-colors hover:border-primary disabled:opacity-50"
                                  >
                                    <option value="">{movingStudent === 'bulk' ? 'Moving…' : `Move ${checkedEnrollIds.size} to class…`}</option>
                                    {destinationClasses.map((destination: any) => (
                                      <option key={destination.id} value={destination.id}>
                                        {destination.qa_grade_key ? `${destination.qa_grade_key} · ` : ''}{destination.name}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                {isStaff && checkedEnrollIds.size > 0 && (
                                  <span className="hidden items-center gap-2 text-sm font-semibold text-foreground sm:inline-flex">
                                    Grade <GradeSelect name="everyone ticked" value={tickedGrade} first={classGrades} disabled={bulkSettingGrade} onChange={(g) => void bulkSetSelectedGrade(g)} />
                                  </span>
                                )}
                                {isStaff && checkedEnrollIds.size > 0 && (
                                  <button
                                    type="button"
                                    disabled={resettingPasswords !== null}
                                    onClick={() => void resetStudentPasswords([...checkedEnrollIds])}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-600 hover:text-white disabled:opacity-50 dark:text-indigo-300"
                                  >
                                    {resettingPasswords === 'bulk' ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : null}
                                    New passwords ({checkedEnrollIds.size})
                                  </button>
                                )}
                                {canView && checkedEnrollIds.size > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={bulkRemoving}
                                      onClick={bulkUnenrol}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-700/10 px-2.5 py-1.5 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-600 hover:text-white disabled:opacity-50 dark:text-rose-400"
                                    >
                                      {bulkRemoving ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <TrashIcon className="h-3.5 w-3.5" />}
                                      Take out {checkedEnrollIds.size}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCheckedEnrollIds(new Set())}
                                      className="rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
                                    >
                                      Clear
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                          {isStaff && checkedEnrollIds.size > 0 && (
                            // On a phone the ticked learners' grade stays in reach at the bottom, however far down the list is.
                            <div className="fixed inset-x-3 bottom-[calc(var(--app-bottom-nav-height,64px)+0.5rem)] z-[60] flex items-center gap-3 rounded-2xl border border-border bg-card p-2 pl-4 text-sm font-bold text-foreground shadow-xl sm:hidden">
                              <span className="min-w-0 flex-1">{checkedEnrollIds.size} ticked</span>
                              <GradeSelect name="everyone ticked" value={tickedGrade} first={classGrades} disabled={bulkSettingGrade} onChange={(g) => void bulkSetSelectedGrade(g)} />
                              <button type="button" onClick={() => setCheckedEnrollIds(new Set())} className="min-h-11 px-3 text-sm font-bold text-primary">Clear</button>
                            </div>
                          )}
                          <div className="grid gap-2">
                            {visibleCurrent.map((student: any) => {
                              const offBand = isOffBand(student);
                              if (editingStudentId === student.id) {
                                const gradeOpts = Array.from(new Set([
                                  ...(editGrade && !(SINGLE_GRADES as readonly string[]).includes(editGrade) ? [editGrade] : []),
                                  ...SINGLE_GRADES,
                                ]));
                                return (
                                  <div key={student.id} className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
                                    <div className="flex flex-col gap-2">
                                      <input
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        placeholder="Full name"
                                        className="min-w-0 w-full rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50"
                                      />
                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <select
                                          value={editGrade}
                                          onChange={(e) => setEditGrade(e.target.value)}
                                          title="Grade (separate from the class/section)"
                                          className="min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50"
                                        >
                                          <option value="">No grade</option>
                                          {gradeOpts.map((g) => <option key={g} value={g}>{g}</option>)}
                                        </select>
                                        <select value={editClassId} onChange={(e) => setEditClassId(e.target.value)} title="Registered section / class" className="min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/50">
                                          <option value={id || ''}>{cls.name} · current section</option>
                                          {destinationClasses.map((destination: any) => <option key={destination.id} value={destination.id}>{destination.name}{destination.academic_terms ? ` · ${destination.academic_terms.term_label} ${destination.academic_terms.academic_year}` : ''}</option>)}
                                        </select>
                                      </div>
                                    </div>
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                      <div className="space-y-1">
                                        <label className="inline-flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={editResetPassword}
                                            onChange={(e) => setEditResetPassword(e.target.checked)}
                                            className="h-4 w-4 accent-indigo-600"
                                          />
                                          Also generate new auto-password (Rillcod@…)
                                        </label>
                                      </div>
                                      <div className="grid grid-cols-2 gap-2 sm:flex">
                                        <button type="button" onClick={() => setEditingStudentId(null)} disabled={savingIdentity} className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-bold text-muted-foreground">Cancel</button>
                                        <button type="button" onClick={() => saveIdentity(student.id)} disabled={savingIdentity} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">{savingIdentity ? 'Saving…' : 'Save'}</button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }
                              const signal = learnerSignal.get(student.id);
                              const workDone = signal?.done ?? 0;
                              const workTotal = signal?.total ?? 0;
                              const workPct = workTotal > 0 ? Math.round((workDone / workTotal) * 100) : null;
                              const average = signal?.average ?? null;
                              const expanded = expandedStudentIds.has(student.id);
                              const checked = checkedEnrollIds.has(student.id);
                              return (
                                <div key={student.id} className={`min-w-0 rounded-xl border transition-all ${checked ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-card hover:border-primary/35'}`}>
                                  <div
                                    onClick={() => toggleStudentExpanded(student.id)}
                                    className="relative flex min-w-0 cursor-pointer items-start gap-3 p-3 sm:items-center"
                                  >
                                    {canView && (
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => { }}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setCheckedEnrollIds((prev) => {
                                            const next = new Set(prev);
                                            if (e.shiftKey && lastCheckedEnrollId) {
                                              const ids = visibleCurrent.map((r: any) => r.id);
                                              const a = ids.indexOf(lastCheckedEnrollId);
                                              const b = ids.indexOf(student.id);
                                              if (a >= 0 && b >= 0) {
                                                const [lo, hi] = a <= b ? [a, b] : [b, a];
                                                for (let i = lo; i <= hi; i++) next.add(ids[i]);
                                                return next;
                                              }
                                            }
                                            if (next.has(student.id)) next.delete(student.id);
                                            else next.add(student.id);
                                            return next;
                                          });
                                          setLastCheckedEnrollId(student.id);
                                        }}
                                        aria-label={`Select ${student.full_name}`}
                                        title="Tick student (Shift+Click for range) to move class, set grade, reset password, or withdraw"
                                        className="mt-3 h-5 w-5 flex-shrink-0 cursor-pointer accent-primary sm:mt-0"
                                      />
                                    )}
                                    <div className="hidden flex-shrink-0 sm:block">
                                      <div className="hidden h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-base font-bold text-primary sm:flex">
                                        {(student.full_name ?? '?')[0].toUpperCase()}
                                      </div>
                                    </div>
                                    <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                                      <div className="flex min-h-11 min-w-0 flex-col justify-center pr-20 sm:w-64 sm:shrink-0 sm:pr-0">
                                        <span className="break-words text-base font-bold leading-snug text-foreground">{student.full_name}</span>
                                        <span className="hidden truncate text-xs text-muted-foreground sm:block">{student.email}</span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        {isStaff ? (
                                          <GradeSelect name={student.full_name} value={student.grade || ''} first={classGrades} disabled={savingGradeId === student.id} onChange={(g) => void changeGrade(student, g)} />
                                        ) : student.grade ? (
                                          <span className="text-xs font-bold text-muted-foreground">{student.grade}</span>
                                        ) : null}
                                        {reportIndicatorEnabled && (() => {
                                          const label = student.has_published_report ? 'Report done' : student.has_draft_report ? 'Finish report' : 'Write report';
                                          const sessionLabel = [student.report_term, student.report_period].filter(Boolean).join(' · ') || 'this term';
                                          const title = student.has_published_report
                                            ? `Progress report published for ${sessionLabel}`
                                            : student.has_draft_report
                                              ? `Report drafted but NOT published for ${sessionLabel} — needs attention`
                                              : `No ${sessionLabel} progress report yet — needs attention`;
                                          const reportBadgeClass = `inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-bold ${student.has_published_report ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'}`;
                                          return isStaff ? (
                                            <Link href={learnerReportHref('write', {
                                              studentId: student.id,
                                              classId: id,
                                              term: student.report_term,
                                              period: student.report_period,
                                            })} title={title} className={`${reportBadgeClass} hover:brightness-95`} onClick={(e) => e.stopPropagation()}>
                                              {label}
                                            </Link>
                                          ) : (
                                            <span title={title} className={reportBadgeClass}>{label}</span>
                                          );
                                        })()}
                                        {offBand && (
                                          <span title={`Grade "${studentGrade(student)}" is outside this class band (${classBand?.label}). Move to the matching class.`} className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                                            Different grade
                                          </span>
                                        )}
                                      </div>
                                      {/* Work signal stays on the collapsed row — the whole point of the roster
                                    is seeing who is behind without opening anything. */}
                                      {workTotal > 0 ? (
                                        <div className="mt-2 flex items-center gap-2 sm:mt-0">
                                          <span
                                            className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted sm:w-24"
                                            role="progressbar"
                                            aria-valuenow={workPct ?? 0}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-label={`Work completed by ${student.full_name}`}
                                          >
                                            <span
                                              className={`block h-full rounded-full transition-all duration-500 ${(workPct ?? 0) >= 80 ? 'bg-emerald-500' : (workPct ?? 0) >= 40 ? 'bg-amber-500' : 'bg-rose-500'
                                                }`}
                                              style={{ width: `${workPct ?? 0}%` }}
                                            />
                                          </span>
                                          <span className="truncate text-xs text-muted-foreground">
                                            {workDone} of {workTotal} done
                                            {average !== null && <span className="ml-1.5 font-bold text-foreground">{average}% average</span>}
                                          </span>
                                        </div>
                                      ) : null}
                                    </div>
                                    <div className="absolute right-2 top-3 sm:static sm:shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); toggleStudentExpanded(student.id); }}
                                        aria-expanded={expanded}
                                        aria-label={expanded ? `Hide details for ${student.full_name}` : `Show details for ${student.full_name}`}
                                        className="flex min-h-11 flex-shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary transition-colors hover:bg-muted"
                                      >
                                        {expanded ? 'Close' : 'Open'}
                                        <ChevronDownIcon className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                      </button>
                                    </div>
                                  </div>
                                  {expanded && (
                                    <div className="border-t border-border/60 px-3 pb-3 pt-3">
                                      <p className="break-all text-sm text-muted-foreground sm:hidden">{student.email || 'No login yet'}</p>
                                      <div className={`mt-2 grid-cols-3 gap-2 ${workTotal > 0 ? 'grid' : 'hidden'}`}>
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-bold text-foreground">{workDone}<span className="text-xs text-muted-foreground">/{workTotal}</span></p>
                                          <p className="text-xs font-bold text-muted-foreground">Work done</p>
                                        </div>
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-bold text-foreground">{average !== null ? `${average}%` : '—'}</p>
                                          <p className="text-xs font-bold text-muted-foreground">Average</p>
                                        </div>
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-bold text-foreground">{Math.max(0, workTotal - workDone)}</p>
                                          <p className="text-xs font-bold text-muted-foreground">Still to do</p>
                                        </div>
                                      </div>
                                      {/* Task-by-task: which piece of class work is done, scored or missing.
                                    Built from the submissions/sessions already in state — no extra reads. */}
                                      {workTotal > 0 && (
                                        <div className="mt-2 space-y-1">
                                          <p className="text-xs font-bold text-muted-foreground">Class work</p>
                                          {items.assignments.map((a: any) => {
                                            const sub = items.submissions.find((s: any) => s.assignment_id === a.id && (s.portal_user_id === student.id || s.user_id === student.id));
                                            const score = sub?.grade ?? null;
                                            return (
                                              <div key={`a-${a.id}`} className="flex items-center justify-between gap-2 rounded-lg bg-background px-2 py-1.5">
                                                <span className="min-w-0 flex-1 truncate text-xs text-foreground">{a.title}</span>
                                                <span className={`flex-shrink-0 text-xs font-bold ${!sub ? 'text-rose-600 dark:text-rose-400' : score === null ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                                  {!sub ? 'Missing' : score === null ? 'Ungraded' : `${score}/${a.max_points ?? 100}`}
                                                </span>
                                              </div>
                                            );
                                          })}
                                          {items.cbt.map((c: any) => {
                                            const sess = items.cbtSessions.find((s: any) => s.exam_id === c.id && s.user_id === student.id);
                                            const score = sess?.score ?? null;
                                            return (
                                              <div key={`c-${c.id}`} className="flex items-center justify-between gap-2 rounded-lg bg-background px-2 py-1.5">
                                                <span className="min-w-0 flex-1 truncate text-xs text-foreground">{c.title}</span>
                                                <span className={`flex-shrink-0 text-xs font-bold ${!sess ? 'text-rose-600 dark:text-rose-400' : score === null ? 'text-cyan-600 dark:text-cyan-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                                  {!sess ? 'Not taken' : score === null ? 'Running' : `${score}/${c.total_questions ?? '?'}`}
                                                </span>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  {isStaff && expanded && (
                                    <div className="grid grid-cols-2 gap-2 border-t border-border/60 p-3 lg:flex lg:flex-wrap lg:items-center">
                                      {!reportIndicatorEnabled && <Link
                                        href={learnerReportHref('write', {
                                          studentId: student.id,
                                          classId: id,
                                          schoolId: cls?.school_id ?? undefined,
                                          courseId: searchParams.get('course_id') || cls?.current_course_id,
                                          term: student.report_term,
                                          period: student.report_period,
                                        })}
                                        title={`Open Result Builder for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition-colors"
                                      >
                                        <ClipboardDocumentListIcon className="h-3.5 w-3.5 text-white" />
                                        Write report
                                      </Link>}
                                      <Link
                                        href={learnerReportHref('publish', {
                                          studentId: student.id,
                                          classId: id,
                                          schoolId: cls?.school_id ?? undefined,
                                          courseId: searchParams.get('course_id') || cls?.current_course_id,
                                        })}
                                        title={`View published reports for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
                                      >
                                        See results
                                      </Link>
                                      <Link
                                        href={`/dashboard/card-studio?type=student&class_id=${id}&student_id=${student.id}`}
                                        title={`Open ID / Access Card for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
                                      >
                                        ID card
                                      </Link>
                                      <button
                                        type="button"
                                        onClick={() => beginEditIdentity(student)}
                                        title="Edit name / grade"
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
                                      >
                                        <PencilSquareIconOutline className="h-3.5 w-3.5" />
                                        Correct name or class
                                      </button>
                                      <select
                                        aria-label={`Change grade or section for ${student.full_name}`}
                                        value=""
                                        disabled={movingStudent === student.id}
                                        onChange={(event) => void moveStudentToClass(student, event.target.value)}
                                        className="min-h-11 col-span-2 min-w-0 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground outline-none hover:border-primary/50 disabled:opacity-50 lg:min-w-[10rem] lg:flex-1 lg:max-w-[16rem]"
                                      >
                                        <option value="">{movingStudent === student.id ? 'Moving…' : 'Move to another class'}</option>
                                        {destinationClasses.map((destination: any) => <option key={destination.id} value={destination.id}>{destination.qa_grade_key || 'Grade'} · {destination.name}{destination.academic_terms ? ` · ${destination.academic_terms.term_label} ${destination.academic_terms.academic_year}` : ''}</option>)}
                                      </select>
                                      <Link
                                        href={`/dashboard/classes/transfer?from=${id}&student=${student.id}`}
                                        title="Request a move to a class owned by another teacher"
                                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
                                      >
                                        Ask another teacher to take
                                      </Link>
                                      <select
                                        aria-label={`Learning path visibility for ${student.full_name}`}
                                        value={pathStudentModes[student.id] ?? 'inherit'}
                                        onChange={(event) => void saveStudentPathMode(student.id, event.target.value as 'inherit' | 'full' | 'milestone')}
                                        disabled={pathVisibilitySaving === student.id}
                                        title="Optional exception to the class learning-path setting"
                                        className="col-span-2 min-h-11 min-w-0 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground outline-none hover:border-primary/50 disabled:opacity-50 lg:max-w-[18rem]"
                                      >
                                        <option value="inherit">Lessons shown: same as class</option>
                                        <option value="full">Lessons shown: all details</option>
                                        <option value="milestone">Lessons shown: main steps only</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => void resetStudentPasswords([student.id])}
                                        disabled={resettingPasswords !== null}
                                        title="Generate a new Rillcod@... auto-password and sync to Credentials Vault"
                                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-sm font-semibold text-indigo-700 dark:text-indigo-300 transition-colors hover:bg-indigo-500/20 disabled:opacity-50"
                                      >
                                        {resettingPasswords === student.id ? 'Resetting…' : 'New password'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => removeStudent(student.id)}
                                        disabled={processingStudent === student.id}
                                        title="Withdraw from this class (keeps class history)"
                                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-300 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
                                      >
                                        {processingStudent === student.id ? '…' : 'Take out of class'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Withdrawn / historical — folded away by default so it never competes
                        with the active list, but keeps reinstate + hard-delete. */}
                          {visibleInactive.length > 0 && (
                            <div className="overflow-hidden rounded-xl border border-amber-500/20 bg-amber-500/5">
                              <button
                                type="button"
                                onClick={() => setShowWithdrawnList(open => !open)}
                                aria-expanded={showWithdrawnList || Boolean(rosterQ) || rosterFilter === 'withdrawn'}
                                className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                                    Left the class ({visibleInactive.length})
                                  </p>
                                  <p className="mt-0.5 break-words text-xs text-muted-foreground">
                                    Their results are kept. You can bring them back.
                                  </p>
                                </div>
                                <ChevronDownIcon className={`h-4 w-4 flex-shrink-0 text-amber-600 transition-transform dark:text-amber-400 ${showWithdrawnList || Boolean(rosterQ) || rosterFilter === 'withdrawn' ? 'rotate-180' : ''}`} />
                              </button>
                              {(showWithdrawnList || Boolean(rosterQ) || rosterFilter === 'withdrawn') && (
                                <div className="space-y-2 border-t border-amber-500/20 p-2.5">
                                  {isStaff && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-background/80 px-3 py-2">
                                      <label className="flex cursor-pointer select-none items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                                        <input
                                          type="checkbox"
                                          className="h-4 w-4 accent-emerald-700"
                                          checked={checkedWithdrawnIds.size > 0 && visibleInactive.every((s: any) => checkedWithdrawnIds.has(s.id))}
                                          ref={el => { if (el) el.indeterminate = checkedWithdrawnIds.size > 0 && !visibleInactive.every((s: any) => checkedWithdrawnIds.has(s.id)); }}
                                          onChange={e => {
                                            if (e.target.checked) setCheckedWithdrawnIds(new Set(visibleInactive.map((s: any) => s.id)));
                                            else setCheckedWithdrawnIds(new Set());
                                          }}
                                        />
                                        {checkedWithdrawnIds.size > 0 ? `${checkedWithdrawnIds.size} selected` : `Select all (${visibleInactive.length})`}
                                      </label>
                                      {checkedWithdrawnIds.size > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={savingSessionConfirm}
                                            onClick={async () => {
                                              setSavingSessionConfirm(true);
                                              try {
                                                const res = await fetch(`/api/classes/${id}/enroll`, {
                                                  method: 'PATCH',
                                                  headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify({ reinstateStudentIds: [...checkedWithdrawnIds] }),
                                                });
                                                if (!res.ok) throw new Error('They were not brought back. Please try again.');
                                                setCheckedWithdrawnIds(new Set());
                                                await fetchData();
                                              } catch (e: any) {
                                                alert(e.message || 'They were not brought back. Please try again.');
                                              } finally {
                                                setSavingSessionConfirm(false);
                                              }
                                            }}
                                            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                                          >
                                            {savingSessionConfirm ? 'Bringing back…' : `Bring back (${checkedWithdrawnIds.size})`}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => bulkHardDelete(false)}
                                            disabled={hardDeleting}
                                            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-600/10 px-2.5 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-600/20 disabled:opacity-40"
                                          >
                                            <TrashIcon className="h-3.5 w-3.5" />
                                            {hardDeleting ? 'Wiping…' : 'Delete'}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
                                    {visibleInactive.map((student: any) => (
                                      <div
                                        key={`${student.id}-${student.roster_status ?? 'former'}`}
                                        className={`flex flex-wrap items-center gap-2.5 px-3 py-2.5 transition-colors ${checkedWithdrawnIds.has(student.id) ? 'bg-primary/5' : 'hover:bg-muted/30'
                                          }`}
                                      >
                                        {isStaff && (
                                          <input
                                            type="checkbox"
                                            className="h-4 w-4 flex-shrink-0 accent-emerald-700"
                                            checked={checkedWithdrawnIds.has(student.id)}
                                            onChange={() => toggleWithdrawn(student.id)}
                                            aria-label={`Select ${student.full_name}`}
                                          />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="truncate text-sm font-bold text-foreground">{student.full_name}</p>
                                            {student.grade && (
                                              <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-bold text-muted-foreground">
                                                {student.grade}
                                              </span>
                                            )}
                                          </div>
                                          <p className="truncate text-xs font-semibold text-muted-foreground">
                                            {student.roster_ended_at ? `Taken off on ${new Date(student.roster_ended_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Taken off'}
                                            {student.email ? ` · ${student.email}` : ''}
                                          </p>
                                        </div>
                                        {isStaff && (
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => void assignStudent(student.id)}
                                              disabled={processingStudent === student.id}
                                              className="min-h-11 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                                            >
                                              {processingStudent === student.id ? '…' : 'Bring back'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => bulkHardDelete(false, [student.id])}
                                              disabled={hardDeleting}
                                              aria-label={`Delete ${student.full_name} permanently`}
                                              title="Permanently delete this student from the whole system"
                                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/30 bg-red-600/10 text-red-700 dark:text-red-300 hover:bg-red-600/20 disabled:opacity-40"
                                            >
                                              <TrashIcon className="h-4 w-4" />
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {isStaff && (
                    <ClassPromotionPanel
                      classId={id!}
                      activeStudentCount={currentTermStudents.length}
                      selectedStudentIds={checkedEnrollIds.size > 0 ? [...checkedEnrollIds] : undefined}
                      onComplete={() => void fetchData()}
                    />
                  )}

                  {isStaff && (
                    <section id="class-jobs" className="scroll-mt-20 rounded-2xl border border-border bg-background p-4">
                      <h3 className="text-base font-bold text-foreground">Other jobs for this class</h3>
                      <div className="mt-3 grid gap-5 lg:grid-cols-3">
                        {!selectedHistoryTermId && (
                          <div>
                            <p className="mb-2 text-sm text-muted-foreground">The class list</p>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => { if (showSessionConfirm) setShowSessionConfirm(false); else { openSessionConfirm(); window.setTimeout(() => document.getElementById('class-check')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); } }} className={JOB}>
                                <CheckCircleIcon className="h-4 w-4 shrink-0 text-primary" />
                                {showSessionConfirm ? 'Close the class check' : 'Check names and grades'}
                              </button>
                              <button type="button" onClick={() => setPassAroundOpen(true)} className={JOB}>
                                <ArrowPathIcon className="h-4 w-4 shrink-0 text-primary" />
                                Bring back or share out learners
                              </button>
                              <button type="button" onClick={() => setShowRegisterModal(true)} className={JOB}>
                                <UserPlusIcon className="h-4 w-4 shrink-0 text-primary" />
                                Add one with full details
                              </button>
                              <Link href={`/dashboard/classes/transfer?from=${id}`} className={JOB}>
                                <ArrowsRightLeftIcon className="h-4 w-4 shrink-0 text-primary" />
                                Move to another class
                              </Link>
                              {currentTermStudents.length > 0 && (
                                <button type="button" disabled={savingSessionConfirm} onClick={() => void clearReturningStudentsAfresh(toConfirm > 0 ? 'unconfirmed_only' : 'all')} className={JOB}>
                                  <TrashIcon className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                                  {savingSessionConfirm ? 'Clearing…' : toConfirm > 0 ? 'Take out all not confirmed' : 'Empty this class'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                        <div>
                          <p className="mb-2 text-sm text-muted-foreground">Print</p>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => printBlankClassMarkSheet({
                    students: selectedHistoryTermId && termSnapshot ? termSnapshot.students.filter((s) => s.status !== 'withdrawn') : confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : currentTermStudents,
                    className: cls?.name,
                    courseName: cls?.programs?.name,
                    schoolName: cls?.schools?.name,
                    schoolLogoUrl: cls?.schools?.logo_url,
                    term: selectedHistoryTermId && termSnapshot ? termSnapshot.term.term_label : cls?.academic_terms?.term_label,
                    academicYear: selectedHistoryTermId && termSnapshot ? termSnapshot.term.academic_year : cls?.academic_terms?.academic_year,
                    instructorName: cls?.portal_users?.full_name,
                    scoringMode: assessmentPolicy?.usesHostEvaluation ? 'host_papers' : 'rillcod_weighted',
                  })} className={JOB}>
                              <PrinterIcon className="h-4 w-4 shrink-0 text-primary" />
                              Empty mark sheet
                            </button>
                            <button type="button" onClick={handleExportLogins} className={JOB}>
                              <CloudArrowDownIcon className="h-4 w-4 shrink-0 text-primary" />
                              Login sheet
                            </button>
                          </div>
                        </div>
                        <div>
                          <p className="mb-2 text-sm text-muted-foreground">The class itself</p>
                          <div className="flex flex-wrap gap-2">
                            {cls?.school_id && (
                              <Link href={`/dashboard/finance?workspace=paid&school=${cls.school_id}${cls.term_id ? `&term=${cls.term_id}` : ''}`} className={JOB}>
                                <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                                Who has paid
                              </Link>
                            )}
                            <Link href={`/dashboard/showcase?class=${id}&add=class`} className={JOB}>
                              <CameraIcon className="h-4 w-4 shrink-0 text-primary" />
                              Add a photo or video
                            </Link>
                            <Link href={`/dashboard/classes/${id}/edit`} className={JOB}>
                              <PencilIcon className="h-4 w-4 shrink-0 text-primary" />
                              Class setup
                            </Link>
                          </div>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
              {activeOperation === 'teaching' && (
                <div className="space-y-4">
                  <ClassTeachingWorkspace
                    classId={id}
                    initialCourseId={searchParams.get('course_id') || cls?.current_course_id}
                    canEdit={isStaff}
                    canManageCurriculum={profile?.role === 'admin'}
                    onCourseChange={handleSaveCourseFocus}
                    onCoverageChange={setCoverage}
                    onAttentionChange={setTeachingAttention}
                  />
                </div>
              )}

              {/* Focused Assessment Bar — create work on the left, mark & sync on the right (zero header repetition) */}
              {activeOperation === 'assessment' && (
                <ClassAssessmentResultsHub
                  classId={id}
                  className={cls?.name || 'Class'}
                  courseId={searchParams.get('course_id') || cls?.current_course_id}
                  programId={cls?.program_id}
                  schoolId={cls?.school_id}
                  schoolName={cls?.schools?.name}
                  termLabel={cls?.academic_terms?.term_label || liveSessionBoundary.termLabel}
                  academicYear={cls?.academic_terms?.academic_year || liveSessionBoundary.periodLabel}
                  isSchool={isSchool}
                  isAdmin={profile?.role === 'admin'}
                  awaitingReviewCount={assessmentSummary.awaiting_review}
                  students={confirmedCurrentStudents}
                  assessmentPolicy={assessmentPolicy}
                  resultsActionLabel={assessmentCopy?.resultsAction}
                  onEnterMarks={() => enterMarks()}
                  onSendToParents={() => { setParentsOpen(true); selectOperation('roster'); }}
                  onPrintBlankSheet={() => {
                    const sheetStudents = confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : currentTermStudents;
                    printBlankClassMarkSheet({
                      students: sheetStudents.map((s: any) => ({
                        id: s.id,
                        full_name: s.full_name || 'Student',
                        grade: s.grade ?? null,
                        section_class: s.section_class || cls?.name || null,
                      })),
                      className: cls?.name || 'Class',
                      courseName: cls?.programs?.name || 'Coding & STEM',
                      schoolName: cls?.schools?.name ?? null,
                      schoolLogoUrl: cls?.schools?.logo_url ?? null,
                      term: cls?.academic_terms?.term_label || liveSessionBoundary.termLabel,
                      academicYear: cls?.academic_terms?.academic_year || liveSessionBoundary.periodLabel,
                      instructorName: cls?.portal_users?.full_name || profile?.full_name || null,
                      scoringMode: assessmentPolicy?.usesHostEvaluation ? 'host_papers' : 'rillcod_weighted',
                    });
                  }}
                  onToggleHostPapers={async (nextStanding) => {
                    if (!cls?.school_id) return;
                    const res = await fetch(`/api/schools/${cls.school_id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ programme_standing: nextStanding }),
                    });
                    if (res.ok) await fetchData();
                  }}
                />
              )}

              {/* The register, a message to the class, and a lesson added by hand */}
              {activeOperation === 'communication' && (
                <div className="grid gap-2 sm:flex sm:flex-wrap">
                  <Link href={`/dashboard/attendance?class_id=${id}`} className={MAIN_JOB}>
                    <ClipboardDocumentCheckIcon className="h-4 w-4" />
                    {isStaff ? 'Take register' : 'Open the register'}
                  </Link>
                  <button type="button" onClick={() => { setShowBroadcastModal(true); loadReachableStudents(); }} className={JOB}>
                    <CloudArrowUpIcon className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Send a message to the class
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSession({ id: 'new', class_id: id });
                        setSessionForm({ topic: '', session_date: new Date().toISOString().split('T')[0], start_time: '09:00', end_time: '11:00', notes: '' });
                      }}
                      className={JOB}
                    >
                      <PlusIcon className="h-4 w-4 text-primary" />
                      Add a lesson day
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Records for the current work mode ──────────────────────────────────
            These lists used to sit behind a collapsed "More class records" panel with
            its own five tabs, competing with the work modes above and telling teachers
            to keep the real work closed. Teaching preparation now stays in the workspace
            above; Assessment owns assignments / exams / gradebook, and the class
            record is available from anywhere. */}
        {recordTabs.length > 0 && (
          <div className="rounded-2xl border border-border bg-card p-3 sm:p-4">
            <div className="min-w-0 space-y-4">

              {recordTabs.length > 1 && (
              /* Record strip — only the records that belong to the current mode. One list needs no tab. */
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/40 p-1.5">
                {recordTabs.map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition-colors ${activeTab === tab.id
                      ? 'bg-primary text-primary-foreground shadow-md'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                  >
                    <tab.icon className="h-4 w-4 flex-shrink-0" />
                    {tab.label}
                    {typeof tab.count === 'number' && (
                      <span className={activeTab === tab.id ? 'text-primary-foreground/70' : 'text-muted-foreground/70'}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              )}

              {activeTab === 'overview' && (
                <div className="space-y-4">
                  {/* The "View Full Curriculum" card stood here and sent teachers out of
                    their own workspace. Teaching mode already links the curriculum for
                    the course actually selected — this one only knew the programme. */}
                  {/* Only the facts the identity bar does not already carry. Teacher and
                    programme were repeated here on every view; they now appear once. */}
                  <div className="rounded-2xl border border-border bg-background p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-muted-foreground">Class details</h3>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                      {[
                        { term: 'Schedule', value: cls.schedule || 'Not set yet' },
                        {
                          term: 'Class dates',
                          value: `${cls.start_date ? new Date(cls.start_date).toLocaleDateString('en-GB') : 'Not set'}${cls.end_date ? ` to ${new Date(cls.end_date).toLocaleDateString('en-GB')}` : ''}`,
                        },
                        { term: 'Places taken', value: cls.max_students ? `${currentTermStudents.length} of ${cls.max_students}` : String(currentTermStudents.length) },
                      ].map(row => (
                        <div key={row.term} className="min-w-0">
                          <dt className="text-xs font-bold text-muted-foreground">{row.term}</dt>
                          <dd className="mt-0.5 break-words text-sm font-semibold text-foreground">{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                    {cls.description && (
                      <p className="mt-4 border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">{cls.description}</p>
                    )}
                  </div>

                  {/* "Course Focus Settings" used to sit here with its own dropdown writing the
                    same classes.current_course_id that Teaching writes — two controls, two
                    framings, one column. Teaching owns the course now. */}
                </div>
              )}

              {activeTab === 'sessions' && (
                <div className="space-y-4">
                  <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <h3 className="text-xs font-bold text-muted-foreground">Lessons held</h3>
                      </div>
                      {/* Attendance is the header's primary action and the
                        Communication mode button; a third link here made the
                        same destination look like three different places. */}
                    </div>
                    {sessions.length === 0 ? (
                      <div className="p-12 text-center flex flex-col items-center justify-center">
                        <CalendarIcon className="w-8 h-8 text-muted-foreground mb-3" />
                        <p className="text-sm text-muted-foreground">No lesson has been recorded yet. Take the register and it will show here.</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-border">
                        {sessions.map(s => (
                          <div key={s.id} className="px-5 py-4 flex items-center gap-4 hover:bg-muted/50 transition-colors group">
                            <div className="w-9 h-9 bg-primary/10 flex items-center justify-center flex-shrink-0">
                              <CalendarIcon className="w-4 h-4 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">{s.topic || 'Lesson'}</p>
                              <p className="text-xs text-muted-foreground">
                                {new Date(s.session_date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}{s.start_time ? `, ${String(s.start_time).slice(0, 5)}` : ''}{s.start_time && s.end_time ? ` to ${String(s.end_time).slice(0, 5)}` : ''}
                              </p>
                            </div>
                            {s.notes && <p className="text-xs text-muted-foreground italic max-w-[160px] truncate hidden sm:block">{s.notes}</p>}
                            {isStaff && (
                              <div className="flex items-center gap-1">
                                <button onClick={() => handleEditSession(s)} className="flex h-11 w-11 items-center justify-center hover:bg-muted rounded-xl text-muted-foreground hover:text-foreground transition-colors" title="Edit">
                                  <PencilIcon className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => deleteSession(s.id)} className="flex h-11 w-11 items-center justify-center hover:bg-muted rounded-xl text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 transition-colors" title="Delete">
                                  <TrashIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}


              {activeTab === 'assignments' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-border bg-card/60 overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-muted/20 border-b border-border/60">
                      <button
                        type="button"
                        onClick={() => setAssignmentsOpen(v => !v)}
                        aria-expanded={assignmentsOpen}
                        className="flex items-center gap-2 text-left min-w-0 flex-1"
                      >
                        <ClipboardDocumentListIcon className="w-4 h-4 text-primary flex-shrink-0" />
                        <h2 className="text-sm font-bold text-foreground">{assessmentCopy?.workLabel ?? 'Assignments & Projects'}</h2>
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">
                          {items.assignments.length}
                        </span>
                        <ChevronDownIcon className={`w-4 h-4 text-muted-foreground transition-transform ${assignmentsOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                    {assignmentsOpen && (
                      <div className="p-3 sm:p-4">
                        {items.assignments.length === 0 ? (
                          <div className="bg-card shadow-sm border border-dashed border-border rounded-xl p-10 text-center flex flex-col items-center justify-center">
                            <ClipboardDocumentListIcon className="w-8 h-8 text-muted-foreground mb-3" />
                            <p className="text-sm text-muted-foreground">No tasks or projects have been set for this class.</p>
                            {!isSchool && (
                              <Link
                                href={buildAssignmentNewHref({
                                  classId: id,
                                  courseId: searchParams.get('course_id') || cls?.current_course_id,
                                })}
                                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm"
                              >
                                <PlusIcon className="w-3.5 h-3.5" /> Create first assignment
                              </Link>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 gap-2.5">
                            {items.assignments.map(a => {
                              const aSubs = items.submissions.filter(s => s.assignment_id === a.id);
                              const gradedCnt = aSubs.filter(s => s.status === 'graded' || s.grade != null).length;
                              const pendingCnt = aSubs.filter(s => ['submitted', 'pending_review', 'late'].includes(s.status) && s.grade == null).length;
                              const itemHref = a.assignment_type === 'project' ? `/dashboard/projects/${a.id}` : `/dashboard/assignments/${a.id}`;
                              return isSchool ? (
                                <div key={a.id}
                                  className="bg-card shadow-sm border border-border rounded-xl p-4 flex items-center gap-4 cursor-default">
                                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                    <ClipboardDocumentListIcon className="w-5 h-5 text-primary" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <h4 className="text-sm font-semibold text-foreground truncate">{a.title}</h4>
                                    <p className="text-xs text-muted-foreground">
                                      <span className="font-bold text-foreground/70">{a.assignment_type === 'project' ? 'Project' : 'Assignment'}</span>
                                      {' · '}
                                      Due: {a.due_date ? new Date(a.due_date).toLocaleDateString() : 'No deadline'}
                                      {a.max_points ? ` · ${a.max_points} pts` : ''}
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <div key={a.id} className="bg-card shadow-sm border border-border rounded-xl p-3.5 hover:border-primary/40 transition-all flex flex-col sm:flex-row sm:items-center gap-3">
                                  <Link href={itemHref} className="flex items-center gap-3 flex-1 min-w-0 group">
                                    <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                      <ClipboardDocumentListIcon className="w-5 h-5 text-primary" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <h4 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">{a.title}</h4>
                                      <p className="text-xs text-muted-foreground">
                                        <span className="font-bold text-foreground/70">{a.assignment_type === 'project' ? 'Project' : 'Assignment'}</span>
                                        {' · '}
                                        Due: {a.due_date ? new Date(a.due_date).toLocaleDateString() : 'No deadline'}
                                        {a.max_points ? ` · ${a.max_points} pts` : ''}
                                        {aSubs.length > 0 && (
                                          <span className="ml-2 font-bold text-emerald-600 dark:text-emerald-400">
                                            · {gradedCnt} of {aSubs.length} marked
                                          </span>
                                        )}
                                      </p>
                                    </div>
                                  </Link>
                                  <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0 justify-end">
                                    {pendingCnt > 0 && (
                                      <Link
                                        href={itemHref}
                                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-black hover:bg-amber-400 transition-colors"
                                      >
                                        Mark ({pendingCnt})
                                      </Link>
                                    )}
                                    {pendingCnt === 0 && aSubs.length > 0 && (
                                      <Link
                                        href={itemHref}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                                      >
                                        Handed in ({aSubs.length})
                                      </Link>
                                    )}
                                    <Link
                                      href={itemHref}
                                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                                      title="Open or edit"
                                    >
                                      <PencilIcon className="w-3.5 h-3.5 text-primary" /> Open
                                    </Link>
                                    {isStaff && (
                                      <button
                                        type="button"
                                        disabled={deletingAssessmentId === a.id}
                                        onClick={async () => {
                                          if (!confirm(`Delete "${a.title}"? This will remove all associated submissions.`)) return;
                                          setDeletingAssessmentId(a.id);
                                          try {
                                            const res = await fetch(`/api/assignments/${a.id}`, { method: 'DELETE' });
                                            if (!res.ok) {
                                              const j = await res.json().catch(() => ({}));
                                              throw new Error(j.error || 'Failed to delete');
                                            }
                                            await fetchData();
                                          } catch (err: any) {
                                            alert(err?.message || 'Delete failed');
                                          } finally {
                                            setDeletingAssessmentId(null);
                                          }
                                        }}
                                        aria-label={`Delete ${a.title}`}
                                        title="Delete"
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-500/20 bg-rose-100 dark:bg-rose-500/10 text-rose-900 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-500/20 text-xs font-bold disabled:opacity-40 transition-colors"
                                      >
                                        <TrashIcon className="w-3.5 h-3.5" />
                                        <span>Delete</span>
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

                  {/* Collapsible CBT Assessments Section with Count Badge & Full CRUD */}
                  <div className="rounded-2xl border border-border bg-card/60 overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-muted/20 border-b border-border/60">
                      <button
                        type="button"
                        onClick={() => setCbtOpen(v => !v)}
                        aria-expanded={cbtOpen}
                        className="flex items-center gap-2 text-left min-w-0 flex-1"
                      >
                        <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                        <h2 className="text-sm font-bold text-foreground">{assessmentCopy?.cbtLabel ?? 'CBT Assessments'}</h2>
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                          {items.cbt.length}
                        </span>
                        <ChevronDownIcon className={`w-4 h-4 text-muted-foreground transition-transform ${cbtOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                    {cbtOpen && (
                      <div className="p-3 sm:p-4">
                        {items.cbt.length === 0 ? (
                          <div className="bg-card shadow-sm border border-dashed border-border rounded-xl p-10 text-center flex flex-col items-center justify-center">
                            <AcademicCapIcon className="w-8 h-8 text-muted-foreground mb-3" />
                            <p className="text-sm text-muted-foreground">
                              {assessmentPolicy?.usesHostEvaluation
                                ? 'No digital school paper or practice CBT has been set for this class.'
                                : 'No CBT assessment has been set for this class.'}
                            </p>
                            {!isSchool && (
                              <Link
                                href={buildCbtNewHref({
                                  classId: id,
                                  courseId: searchParams.get('course_id') || cls?.current_course_id,
                                  programId: cls?.program_id,
                                  schoolId: cls?.school_id,
                                })}
                                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 px-4 py-2 text-xs font-bold text-white shadow-sm"
                              >
                                <PlusIcon className="w-3.5 h-3.5" /> Create first CBT
                              </Link>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {items.cbt.map(ex => {
                              const exSessions = items.cbtSessions.filter((s: any) => s.exam_id === ex.id);
                              const exPending = exSessions.filter((s: any) => s.status === 'submitted' || s.status === 'pending_grading').length;
                              return isSchool ? (
                                <div key={ex.id}
                                  className="bg-card shadow-sm border border-border rounded-xl p-4 cursor-default">
                                  <div className="flex items-center gap-3 mb-3">
                                    <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                      <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                    </div>
                                    <h4 className="text-sm font-semibold text-foreground truncate">{ex.title}</h4>
                                  </div>
                                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                                    <span>{ex.duration_minutes} mins</span>
                                    <span>·</span>
                                    <span>{ex.total_questions} questions</span>
                                    {ex.is_active && <span className="ml-auto text-emerald-600 dark:text-emerald-400 font-bold">Active</span>}
                                  </div>
                                </div>
                              ) : (
                                <div key={ex.id} className="bg-card shadow-sm border border-border rounded-xl p-4 hover:border-amber-500/50 transition-all flex flex-col justify-between gap-3">
                                  <Link href={`/dashboard/cbt/${ex.id}`} className="group block">
                                    <div className="flex items-center gap-3 mb-2">
                                      <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                        <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                      </div>
                                      <h4 className="text-sm font-semibold text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors truncate">{ex.title}</h4>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                      {ex.duration_minutes ? <span>{ex.duration_minutes} minutes,</span> : null}
                                      <span>{ex.total_questions} questions</span>
                                      {exSessions.length > 0 && (
                                        <>
                                          <span className="font-semibold text-foreground">{exSessions.length} sat it</span>
                                        </>
                                      )}
                                      <span className={`ml-auto font-bold ${ex.is_active ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                                        {ex.is_active ? 'Active' : 'Draft'}
                                      </span>
                                    </div>
                                  </Link>
                                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                                    {(() => {
                                      const firstPending = exSessions.find((s: any) => s.status === 'pending_grading' || s.needs_grading);
                                      if (exPending > 0 && firstPending?.id) {
                                        return (
                                          <Link
                                            href={`/dashboard/cbt/${ex.id}/sessions/${firstPending.id}/grade`}
                                            className="flex-1 text-center rounded-lg px-2.5 py-1.5 text-xs bg-amber-700 hover:bg-amber-800 text-white font-bold transition-colors"
                                          >
                                            Mark answers ({exPending})
                                          </Link>
                                        );
                                      }
                                      return null;
                                    })()}
                                    <Link href={`/dashboard/cbt/${ex.id}`}
                                      className={`${exPending > 0 ? '' : 'flex-1'} text-center rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors bg-primary/10 hover:bg-primary/20 text-primary`}>
                                      {exPending > 0 ? 'Open' : 'See results'}
                                    </Link>
                                    <Link href={`/dashboard/cbt/${ex.id}/edit`}
                                      className="rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-xs font-bold text-foreground transition-colors">
                                      Edit
                                    </Link>
                                    <Link href={`/dashboard/cbt/${ex.id}?print=1`}
                                      className="rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-xs font-bold text-foreground transition-colors">
                                      Print
                                    </Link>
                                    {isStaff && (
                                      <button
                                        type="button"
                                        disabled={deletingAssessmentId === ex.id}
                                        onClick={async () => {
                                          if (!confirm(`Delete CBT exam "${ex.title}"? All questions and student sessions will be deleted.`)) return;
                                          setDeletingAssessmentId(ex.id);
                                          try {
                                            const res = await fetch(`/api/cbt/exams/${ex.id}`, { method: 'DELETE' });
                                            if (!res.ok) {
                                              const j = await res.json().catch(() => ({}));
                                              throw new Error(j.error || 'Failed to delete CBT');
                                            }
                                            await fetchData();
                                          } catch (err: any) {
                                            alert(err?.message || 'Delete failed');
                                          } finally {
                                            setDeletingAssessmentId(null);
                                          }
                                        }}
                                        aria-label={`Delete CBT exam ${ex.title}`}
                                        title="Delete CBT exam"
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-500/20 bg-rose-100 dark:bg-rose-500/10 text-rose-900 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-500/20 text-xs font-bold disabled:opacity-40 transition-colors"
                                      >
                                        <TrashIcon className="w-3.5 h-3.5" />
                                        <span>Delete</span>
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
                </div>
              )}

              {activeTab === 'gradebook' && (
                <div id="class-marks" className="scroll-mt-20 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-4">
                    <div className="flex items-center gap-3">
                      <ChartBarIcon className="w-4 h-4 text-primary" />
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          {assessmentPolicy?.usesHostEvaluation ? 'Marks for Rillcod work' : 'Marks for class work and exams'}
                        </h3>
                        <p className="mt-0.5 text-xs leading-4 text-muted-foreground">
                          {assessmentPolicy?.usesHostEvaluation
                            ? 'First Test, Second Test and Examination marks are entered in School results.'
                            : 'These marks go into the result by themselves.'}
                        </p>
                      </div>
                      {canMark && !manualEntry && (
                        <button
                          type="button"
                          onClick={() => enterMarks()}
                          className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground shadow-sm hover:bg-muted"
                        >
                          <PencilSquareIconOutline className="w-3.5 h-3.5" /> Enter marks
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <Link href={`/dashboard/grades?class_id=${id}&view=scores`} className="text-xs font-bold text-primary">
                        All scores
                      </Link>
                    </div>
                  </div>
                  {manualEntry && canMark && assessmentRecordsLoaded ? (
                    <ClassworkMarks
                      key={marksFor}
                      classId={id}
                      courseId={cls?.current_course_id}
                      works={items.assignments}
                      marks={items.submissions}
                      learners={confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : enrollments}
                      startWith={marksFor}
                      onSaved={() => fetchData({ silent: true })}
                      onClose={() => setManualEntry(false)}
                    />
                  ) : items.assignments.length === 0 && items.cbt.length === 0 ? (
                    <div className="bg-card shadow-sm border border-border rounded-xl p-12 text-center flex flex-col items-center justify-center">
                      <ChartBarIcon className="w-8 h-8 text-muted-foreground mb-3" />
                      <p className="text-sm text-muted-foreground">No assignments to grade yet.</p>
                    </div>
                  ) : (
                    <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[600px]">
                        <thead>
                          <tr className="border-b border-border bg-muted/30">
                            <th className="px-5 py-3 text-xs font-bold text-muted-foreground sticky left-0 bg-card z-20">Student</th>
                            {items.assignments.map(a => (
                              <th key={a.id} className="px-4 py-3 text-xs font-bold text-muted-foreground text-center min-w-[120px]">
                                <div className="line-clamp-1 mb-0.5" title={a.title}>{a.title}</div>
                                <div className="text-xs text-amber-600/70 dark:text-amber-400/70">{a.max_points ?? '?'} pts</div>
                              </th>
                            ))}
                            {items.cbt.map(c => (
                              <th key={c.id} className="px-4 py-3 text-xs font-bold text-muted-foreground text-center min-w-[120px]">
                                <div className="line-clamp-1 mb-0.5" title={c.title}>{c.title}</div>
                                <div className="text-xs text-primary/70">{c.total_questions} Qs</div>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {(confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : enrollments).map(enr => (
                            <tr key={enr.id} className="hover:bg-muted/30 transition-colors group border-b border-border">
                              <td className="px-5 py-3 sticky left-0 bg-card z-10 border-r border-border group-hover:bg-muted/30 transition-colors">
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 bg-primary/10 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                                    {(enr.full_name ?? '?')[0].toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground truncate">{enr.full_name}</p>
                                    <p className="text-xs text-muted-foreground truncate">{enr.email}</p>
                                  </div>
                                </div>
                              </td>
                              {items.assignments.map(a => {
                                const sub = items.submissions.find(s => s.assignment_id === a.id && (s.portal_user_id === enr.id || s.user_id === enr.id));
                                const score = sub?.grade;
                                const percentage = a.max_points > 0 ? (score ?? 0) / a.max_points : 0;
                                const maxPts = a.max_points ?? 100;
                                const waec = score !== null ? getWAECGrade(Math.round((score / maxPts) * 100)) : null;
                                return (
                                  <td
                                    key={a.id}
                                    onClick={() => { if (canMark) enterMarks(a.id); }}
                                    title={canMark ? 'Enter marks' : undefined}
                                    className={`px-4 py-4 text-center border-l border-border transition-all relative ${canMark ? 'bg-amber-500/[0.01] cursor-pointer hover:bg-emerald-500/[0.04]' : 'bg-amber-500/[0.01]'}`}
                                  >
                                    {sub ? (
                                      score !== null ? (
                                        <div className="space-y-1 flex flex-col items-center">
                                          <span className={`text-sm font-bold ${waec ? waec.color : 'text-muted-foreground'}`}>
                                            {score}<span className="text-xs text-muted-foreground">/{maxPts}</span>
                                          </span>
                                          {waec && (
                                            <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${waec.bgColor} ${waec.color}`}>{waec.code}</span>
                                          )}
                                          <div className="w-12 h-1 bg-card shadow-sm rounded-full overflow-hidden">
                                            <div className={`h-full transition-all duration-1000 ${percentage >= 0.75 ? 'bg-emerald-500' : percentage >= 0.6 ? 'bg-primary' : percentage >= 0.5 ? 'bg-amber-500' : percentage >= 0.4 ? 'bg-primary' : 'bg-rose-500'}`} style={{ width: `${percentage * 100}%` }}></div>
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-xs font-bold text-primary/60 bg-primary/10 px-2 py-1 rounded-xl border border-primary/10">Pending</span>
                                      )
                                    ) : (
                                      <span className="text-xs text-muted-foreground font-bold">—</span>
                                    )}
                                  </td>
                                );
                              })}
                              {items.cbt.map(c => {
                                const sess = items.cbtSessions.find(s => s.exam_id === c.id && s.user_id === enr.id);
                                const score = sess?.score;
                                const percentage = c.total_questions > 0 ? (score ?? 0) / c.total_questions : 0;
                                return (
                                  <td key={c.id} className="px-6 py-6 text-center border-l border-border bg-primary/[0.01]">
                                    {sess ? (
                                      score !== null ? (
                                        <div className="space-y-2">
                                          <span className={`text-sm font-bold ${percentage >= 0.7 ? 'text-emerald-600 dark:text-emerald-400' : percentage >= 0.5 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                            {score}
                                          </span>
                                          <div className="w-12 h-1 bg-card shadow-sm rounded-full overflow-hidden mx-auto">
                                            <div className={`h-full transition-all duration-1000 ${percentage >= 0.7 ? 'bg-emerald-500' : percentage >= 0.5 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${percentage * 100}%` }}></div>
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-xs font-bold text-cyan-600/60 dark:text-cyan-400/60 bg-cyan-500/10 px-2 py-1 rounded-xl border border-cyan-500/10 animate-pulse">Running</span>
                                      )
                                    ) : (
                                      <span className="text-xs text-muted-foreground font-bold">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        )}
      </div>

      {declineCandidate && (
        <div className="mobile-native-dialog fixed inset-0 z-[140] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => !transferBusy && setDeclineCandidate(null)} />
          <div className="relative w-full max-w-md rounded-2xl border border-rose-500/25 bg-card p-6 shadow-2xl">
            <h3 className="font-bold text-foreground">Decline transfer request?</h3>
            <p className="mt-2 text-xs text-muted-foreground">{declineCandidate.student?.full_name} will remain in {declineCandidate.from_class?.name}. The requesting teacher will be notified.</p>
            <label className="mt-4 block text-xs font-bold text-muted-foreground">Reason (optional)</label>
            <textarea autoFocus rows={3} value={declineNote} onChange={(event) => setDeclineNote(event.target.value)} placeholder="Give the other teacher helpful context." className="mt-2 w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-rose-500/50" />
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => setDeclineCandidate(null)} disabled={!!transferBusy} className="flex-1 rounded-xl border border-border px-4 py-2.5 text-xs font-bold text-muted-foreground">Keep pending</button>
              <button type="button" onClick={() => decideTransfer(declineCandidate.id, 'decline', declineNote.trim() || null)} disabled={!!transferBusy} className="flex-[2] rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40">{transferBusy ? 'Declining…' : 'Decline request'}</button>
            </div>
          </div>
        </div>
      )}
      <style dangerouslySetInnerHTML={{
        __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(139, 92, 246, 0.2);
          border-radius: 10px;
          border: 2px solid #0D1630;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(139, 92, 246, 0.4);
        }
        .scale-in-center {
          animation: scale-in-center 0.4s cubic-bezier(0.250, 0.460, 0.450, 0.940) both;
        }
        @keyframes scale-in-center {
          0% { transform: scale(0.9); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}} />
      {showRegisterModal && (
      <AddStudentModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={() => {
          setShowRegisterModal(false);
          void refreshRosterSilently();
        }}
        classId={id}
      />
      )}

      {/* Session Edit/Create Modal */}
      {editingSession && (
        <div className="mobile-native-dialog fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6">
          <div className="absolute inset-0 bg-foreground/35 dark:bg-black/70 backdrop-blur-sm" onClick={() => !savingSession && setEditingSession(null)} />
          <div className="relative w-full max-w-lg bg-card shadow-sm border border-border rounded-xl shadow-2xl overflow-hidden">
            <div className="px-6 py-5 border-b border-border">
              <h3 className="text-base font-bold text-foreground">
                {editingSession.id === 'new' ? 'New Session' : 'Edit Session'}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">Record a class session for this class.</p>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">Topic</label>
                <input
                  type="text"
                  value={sessionForm.topic}
                  onChange={(e) => setSessionForm({ ...sessionForm, topic: e.target.value })}
                  placeholder="e.g. Introduction to Variables"
                  className="w-full bg-card shadow-sm border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">Session Date</label>
                  <input
                    type="date"
                    value={sessionForm.session_date}
                    onChange={(e) => setSessionForm({ ...sessionForm, session_date: e.target.value })}
                    className="w-full bg-card shadow-sm border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">Start – End Time</label>
                  <div className="flex items-center gap-2">
                    <input type="time" value={sessionForm.start_time}
                      onChange={(e) => setSessionForm({ ...sessionForm, start_time: e.target.value })}
                      className="flex-1 bg-card shadow-sm border border-border rounded-xl px-2 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary [color-scheme:dark]" />
                    <span className="text-muted-foreground text-xs">–</span>
                    <input type="time" value={sessionForm.end_time}
                      onChange={(e) => setSessionForm({ ...sessionForm, end_time: e.target.value })}
                      className="flex-1 bg-card shadow-sm border border-border rounded-xl px-2 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary [color-scheme:dark]" />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">Notes (optional)</label>
                <textarea value={sessionForm.notes}
                  onChange={(e) => setSessionForm({ ...sessionForm, notes: e.target.value })}
                  rows={3}
                  className="w-full bg-card shadow-sm border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary transition-colors resize-none"
                  placeholder="Record notes, participation, or homework..."
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-border flex gap-3">
              <button onClick={() => setEditingSession(null)} disabled={savingSession}
                className="flex-1 py-2.5 bg-card shadow-sm hover:bg-muted text-muted-foreground font-bold text-sm rounded-xl transition-colors border border-border">
                Cancel
              </button>
              <button
                onClick={async () => {
                  setSavingSession(true);
                  try {
                    const isNew = editingSession.id === 'new';
                    const url = isNew ? '/api/class-sessions' : `/api/class-sessions/${editingSession.id}`;
                    const res = await fetch(url, {
                      method: isNew ? 'POST' : 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(isNew ? { ...sessionForm, class_id: id } : sessionForm),
                    });
                    if (!res.ok) throw new Error('Failed to save session');
                    setEditingSession(null);
                    await fetchData();
                  } catch (e: any) {
                    alert(e.message);
                  } finally {
                    setSavingSession(false);
                  }
                }}
                disabled={savingSession}
                className="flex-[2] py-2.5 bg-primary hover:bg-primary text-white font-bold text-sm rounded-xl transition-colors shadow-lg shadow-primary/30 flex items-center justify-center gap-2"
              >
                {savingSession ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CloudArrowUpIcon className="w-4 h-4" />}
                {editingSession.id === 'new' ? 'Save Session' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showBroadcastModal && (
      <ClassBroadcastModal
        open={showBroadcastModal}
        broadcasting={broadcasting}
        loadingReachable={loadingReachable}
        enrollments={enrollments}
        reachableStudents={reachableStudents}
        broadcastAudience={broadcastAudience}
        broadcastForm={broadcastForm}
        onChangeForm={setBroadcastForm}
        onClose={() => {
          setShowBroadcastModal(false);
          setReachableStudents([]);
          setBroadcastForm({ text: '', mediaUrl: '', use_template: false, template_name: '', template_variables: '' });
        }}
        onSubmit={handleBroadcast}
      />
      )}
    </div>
  );
}

// StarIcon, ArrowRightIcon and XMarkIcon were declared here as inline SVGs and
// never rendered. All three exist in @/lib/icons if they are wanted again.
