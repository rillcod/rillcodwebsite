// @refresh reset
'use client';

import { printHtml } from '@/lib/print/print-document';
import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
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
  CloudArrowUpIcon, UserPlusIcon, MagnifyingGlassIcon, ArrowsRightLeftIcon, PrinterIcon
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
import { ClassCredentialsSheetCard } from '@/components/classes/ClassCredentialsSheetCard';
import { ClassAssessmentResultsHub } from '@/components/classes/ClassAssessmentResultsHub';
import { ClassBroadcastModal } from '@/components/classes/ClassBroadcastModal';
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
import { AddLearnersWindow } from '@/components/classes/AddLearnersWindow';
import type { CarryOver } from '@/components/classes/AddLearners';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { PastListCorrection, correctPastList } from '@/components/classes/PastListCorrection';
import { resultWord } from '@/lib/classes/class-list';
import { ClassIntakeAndSessionPanel } from '@/components/classes/ClassIntakeAndSessionPanel';
import { ClassTeachingWorkspace } from '@/components/classes/ClassTeachingWorkspace';
import { toast } from 'sonner';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';
import { AddStudentModal } from '@/features/students/components/AddStudentModal';
import { printBlankClassMarkSheet } from '@/lib/reports/office-printables';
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

const ROSTER_MENU_ITEM = 'flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-bold text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50';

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
        : activeOperation === 'assessment' ? 'assignments'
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
  const [manualEntry, setManualEntry] = useState(false);
  const [matrixSaving, setMatrixSaving] = useState<Record<string, boolean>>({});
  const [matrixError, setMatrixError] = useState<string | null>(null);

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
  const [showRosterActions, setShowRosterActions] = useState(false);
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
        const needsReportCoverage = isRosterWork || activeOperation === 'assessment';
        const studentPromise = fetchActionJson<{
          students: any[];
          former_students: any[];
          current_session?: string;
          report_indicator_enabled: boolean;
          paste_claim_enabled: boolean;
          error: string;
        }>(
          `/api/classes/${id}/students${needsReportCoverage ? '' : '?light=1'}`,
          { cache: 'no-store' },
          'Student records are taking longer than expected. Please retry this work area.',
          30_000,
        );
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

  /**
   * One-tap New Session confirmation for returning carryover students.
   * Teachers no longer have to open a multi-step modal just to bring last
   * session's students into the new session.
   */
  const confirmAllReturningNow = async (promoteOneGrade: boolean) => {
    if (!id || savingSessionConfirm) return;
    const targets = currentTermStudents.filter(
      (s: any) => s.session_status === 'carryover_unconfirmed',
    );
    if (targets.length === 0) return;
    setSavingSessionConfirm(true);
    setSessionConfirmNotice(null);
    try {
      const fallbackGrade = defaultEntryGradeForClass() || '';
      const updates: Array<{ studentId: string; grade: string }> = [];
      const previousSnapshot: Array<{ studentId: string; grade: string }> = [];
      for (const s of targets) {
        const cur = (canonicalGrade(s.grade) || s.grade || '').trim();
        const promoted = promoteOneGrade ? (nextStepGradeLabel(cur) || cur) : cur;
        const targetG = promoted || fallbackGrade;
        if (targetG) {
          updates.push({ studentId: s.id, grade: targetG });
          if (cur && cur !== targetG) {
            previousSnapshot.push({ studentId: s.id, grade: cur });
          }
        }
      }
      if (updates.length === 0) {
        openSessionConfirm();
        return;
      }
      const res = await fetch(`/api/classes/${id}/enroll`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates,
          withdrawStudentIds: [],
          defaultGrade: fallbackGrade || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not confirm returning students');
      if (previousSnapshot.length > 0) {
        setLastSavedGradeSnapshot(previousSnapshot);
      }
      setSessionConfirmNotice({
        summary: promoteOneGrade
          ? `Promoted & confirmed ${json.updatedCount ?? updates.length} returning student${updates.length === 1 ? '' : 's'} for ${currentSessionLabel}.`
          : `Confirmed ${json.updatedCount ?? updates.length} returning student${updates.length === 1 ? '' : 's'} for ${currentSessionLabel}.`,
        added: [],
        errors: [],
      });
      await fetchData();
      setRosterFilter('current_session');
    } catch (e: any) {
      alert(e?.message || 'Could not confirm returning students');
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

  const clearReturningStudentsAfresh = async (mode: 'unconfirmed_only' | 'all' = 'unconfirmed_only') => {
    if (!id || savingSessionConfirm) return;
    const unconfirmedTargets = currentTermStudents.filter(
      (s: any) => s.session_status === 'carryover_unconfirmed',
    );
    const targets = mode === 'all' || unconfirmedTargets.length === 0
      ? currentTermStudents
      : unconfirmedTargets;
    if (targets.length === 0) return;
    const isAllMode = targets.length !== unconfirmedTargets.length || unconfirmedTargets.length === 0;
    const confirmed = window.confirm(
      isAllMode
        ? `Start afresh and clear all ${targets.length} student${targets.length === 1 ? '' : 's'} from this class roster for ${currentSessionLabel}? All past term reports and records stay 100% safe, and you can Undo immediately.`
        : `Start afresh and remove ${targets.length} unconfirmed returning student${targets.length === 1 ? '' : 's'} from this class? Their past term reports stay completely safe.`,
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
      setLastClearedReturningIds(clearedIds);
      // Instant optimistic update — zero waiting for full page reload
      setEnrollments((prev) => prev.filter((s: any) => !clearedSet.has(s.id)));
      setFormerEnrollments((prev) => [
        ...targets.map((t: any) => ({ ...t, roster_status: 'withdrawn' })),
        ...prev.filter((p: any) => !clearedSet.has(p.id)),
      ]);
      setRosterFilter('current_session');
      setSessionConfirmNotice({
        summary: `Cleared ${targets.length} returning student${targets.length === 1 ? '' : 's'}. Ready to add learners for ${currentSessionLabel}.`,
        added: [],
        errors: [],
      });
      void refreshRosterSilently();
      setTimeout(() => rosterSearchInputRef.current?.focus(), 60);
    } catch (e: any) {
      alert(e?.message || 'Could not clear returning students');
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
        summary: `Restored ${restoredCount} cleared student${restoredCount === 1 ? '' : 's'} back into this class.`,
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
    if (leaving.length > 0 && !window.confirm(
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
              ? `${cls.confirmed_students} active · ${unconf} returning`
              : `${cls.confirmed_students} students`;
          }
          return 'View class roster';
        }
        const unconfirmedCnt = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length;
        const confirmedCnt = Math.max(0, currentTermStudents.length - unconfirmedCnt);
        return unconfirmedCnt > 0
          ? `${confirmedCnt} active · ${unconfirmedCnt} returning`
          : `${confirmedCnt} student${confirmedCnt === 1 ? '' : 's'}${inactiveTermStudents.length > 0 ? ` · ${inactiveTermStudents.length} archived` : ''}`;
      })(),
      progress: null as number | null,
      attention:
        transferRequests.filter((request: any) => request.status === 'pending').length
        + (reportIndicatorEnabled ? needsReportCount : 0)
        + offBandCount,
      attentionLabel: 'Learners needing a report, placement check or transfer decision',
      tone: 'text-primary',
    },
    {
      id: 'assessment' as const,
      title: assessmentPolicy?.usesHostEvaluation ? 'Exams & Results' : 'Exams & Reports',
      desc: assessmentCopy?.resultLabel ?? 'Tests, grading & report cards',
      icon: ChartBarIcon,
      stat: assessmentRecordsLoaded
        ? `${assessmentSummary.open} open · ${assessmentSummary.marked} marked`
        : 'Tests, CBT & results',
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
        : coverage && coverage.planned > 0
          ? `${coverage.delivered}/${coverage.planned} taught`
          : 'Open course plan',
      progress: coverage && coverage.planned > 0
        ? Math.round((coverage.delivered / coverage.planned) * 100)
        : null,
      attention: teachingAttention.missingContent,
      attentionLabel: 'Teaching sessions still missing learning items',
      tone: 'text-cyan-600 dark:text-cyan-400',
    },
    {
      id: 'communication' as const,
      title: 'Attendance',
      desc: 'Roll call, sessions & parent updates',
      icon: ClipboardDocumentCheckIcon,
      stat: `${sessions.length} session${sessions.length === 1 ? '' : 's'}`,
      progress: null as number | null,
      attention: 0,
      attentionLabel: '',
      tone: 'text-emerald-700 dark:text-emerald-400',
    },
  ];
  const selectedOperation = operationCards.find(card => card.id === activeOperation) ?? operationCards[0];

  // Records follow the work mode instead of forming a second, competing navigation.
  // "Class record" (details + session history) is reachable from every mode; the rest
  // only appear where they are the work in hand.
  const recordTabs = [
    { id: 'assignments', label: assessmentCopy?.workLabel ?? 'Assessment work', icon: ClipboardDocumentListIcon, count: items.assignments.length + items.cbt.length, modes: ['assessment'] },
    { id: 'gradebook', label: 'Gradebook', icon: ChartBarIcon, count: undefined, modes: ['assessment'], staffOnly: true },
    { id: 'sessions', label: 'Sessions', icon: CalendarIcon, count: sessions.length, modes: ['communication'] },
    { id: 'overview', label: 'Class record', icon: UserGroupIcon, count: undefined, modes: ['roster'] },
  ].filter(tab => (!tab.staffOnly || isStaff) && tab.modes.includes(activeOperation));
  const pendingIncomingTransfers = transferRequests.filter((request: any) => request.status === 'pending' && (profile?.role === 'admin' || request.from_teacher_id === profile?.id));
  const pendingOutgoingTransfers = profile?.role === 'admin' ? [] : transferRequests.filter((request: any) => request.status === 'pending' && request.requested_by === profile?.id);
  return (
    <div className="min-w-0 w-full max-w-full overflow-x-clip text-foreground">
      <div className={`space-y-4 sm:space-y-6 ${MOBILE_PAGE_BOTTOM}`}>

        {/* ── Class Identity & Workspace Header Card ───────────────────────────── */}
        <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
          {/* Tier 1: Breadcrumb, Status, Title, Metadata & Primary Utilities */}
          <div className="px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Link
                  href="/dashboard/classes"
                  className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-background px-2.5 py-1 text-[11px] font-bold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <ArrowLeftIcon className="h-3.5 w-3.5" />
                  Classes
                </Link>
                <span className="rounded-full bg-brand-red-accent px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                  {pathwayLabel}
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${cls.status === 'active'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : cls.status === 'scheduled'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                    : 'border-border bg-background text-muted-foreground'
                  }`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${cls.status === 'active' ? 'bg-emerald-500' : cls.status === 'scheduled' ? 'bg-amber-500' : 'bg-muted-foreground'
                    }`} />
                  {cls.status}
                </span>
              </div>

              {canView && isStaff && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {profile?.role !== 'school' && (
                    <Link
                      href={learnerReportHref('write', {
                        classId: id,
                        schoolId: cls?.school_id ?? undefined,
                        courseId: cls?.current_course_id ?? undefined,
                        term: cls?.academic_terms?.term_label ?? liveSessionBoundary.termLabel,
                        period: cls?.academic_terms?.academic_year ?? liveSessionBoundary.periodLabel,
                        from: 'class',
                      })}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-800"
                    >
                      <PencilSquareIconOutline className="h-3.5 w-3.5" />
                      Write Reports
                    </Link>
                  )}
                  <Link
                    href={`/dashboard/attendance?class_id=${id}`}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground transition-colors hover:border-primary/40 hover:bg-muted"
                  >
                    <ClipboardDocumentCheckIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Attendance
                  </Link>
                  <details className="relative">
                    <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground transition-colors hover:bg-muted marker:content-none">
                      <span>Tools</span>
                      <ChevronDownIcon className="h-3.5 w-3.5 text-muted-foreground" />
                    </summary>
                    <div className="absolute right-0 z-40 mt-1.5 w-48 rounded-xl border border-border bg-card p-1.5 shadow-xl space-y-1">
                      <Link
                        href={learnerReportHref('publish', {
                          classId: id,
                          schoolId: cls?.school_id ?? undefined,
                          courseId: cls?.current_course_id ?? undefined,
                        })}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-foreground hover:bg-muted"
                      >
                        <ChartBarIcon className="h-3.5 w-3.5 text-primary" />
                        Get &amp; Print Results
                      </Link>
                      <Link
                        href={`/dashboard/classes/${id}/cards`}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-foreground hover:bg-muted"
                      >
                        <PrinterIcon className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        ID &amp; Login Cards
                      </Link>
                      <Link
                        href={`/dashboard/classes/${id}/edit`}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-foreground hover:bg-muted"
                      >
                        <PencilIcon className="h-3.5 w-3.5 text-muted-foreground" />
                        Class Setup
                      </Link>
                    </div>
                  </details>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <h1 className="break-words text-xl sm:text-2xl font-black tracking-tight text-foreground leading-snug">
                  {cls.name}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground/90">
                    <BookOpenIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                    {cls.programs?.name ?? 'No programme'}
                  </span>
                  <span className="text-border" aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    {termLabel}
                  </span>
                  <span className="text-border" aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <UserGroupIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    {cls.portal_users?.full_name ?? 'Teacher not assigned'}
                  </span>
                </div>
              </div>

              {isClosedClass(cls) && (
                <p className="rounded-xl border border-border bg-muted px-3 py-2 text-sm">
                  This class is closed. Its past lists are kept: open Student list and choose the term.
                </p>
              )}

              {canView && isStaff && !isClosedClass(cls) && (() => {
                const unconfirmedCnt = studentRecordsLoaded
                  ? currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length
                  : (typeof cls?.unconfirmed_students === 'number' ? cls.unconfirmed_students : 0);
                const confirmedCnt = studentRecordsLoaded
                  ? Math.max(0, currentTermStudents.length - unconfirmedCnt)
                  : (typeof cls?.confirmed_students === 'number' ? cls.confirmed_students : 0);
                return (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold shrink-0">
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-800 dark:text-emerald-300 tabular-nums">
                      {confirmedCnt} confirmed
                    </span>
                    {unconfirmedCnt > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          selectOperation('roster');
                          setRosterOpen(true);
                          setRosterFilter('prior_session');
                          setShowSessionConfirm(false);
                          setTimeout(() => {
                            document.getElementById('class-roster-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 80);
                        }}
                        className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 transition-colors tabular-nums"
                      >
                        {unconfirmedCnt} returning — set up session →
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        {cls?.max_students > 0 && currentTermStudents.filter((s: any) => s.session_status !== 'carryover_unconfirmed').length >= cls?.max_students && (
          <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-semibold leading-snug text-rose-600 dark:text-rose-400">
            Class capacity has been reached. Move students to another class or increase capacity before adding more.
          </div>
        )}

        {/* ── Single Unified Class Workspace (1 clean 4-tab bar on mobile & desktop, full-width content) ── */}
        <div className="rounded-3xl border border-border bg-card shadow-sm overflow-hidden">

          {/* Unified 2x2 mobile / 4-col desktop workspace grid — ALL 4 tabs visible at once, zero horizontal swiping */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 border-b border-border bg-muted/20 p-2.5 sm:p-3" role="tablist" aria-label="Class work modes">
            {operationCards.map((card) => {
              const active = activeOperation === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectOperation(card.id)}
                  className={`rounded-2xl border p-2.5 sm:p-3 text-left transition-all touch-manipulation ${active
                    ? 'border-primary bg-card shadow-sm ring-1 ring-primary/30'
                    : 'border-border/70 bg-card/60 hover:border-border hover:bg-card'
                    }`}
                >
                  <div className="flex items-center gap-2 sm:gap-2.5">
                    <div className={`flex h-8 w-8 sm:h-9 sm:w-9 flex-shrink-0 items-center justify-center rounded-xl border ${active ? 'border-primary/40 bg-primary/10' : 'border-border bg-background'}`}>
                      <card.icon className={`h-4 w-4 ${card.tone}`} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs sm:text-sm font-black text-foreground truncate">{card.title}</p>
                        {card.attention > 0 && (
                          <span
                            title={card.attentionLabel}
                            className="shrink-0 rounded-full bg-rose-700 px-1.5 py-0.5 text-[9px] font-black leading-none text-white"
                          >
                            {card.attention}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[10px] sm:text-[11px] font-semibold text-muted-foreground mt-0.5">{card.stat}</p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="min-w-0">

            <div
              id={`class-operation-${activeOperation}`}
              className="min-h-0 min-w-0 scroll-mt-20 p-2 sm:min-h-[320px] sm:p-5 md:p-6"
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
                    className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-current/30 bg-background px-3 py-1.5 text-[10px] font-black uppercase tracking-wider"
                  >
                    <ArrowPathIcon className="h-3.5 w-3.5" /> Retry
                  </button>
                </div>
              )}

              {activeOperation === 'roster' && (
                <div className="min-w-0 space-y-3 sm:space-y-4 sm:rounded-2xl sm:border sm:border-border sm:bg-background sm:p-4">
                  {(pendingIncomingTransfers.length > 0 || pendingOutgoingTransfers.length > 0) && (
                    <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-3 sm:p-4">
                      <div>
                        <h3 className="text-sm font-black text-foreground">Student transfer requests</h3>
                        <p className="text-xs text-muted-foreground">Moves happen only after the current owning teacher approves.</p>
                      </div>
                      {pendingIncomingTransfers.map((request: any) => (
                        <div key={request.id} className="rounded-xl border border-amber-500/20 bg-background p-3">
                          <p className="break-words text-sm font-bold text-foreground">{request.student?.full_name}</p>
                          <p className="mt-1 break-words text-xs text-muted-foreground">{request.requester?.full_name} requests transfer from <strong>{request.from_class?.name}</strong> to <strong>{request.to_class?.name}</strong>.</p>
                          <p className="mt-2 break-words rounded-lg bg-muted px-2 py-1.5 text-xs text-foreground">“{request.reason}”</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" disabled={transferBusy === request.id} onClick={() => decideTransfer(request.id, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-black text-white disabled:opacity-50">Approve & Move</button>
                            <button type="button" disabled={transferBusy === request.id} onClick={() => { setDeclineCandidate(request); setDeclineNote(''); }} className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-black text-rose-700 dark:text-rose-300 disabled:opacity-50">Decline</button>
                          </div>
                        </div>
                      ))}
                      {pendingOutgoingTransfers.map((request: any) => (
                        <div key={request.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-bold text-foreground">{request.student?.full_name}</p>
                            <p className="break-words text-xs text-muted-foreground">Awaiting {request.from_teacher?.full_name} · {request.from_class?.name} → {request.to_class?.name}</p>
                          </div>
                          <span className="w-fit flex-shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[9px] font-black uppercase text-amber-700 dark:text-amber-300">Pending</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex flex-col gap-3">
                      <button
                        type="button"
                        onClick={() => setRosterOpen(open => !open)}
                        aria-expanded={rosterOpen}
                        className="flex w-full min-w-0 items-start gap-2 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-black text-foreground">Class Roster</h3>
                          <p className="mt-0.5 break-words text-xs text-muted-foreground">
                            <span className="font-bold text-foreground">{confirmedCurrentStudents.length} confirmed</span> ({currentSessionLabel})
                            {unconfirmedCarryoverStudents.length > 0 ? (
                              <span className="text-amber-600 dark:text-amber-400"> · {unconfirmedCarryoverStudents.length} returning from last session</span>
                            ) : ''}
                            {inactiveTermStudents.length ? ` · ${inactiveTermStudents.length} withdrawn` : ''}
                            {offBandCount ? <span className="text-amber-600 dark:text-amber-400"> · {offBandCount} off-band</span> : ''}
                            {classWorkTotal > 0 && (
                              <span> · {classWorkTotal} task{classWorkTotal === 1 ? '' : 's'} set</span>
                            )}
                          </p>
                        </div>
                        <ChevronDownIcon className={`mt-1 h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform ${rosterOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {isStaff && (() => {
                        const unconfirmedCnt = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length;
                        const pastTerms = termHistoryList.filter((t) => !t.is_current);
                        const viewingLockedTerm = Boolean(selectedHistoryTermId);
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            {pastTerms.length > 0 && (
                              <select
                                aria-label="View class roster by term"
                                value={selectedHistoryTermId}
                                onChange={(e) => void handleSelectHistoryTerm(e.target.value)}
                                className="min-h-10 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                              >
                                <option value="">Current Term (Live)</option>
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
                                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-black text-white transition-colors shadow-sm touch-manipulation"
                              >
                                <UserPlusIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>Add learners</span>
                              </button>
                            )}
                            {isStaff && (
                              <button
                                type="button"
                                onClick={() => setListMakerOpen(true)}
                                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground hover:border-primary/50"
                              >
                                <PrinterIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                                <span>Print a list</span>
                              </button>
                            )}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setShowRosterActions(v => !v)}
                                aria-expanded={showRosterActions}
                                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors hover:border-primary/50"
                              >
                                More
                            <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${showRosterActions ? 'rotate-180' : ''}`} />
                              </button>
                              {showRosterActions && (
                                <>
                                  <div
                                    className="fixed inset-0 z-[190] bg-black/55 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none"
                                    onClick={() => setShowRosterActions(false)}
                                  />
                                  <div className="fixed inset-x-3 bottom-[calc(var(--app-bottom-nav-height,64px)+0.75rem)] z-[200] max-h-[72dvh] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-2 shadow-2xl space-y-1 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-64 sm:max-h-[70vh] sm:rounded-xl sm:p-1.5 sm:space-y-0.5">
                                    <div className="flex items-center justify-between border-b border-border px-3 py-2 sm:hidden">
                                      <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">More</span>
                                      <button
                                        type="button"
                                        onClick={() => setShowRosterActions(false)}
                                        className="rounded-lg px-2 py-1 text-xs font-black text-muted-foreground hover:bg-muted hover:text-foreground"
                                      >
                                        Close
                                      </button>
                                    </div>
                                {!viewingLockedTerm && (
                                  <>
                                <p className="px-3 pt-2 text-xs font-bold text-muted-foreground">Class list</p>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); if (showSessionConfirm) setShowSessionConfirm(false); else openSessionConfirm(); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-primary" />
                                  {showSessionConfirm ? 'Close the class check' : 'Check names and grades'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); setRosterOpen(true); document.getElementById('class-promotion-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <AcademicCapIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Move up to the next class
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); setPassAroundOpen(true); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <UserPlusIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Last term, bring back, pass around
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); setShowRegisterModal(true); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <UserPlusIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Register with full details
                                </button>
                                <Link href={`/dashboard/classes/transfer?from=${id}`} onClick={() => setShowRosterActions(false)} className={ROSTER_MENU_ITEM}>
                                  <ArrowsRightLeftIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Move to another class
                                </Link>
                                <Link href={`/dashboard/classes/transfer-requests?class=${id}`} onClick={() => setShowRosterActions(false)} className={ROSTER_MENU_ITEM}>
                                  <ArrowsRightLeftIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Requests between teachers
                                </Link>
                                  </>
                                )}
                                <p className="px-3 pt-2 text-xs font-bold text-muted-foreground">Logins and printing</p>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); setRosterOpen(true); if (showCredSheet) setShowCredSheet(false); else openCredSheet(); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <PrinterIcon className="h-4 w-4 shrink-0 text-primary" />
                                  {showCredSheet ? 'Hide logins' : 'See logins'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); handleExportLogins(); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <CloudArrowDownIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Save logins as PDF
                                </button>
                                <Link href={`/dashboard/classes/${id}/cards`} onClick={() => setShowRosterActions(false)} className={ROSTER_MENU_ITEM}>
                                  <PrinterIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Student cards
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => { setShowRosterActions(false); printBlankClassMarkSheet({
                                          students: confirmedCurrentStudents.length > 0 ? confirmedCurrentStudents : currentTermStudents,
                                          className: cls?.name,
                                          courseName: cls?.programs?.name,
                                          schoolName: cls?.schools?.name,
                                          schoolLogoUrl: cls?.schools?.logo_url,
                                          term: cls?.academic_terms?.term_label,
                                          academicYear: cls?.academic_terms?.academic_year,
                                          instructorName: cls?.portal_users?.full_name,
                                          scoringMode: assessmentPolicy?.usesHostEvaluation ? 'host_papers' : 'rillcod_weighted',
                                        }); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <ClipboardDocumentListIcon className="h-4 w-4 shrink-0 text-primary" />
                                  Empty mark sheet
                                </button>
                                {!viewingLockedTerm && currentTermStudents.length > 0 && (
                                  <div className="mt-1 border-t border-border pt-1">
                                <button
                                  type="button"
                                  disabled={savingSessionConfirm}
                                  onClick={() => { setShowRosterActions(false); void clearReturningStudentsAfresh(unconfirmedCnt > 0 ? 'unconfirmed_only' : 'all'); }}
                                  className={ROSTER_MENU_ITEM}
                                >
                                  <ArrowPathIcon className="h-4 w-4 shrink-0 text-primary" />
                                  {savingSessionConfirm ? 'Clearing…' : 'Clear the class for a new term'}
                                </button>
                                  </div>
                                )}

                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {addOpen && (
                      <AddLearnersWindow classId={String(id)} className={cls?.name || 'This class'} carry={addCarry.current} onClose={closeAdd} />
                    )}
                    {listMakerOpen && cls && (
                      <ClassListMaker
                        people={selectedHistoryTermId && termSnapshot ? termSnapshot.students.map((s) => ({
                          id: s.id, full_name: s.full_name, grade: s.grade, class_name: cls.name,
                          school_name: cls.schools?.name || cls.school_name || '', result: resultWord(s.report_published, s.has_report && !s.report_published),
                        })) : undefined}
                        classes={[{ id: String(id), name: cls.name, schoolName: cls.schools?.name || cls.school_name || '' }]}
                        initialIds={[String(id)]}
                        session={selectedHistoryTermId && termSnapshot ? `${termSnapshot.term.term_label} ${termSnapshot.term.academic_year}` : currentSessionLabel}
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
                      <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5 sm:p-4 space-y-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-black text-foreground">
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
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-black text-white hover:bg-emerald-800 transition-colors"
                                >
                                  ⬆ Promote All (+1)
                                </button>
                                <button
                                  type="button"
                                  onClick={demoteAllConfirmGrades}
                                  title="Step each checked student down by -1 grade (e.g. JSS 2 → JSS 1)"
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
                                >
                                  ⬇ Demote (-1)
                                </button>
                                <button
                                  type="button"
                                  onClick={revertConfirmGrades}
                                  title="Revert all unsaved grade & checkbox changes back to current saved values"
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-500/20 transition-colors"
                                >
                                  ↺ Revert
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowSessionConfirm(false)}
                              className="inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                            >
                              Close
                            </button>
                          </div>
                        </div>

                        {/* Existing roster confirmation rows */}
                        {currentTermStudents.length > 0 && (
                          <div className="max-h-72 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
                            <div className="flex items-center justify-between gap-2 bg-muted/40 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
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
                                    <p className="text-[10px] text-muted-foreground">
                                      Was: {s.grade || 'No grade'}
                                      {changed ? (
                                        <span className="ml-1.5 font-black text-emerald-700 dark:text-emerald-300">
                                          → {chosenGrade}
                                        </span>
                                      ) : null}
                                      {!kept && (
                                        <span className="ml-1.5 font-black text-rose-600 dark:text-rose-400">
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
                                      className="min-h-9 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground"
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
                                    <span className="rounded-md bg-rose-500/15 px-2 py-1 text-[10px] font-black uppercase text-rose-700 dark:text-rose-300">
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
                              <p className="font-black text-emerald-800 dark:text-emerald-200">{sessionConfirmNotice.summary}</p>
                              {lastSavedGradeSnapshot && lastSavedGradeSnapshot.length > 0 && (
                                <button
                                  type="button"
                                  disabled={savingSessionConfirm}
                                  onClick={() => void undoLastSessionConfirmSave()}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-background px-2.5 py-1 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
                                >
                                  ↺ Undo Last Save ({lastSavedGradeSnapshot.length})
                                </button>
                              )}
                            </div>
                            {sessionConfirmNotice.errors.length > 0 && (
                              <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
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
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-50"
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
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/10 border border-primary/25 text-[10px] font-black uppercase tracking-wider text-primary">
                                Finished term
                              </span>
                              <span className="text-sm font-black text-foreground">
                                {termSnapshot?.term.term_label || 'Past Term'} {termSnapshot?.term.academic_year || ''}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1">
                              Who was in this class that term. Moving students, renaming or deleting the class later does not change it.
                            </p>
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
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground hover:opacity-90 transition-opacity"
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
                                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total in Term</p>
                                <p className="text-base font-black text-foreground tabular-nums">{termSnapshot.counts.total}</p>
                              </div>
                              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Active / Completed</p>
                                <p className="text-base font-black text-emerald-700 dark:text-emerald-300 tabular-nums">{termSnapshot.counts.active}</p>
                              </div>
                              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">Left / Withdrawn</p>
                                <p className="text-base font-black text-amber-800 dark:text-amber-200 tabular-nums">{termSnapshot.counts.withdrawn}</p>
                              </div>
                              <div className="rounded-xl border border-primary/25 bg-primary/10 px-3 py-2">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-primary">Reports Recorded</p>
                                <p className="text-base font-black text-primary tabular-nums">{termSnapshot.counts.withReports}</p>
                              </div>
                            </div>
                            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                              {termSnapshot.students.map((s, idx) => (
                                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-background/60 text-xs">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="text-[10px] font-mono font-bold text-muted-foreground w-5">{idx + 1}.</span>
                                    <div className="min-w-0">
                                      <p className="font-bold text-foreground truncate">{s.full_name}</p>
                                      <p className="text-[10px] text-muted-foreground">
                                        {s.class_then || s.grade || cls?.name || 'Learner'}
                                        {s.overall_score != null ? ` · Score: ${s.overall_score}%${s.overall_grade ? ` (${s.overall_grade})` : ''}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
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
                                        className="px-2 py-0.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-[10px] font-bold hover:bg-primary/20"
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
                          {isStaff && (unconfirmedReturning.length > 0 || lastClearedReturningIds.length > 0 || Boolean(sessionConfirmNotice && !showSessionConfirm) || (confirmedCount === 0 && comingUp > 0)) && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] px-3 py-2.5">
                              <div className="min-w-0 flex-1">
                                {sessionConfirmNotice && !showSessionConfirm ? (
                                  <p className="text-xs font-black text-emerald-800 dark:text-emerald-200 leading-snug">
                                    ✓ {sessionConfirmNotice.summary}
                                  </p>
                                ) : unconfirmedReturning.length > 0 ? (
                                  <p className="text-xs font-black text-foreground leading-snug">
                                    {unconfirmedReturning.length} returning student{unconfirmedReturning.length === 1 ? '' : 's'} from last term
                                    <span className="font-semibold text-muted-foreground"> . Keep them, or start fresh?</span>
                                  </p>
                                ) : lastClearedReturningIds.length > 0 ? (
                                  <p className="text-xs font-black text-emerald-800 dark:text-emerald-200 leading-snug">
                                    ✓ Fresh class ready ({currentSessionLabel}) . Press Add learners to fill it.
                                  </p>
                                ) : (
                                  <p className="text-xs font-black text-foreground leading-snug">
                                    {comingUp} learner{comingUp === 1 ? '' : 's'} can come up into {cls?.name || 'this class'}.
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {unconfirmedReturning.length > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={savingSessionConfirm}
                                      onClick={() => void clearReturningStudentsAfresh()}
                                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-3 py-1.5 text-[11px] font-black text-white shadow-sm transition-colors disabled:opacity-50 touch-manipulation"
                                    >
                                      <span>{savingSessionConfirm ? 'Clearing…' : 'Clear and start fresh'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingSessionConfirm}
                                      onClick={() => void confirmAllReturningNow(false)}
                                      className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-black text-white transition-colors disabled:opacity-50 touch-manipulation"
                                    >
                                      <span>Keep all ({unconfirmedReturning.length})</span>
                                    </button>
                                  </>
                                )}
                                {unconfirmedReturning.length === 0 && confirmedCount === 0 && comingUp > 0 && !sessionConfirmNotice && (
                                  <button type="button" onClick={() => openAdd()} className="inline-flex min-h-10 items-center text-sm font-bold text-primary hover:underline">
                                    See who
                                  </button>
                                )}
                                {lastClearedReturningIds.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={savingSessionConfirm}
                                    onClick={() => void undoLastClearReturning()}
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted disabled:opacity-50 touch-manipulation"
                                  >
                                    Undo Clear ({lastClearedReturningIds.length})
                                  </button>
                                )}
                                {sessionConfirmNotice && !showSessionConfirm && (
                                  <button
                                    type="button"
                                    aria-label="Dismiss notice"
                                    onClick={() => setSessionConfirmNotice(null)}
                                    className="px-1.5 text-sm font-black text-muted-foreground hover:text-foreground"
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
                                    ? 'Find a learner in this class'
                                    : 'Search name, grade, email…'
                                }
                                className="min-h-11 w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-9 text-sm text-foreground outline-none focus:border-primary/50"
                              />
                              {rosterSearch && (
                                <button
                                  type="button"
                                  aria-label="Clear search"
                                  onClick={() => setRosterSearch('')}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs font-black text-muted-foreground hover:bg-muted hover:text-foreground"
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
                              <option value="attention">Sort: Needs Report First</option>
                              <option value="name_asc">Sort: Name A–Z</option>
                              <option value="name_desc">Sort: Name Z–A</option>
                              <option value="grade">Sort: Grade</option>
                            </select>
                          </div>
                          {(() => {
                            const unconfirmedCnt = currentTermStudents.filter((s: any) => s.session_status === 'carryover_unconfirmed').length;
                            const basicChips: Array<{ id: typeof rosterFilter; label: string }> = [
                              {
                                id: 'current_session',
                                label: `Current Session (${currentTermStudents.length - unconfirmedCnt})`,
                              },
                              ...(unconfirmedCnt > 0
                                ? [
                                  {
                                    id: 'prior_session' as typeof rosterFilter,
                                    label: `Returning (${unconfirmedCnt})`,
                                  },
                                ]
                                : []),
                              ...(offBandCount > 0 ? [{ id: 'off_band' as typeof rosterFilter, label: `Different grade (${offBandCount})` }] : []),
                              { id: 'active', label: `All Active (${currentTermStudents.length})` },
                              ...(reportIndicatorEnabled && needsReportCount > 0
                                ? [{ id: 'needs_report' as typeof rosterFilter, label: `Needs Report (${needsReportCount})` }]
                                : []),
                              ...(inactiveTermStudents.length > 0 ? [{ id: 'withdrawn' as typeof rosterFilter, label: `Past / Archived (${inactiveTermStudents.length})` }] : []),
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
                                    className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-black transition-colors ${rosterFilter === chip.id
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
                                <p className="text-sm font-black text-amber-800 dark:text-amber-200">
                                  No students confirmed for {currentSessionLabel} yet · {unconfirmedCarryoverStudents.length} student{unconfirmedCarryoverStudents.length === 1 ? '' : 's'} from last term
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  These {unconfirmedCarryoverStudents.length} learners are from last term and just need to be confirmed or promoted for {currentSessionLabel}.
                                </p>
                              </div>
                              {isStaff && (
                                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setRosterFilter('prior_session')}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card hover:border-primary/40 px-3.5 py-2 text-xs font-bold text-foreground transition-colors"
                                  >
                                    View Returning Students ({unconfirmedCarryoverStudents.length})
                                  </button>
                                </div>
                              )}
                            </>
                          ) : !rosterSearch.trim() && rosterFilter === 'current_session' && confirmedCurrentStudents.length === 0 && unconfirmedCarryoverStudents.length === 0 ? (
                            <div className="mx-auto max-w-md space-y-2.5 py-2">
                              <p className="text-sm font-black text-foreground">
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
                                <button type="button" onClick={() => { setRosterFilter('all'); setShowWithdrawnList(true); }} className="inline-flex min-h-10 items-center font-bold text-primary hover:underline">Show them</button>
                              )}
                              {isStaff && !nameIsHere && rosterSearch.trim().length >= 2 && (
                                <button type="button" onClick={() => openAdd(rosterSearch.trim())} className="inline-flex min-h-10 items-center font-bold text-primary hover:underline">Add them</button>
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
                                <label className="flex cursor-pointer select-none items-center gap-2 text-[11px] font-black uppercase tracking-wide text-muted-foreground">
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
                                  className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
                                >
                                  {expandedStudentIds.size >= visibleCurrent.length ? 'Collapse all' : 'Expand all'}
                                </button>
                                {isStaff && checkedEnrollIds.size > 0 && destinationClasses.length > 0 && (
                                  <select
                                    aria-label="Move selected students to another class"
                                    value=""
                                    disabled={movingStudent === 'bulk'}
                                    onChange={(e) => void bulkMoveSelectedToClass(e.target.value)}
                                    className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-primary outline-none transition-colors hover:border-primary disabled:opacity-50"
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
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-700 transition-colors hover:bg-indigo-600 hover:text-white disabled:opacity-50 dark:text-indigo-300"
                                  >
                                    {resettingPasswords === 'bulk' ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : null}
                                    Reset Passwords ({checkedEnrollIds.size})
                                  </button>
                                )}
                                {canView && checkedEnrollIds.size > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={bulkRemoving}
                                      onClick={bulkUnenrol}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-700/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest text-rose-600 transition-colors hover:bg-rose-600 hover:text-white disabled:opacity-50 dark:text-rose-400"
                                    >
                                      {bulkRemoving ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <TrashIcon className="h-3.5 w-3.5" />}
                                      Withdraw {checkedEnrollIds.size}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCheckedEnrollIds(new Set())}
                                      className="rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold text-muted-foreground hover:text-foreground"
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
                          <div className="grid gap-2 md:max-h-[min(70vh,40rem)] md:overflow-y-auto md:overflow-x-hidden md:overscroll-contain md:pr-1">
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
                                        <p className="text-[10px] text-muted-foreground">Grade and section are independent. Save updates the portal, records &amp; login.</p>
                                      </div>
                                      <div className="grid grid-cols-2 gap-2 sm:flex">
                                        <button type="button" onClick={() => setEditingStudentId(null)} disabled={savingIdentity} className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-black text-muted-foreground">Cancel</button>
                                        <button type="button" onClick={() => saveIdentity(student.id)} disabled={savingIdentity} className="rounded-lg bg-primary px-3 py-2 text-xs font-black text-primary-foreground disabled:opacity-50">{savingIdentity ? 'Saving…' : 'Save'}</button>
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
                                    className="flex min-w-0 cursor-pointer items-start gap-2.5 p-3"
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
                                        className="mt-3 h-4 w-4 flex-shrink-0 cursor-pointer accent-primary"
                                      />
                                    )}
                                    <div className="relative flex-shrink-0">
                                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-xs font-black text-primary">
                                        {(student.full_name ?? '?')[0].toUpperCase()}
                                      </div>
                                      {reportIndicatorEnabled && (
                                        <span
                                          title={student.has_published_report ? 'Progress report published this term' : student.has_draft_report ? 'Report drafted, not published — needs attention' : 'No report this term — needs attention'}
                                          className={`absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-card ${student.has_published_report ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                        />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="break-words text-sm font-bold text-foreground">{student.full_name}</span>
                                        {isStaff ? (
                                          <GradeSelect name={student.full_name} value={student.grade || ''} first={classGrades} disabled={savingGradeId === student.id} onChange={(g) => void changeGrade(student, g)} />
                                        ) : student.grade ? (
                                          <span className="text-[10px] font-black uppercase tracking-wide text-muted-foreground">{student.grade}</span>
                                        ) : null}
                                        {reportIndicatorEnabled && (() => {
                                          const label = student.has_published_report ? '✓ Report' : student.has_draft_report ? 'Draft only' : 'Needs report';
                                          const sessionLabel = [student.report_term, student.report_period].filter(Boolean).join(' · ') || 'this term';
                                          const title = student.has_published_report
                                            ? `Progress report published for ${sessionLabel}`
                                            : student.has_draft_report
                                              ? `Report drafted but NOT published for ${sessionLabel} — needs attention`
                                              : `No ${sessionLabel} progress report yet — needs attention`;
                                          const reportBadgeClass = `inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${student.has_published_report ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`;
                                          return isStaff ? (
                                            <Link href={learnerReportHref('write', {
                                              studentId: student.id,
                                              classId: id,
                                              term: student.report_term,
                                              period: student.report_period,
                                            })} title={`${title} — click to open Write`} className={`${reportBadgeClass} hover:brightness-125`} onClick={(e) => e.stopPropagation()}>
                                              {label}
                                            </Link>
                                          ) : (
                                            <span title={title} className={reportBadgeClass}>{label}</span>
                                          );
                                        })()}
                                        {offBand && (
                                          <span title={`Grade "${studentGrade(student)}" is outside this class band (${classBand?.label}). Move to the matching class.`} className="inline-flex items-center rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-600 dark:text-amber-400">
                                            Off-band
                                          </span>
                                        )}
                                      </div>
                                      {/* Work signal stays on the collapsed row — the whole point of the roster
                                    is seeing who is behind without opening anything. */}
                                      {workTotal > 0 ? (
                                        <div className="mt-1 flex items-center gap-2">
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
                                          <span className="truncate text-[11px] text-muted-foreground">
                                            {workDone}/{workTotal} done
                                            {average !== null && <span className="ml-1.5 font-bold text-foreground">{average}% avg</span>}
                                          </span>
                                        </div>
                                      ) : (
                                        <p className="mt-0.5 break-all text-xs text-muted-foreground">{student.email}</p>
                                      )}
                                    </div>
                                    <div className="mt-1 flex items-center gap-1.5 flex-shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); toggleStudentExpanded(student.id); }}
                                        aria-expanded={expanded}
                                        aria-label={expanded ? `Hide details for ${student.full_name}` : `Show details for ${student.full_name}`}
                                        className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                      >
                                        <ChevronDownIcon className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                      </button>
                                    </div>
                                  </div>
                                  {expanded && (
                                    <div className="border-t border-border/60 px-3 pb-3 pt-3">
                                      <p className="break-all text-xs text-muted-foreground">{student.email || 'No email on file'}</p>
                                      <div className="mt-2 grid grid-cols-3 gap-2">
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-black text-foreground">{workDone}<span className="text-[10px] text-muted-foreground">/{workTotal}</span></p>
                                          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Work done</p>
                                        </div>
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-black text-foreground">{average !== null ? `${average}%` : '—'}</p>
                                          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Average</p>
                                        </div>
                                        <div className="rounded-lg border border-border bg-background px-2 py-1.5">
                                          <p className="text-sm font-black text-foreground">{Math.max(0, workTotal - workDone)}</p>
                                          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Outstanding</p>
                                        </div>
                                      </div>
                                      {/* Task-by-task: which piece of class work is done, scored or missing.
                                    Built from the submissions/sessions already in state — no extra reads. */}
                                      {workTotal > 0 && (
                                        <div className="mt-2 space-y-1">
                                          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Class work</p>
                                          {items.assignments.map((a: any) => {
                                            const sub = items.submissions.find((s: any) => s.assignment_id === a.id && (s.portal_user_id === student.id || s.user_id === student.id));
                                            const score = sub?.grade ?? null;
                                            return (
                                              <div key={`a-${a.id}`} className="flex items-center justify-between gap-2 rounded-lg bg-background px-2 py-1.5">
                                                <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">{a.title}</span>
                                                <span className={`flex-shrink-0 text-[10px] font-black uppercase tracking-wide ${!sub ? 'text-rose-600 dark:text-rose-400' : score === null ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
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
                                                <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">{c.title}</span>
                                                <span className={`flex-shrink-0 text-[10px] font-black uppercase tracking-wide ${!sess ? 'text-rose-600 dark:text-rose-400' : score === null ? 'text-cyan-600 dark:text-cyan-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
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
                                    <div className="grid grid-cols-1 gap-2 border-t border-border/60 p-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
                                      <Link
                                        href={learnerReportHref('write', {
                                          studentId: student.id,
                                          classId: id,
                                          schoolId: cls?.school_id ?? undefined,
                                          courseId: searchParams.get('course_id') || cls?.current_course_id,
                                          term: student.report_term,
                                          period: student.report_period,
                                        })}
                                        title={`Open Result Builder for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-white shadow-sm transition-colors"
                                      >
                                        <ClipboardDocumentListIcon className="h-3.5 w-3.5 text-white" />
                                        Write Report
                                      </Link>
                                      <Link
                                        href={learnerReportHref('publish', {
                                          studentId: student.id,
                                          classId: id,
                                          schoolId: cls?.school_id ?? undefined,
                                          courseId: searchParams.get('course_id') || cls?.current_course_id,
                                        })}
                                        title={`View published reports for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-foreground transition-colors hover:border-primary/50"
                                      >
                                        Results
                                      </Link>
                                      <Link
                                        href={`/dashboard/classes/${id}/cards?student=${student.id}`}
                                        title={`Open ID / Access Card for ${student.full_name}`}
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-foreground transition-colors hover:border-primary/50"
                                      >
                                        ID Card
                                      </Link>
                                      <button
                                        type="button"
                                        onClick={() => beginEditIdentity(student)}
                                        title="Edit name / grade"
                                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                                      >
                                        <PencilSquareIconOutline className="h-3.5 w-3.5" />
                                        Edit
                                      </button>
                                      <select
                                        aria-label={`Change grade or section for ${student.full_name}`}
                                        value=""
                                        disabled={movingStudent === student.id}
                                        onChange={(event) => void moveStudentToClass(student, event.target.value)}
                                        className="min-h-11 min-w-0 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black text-foreground outline-none hover:border-primary/50 disabled:opacity-50 sm:col-span-1 lg:min-w-[10rem] lg:flex-1 lg:max-w-[16rem]"
                                      >
                                        <option value="">{movingStudent === student.id ? 'Moving…' : 'Change grade / section'}</option>
                                        {destinationClasses.map((destination: any) => <option key={destination.id} value={destination.id}>{destination.qa_grade_key || 'Grade'} · {destination.name}{destination.academic_terms ? ` · ${destination.academic_terms.term_label} ${destination.academic_terms.academic_year}` : ''}</option>)}
                                      </select>
                                      <Link
                                        href={`/dashboard/classes/transfer?from=${id}&student=${student.id}`}
                                        title="Request a move to a class owned by another teacher"
                                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-foreground transition-colors hover:border-primary/50"
                                      >
                                        Transfer
                                      </Link>
                                      <select
                                        aria-label={`Learning path visibility for ${student.full_name}`}
                                        value={pathStudentModes[student.id] ?? 'inherit'}
                                        onChange={(event) => void saveStudentPathMode(student.id, event.target.value as 'inherit' | 'full' | 'milestone')}
                                        disabled={pathVisibilitySaving === student.id}
                                        title="Optional exception to the class learning-path setting"
                                        className="min-h-11 min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-[11px] font-black text-foreground outline-none hover:border-primary/50 disabled:opacity-50 lg:max-w-[13rem]"
                                      >
                                        <option value="inherit">Path · use class setting</option>
                                        <option value="full">Path · full details</option>
                                        <option value="milestone">Path · milestones only</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => void resetStudentPasswords([student.id])}
                                        disabled={resettingPasswords !== null}
                                        title="Generate a new Rillcod@... auto-password and sync to Credentials Vault"
                                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-indigo-700 dark:text-indigo-300 transition-colors hover:bg-indigo-500/20 disabled:opacity-50"
                                      >
                                        {resettingPasswords === student.id ? 'Resetting…' : 'Auto Password'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => removeStudent(student.id)}
                                        disabled={processingStudent === student.id}
                                        title="Withdraw from this class (keeps class history)"
                                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-amber-600 dark:text-amber-400 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
                                      >
                                        {processingStudent === student.id ? '…' : 'Withdraw'}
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
                                  <p className="text-[11px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-300">
                                    Paused / historical · {visibleInactive.length}
                                  </p>
                                  <p className="mt-0.5 break-words text-[10px] text-muted-foreground">
                                    Keep old results and can be reinstated into this term.
                                  </p>
                                </div>
                                <ChevronDownIcon className={`h-4 w-4 flex-shrink-0 text-amber-600 transition-transform dark:text-amber-400 ${showWithdrawnList || Boolean(rosterQ) || rosterFilter === 'withdrawn' ? 'rotate-180' : ''}`} />
                              </button>
                              {(showWithdrawnList || Boolean(rosterQ) || rosterFilter === 'withdrawn') && (
                                <div className="space-y-2 border-t border-amber-500/20 p-2.5 md:max-h-[min(50vh,26rem)] md:overflow-y-auto md:overscroll-contain">
                                  {isStaff && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-background/80 px-3 py-2">
                                      <label className="flex cursor-pointer select-none items-center gap-2 text-[11px] font-bold text-amber-800 dark:text-amber-200">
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
                                                if (!res.ok) throw new Error('Could not reinstate selected students');
                                                setCheckedWithdrawnIds(new Set());
                                                await fetchData();
                                              } catch (e: any) {
                                                alert(e.message || 'Reinstate failed');
                                              } finally {
                                                setSavingSessionConfirm(false);
                                              }
                                            }}
                                            className="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-700 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-white hover:bg-emerald-800 disabled:opacity-40"
                                          >
                                            {savingSessionConfirm ? 'Reinstating…' : `Reinstate (${checkedWithdrawnIds.size})`}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => bulkHardDelete(false)}
                                            disabled={hardDeleting}
                                            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-600/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-red-700 dark:text-red-300 hover:bg-red-600/20 disabled:opacity-40"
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
                                              <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-black uppercase text-muted-foreground">
                                                {student.grade}
                                              </span>
                                            )}
                                          </div>
                                          <p className="truncate text-[10px] font-semibold text-muted-foreground">
                                            {(student.roster_status ?? 'withdrawn').toString().replace('_', ' ')}
                                            {student.roster_ended_at ? ` · ${new Date(student.roster_ended_at).toLocaleDateString('en-GB')}` : ''}
                                            {student.email ? ` · ${student.email}` : ''}
                                          </p>
                                        </div>
                                        {isStaff && (
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => void assignStudent(student.id)}
                                              disabled={processingStudent === student.id}
                                              className="min-h-9 rounded-lg bg-emerald-700 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-white hover:bg-emerald-800 disabled:opacity-50"
                                            >
                                              {processingStudent === student.id ? '…' : 'Reinstate'}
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

              {/* Compact 1-line bar for sessions & parent broadcast */}
              {activeOperation === 'communication' && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-muted/20 p-3">
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSession({ id: 'new', class_id: id });
                        setSessionForm({ topic: '', session_date: new Date().toISOString().split('T')[0], start_time: '09:00', end_time: '11:00', notes: '' });
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                      New Session
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setShowBroadcastModal(true); loadReachableStudents(); }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-700/10 px-3.5 py-1.5 text-xs font-black text-emerald-700 transition-colors hover:bg-emerald-800 hover:text-white dark:text-emerald-300"
                  >
                    <CloudArrowUpIcon className="h-3.5 w-3.5" />
                    Broadcast to Class
                  </button>
                  <Link
                    href={`/dashboard/attendance?class_id=${id}`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-primary/40"
                  >
                    <ClipboardDocumentCheckIcon className="h-3.5 w-3.5 text-primary" />
                    Take Attendance
                  </Link>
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

              {/* Record strip — only the records that belong to the current mode. */}
              <div className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-border bg-muted/40 p-1.5 no-scrollbar">
                {recordTabs.map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`flex flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-3 text-xs font-black uppercase tracking-wider transition-all duration-300 ${activeTab === tab.id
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

              {activeTab === 'overview' && (
                <div className="space-y-4">
                  {/* The "View Full Curriculum" card stood here and sent teachers out of
                    their own workspace. Teaching mode already links the curriculum for
                    the course actually selected — this one only knew the programme. */}
                  {/* Only the facts the identity bar does not already carry. Teacher and
                    programme were repeated here on every view; they now appear once. */}
                  <div className="rounded-2xl border border-border bg-background p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Class details</h3>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                      {[
                        { term: 'Schedule', value: cls.schedule ?? 'Flexible' },
                        {
                          term: 'Class dates',
                          value: `${cls.start_date ? new Date(cls.start_date).toLocaleDateString() : 'TBD'}${cls.end_date ? ` — ${new Date(cls.end_date).toLocaleDateString()}` : ''}`,
                        },
                        { term: 'Capacity', value: `${currentTermStudents.length} of ${cls.max_students ?? '∞'}` },
                      ].map(row => (
                        <div key={row.term} className="min-w-0">
                          <dt className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{row.term}</dt>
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
                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Recent Sessions</h3>
                        {isStaff && (
                          <button
                            onClick={() => {
                              setEditingSession({ id: 'new', class_id: id });
                              setSessionForm({ topic: '', session_date: new Date().toISOString().split('T')[0], start_time: '09:00', end_time: '11:00', notes: '' });
                            }}
                            className="flex items-center gap-1.5 px-2.5 py-1 bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-full text-primary text-[10px] font-bold transition-all"
                          >
                            <PlusIcon className="w-3 h-3" /> New Session
                          </button>
                        )}
                      </div>
                      {/* Attendance is the header's primary action and the
                        Communication mode button; a third link here made the
                        same destination look like three different places. */}
                    </div>
                    {sessions.length === 0 ? (
                      <div className="p-12 text-center flex flex-col items-center justify-center">
                        <CalendarIcon className="w-8 h-8 text-muted-foreground mb-3" />
                        <p className="text-sm text-muted-foreground">No sessions recorded yet.</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-border">
                        {sessions.map(s => (
                          <div key={s.id} className="px-5 py-4 flex items-center gap-4 hover:bg-muted/50 transition-colors group">
                            <div className="w-9 h-9 bg-primary/10 flex items-center justify-center flex-shrink-0">
                              <CalendarIcon className="w-4 h-4 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">{s.topic ?? 'Untitled Session'}</p>
                              <p className="text-xs text-muted-foreground">
                                {new Date(s.session_date).toLocaleDateString()} · {s.start_time || '—'} – {s.end_time || '—'}
                              </p>
                            </div>
                            {s.notes && <p className="text-xs text-muted-foreground italic max-w-[160px] truncate hidden sm:block">{s.notes}</p>}
                            {isStaff && (
                              <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                <button onClick={() => handleEditSession(s)} className="p-1.5 hover:bg-muted rounded-xl text-muted-foreground hover:text-foreground transition-colors" title="Edit">
                                  <PencilIcon className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => deleteSession(s.id)} className="p-1.5 hover:bg-muted rounded-xl text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 transition-colors" title="Delete">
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
                        <h2 className="text-sm font-black text-foreground">{assessmentCopy?.workLabel ?? 'Assignments & Projects'}</h2>
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-black text-primary">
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
                                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-white shadow-sm"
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
                                            · {gradedCnt}/{aSubs.length} graded
                                          </span>
                                        )}
                                      </p>
                                    </div>
                                  </Link>
                                  <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0 justify-end">
                                    {pendingCnt > 0 && (
                                      <Link
                                        href={itemHref}
                                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-black text-black hover:bg-amber-400 transition-colors"
                                      >
                                        Mark ({pendingCnt})
                                      </Link>
                                    )}
                                    {pendingCnt === 0 && aSubs.length > 0 && (
                                      <Link
                                        href={itemHref}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                                      >
                                        Submissions ({aSubs.length})
                                      </Link>
                                    )}
                                    <Link
                                      href={itemHref}
                                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted"
                                      title="Open or edit"
                                    >
                                      <PencilIcon className="w-3.5 h-3.5 text-primary" /> Open / Edit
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
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-500/20 bg-rose-100 dark:bg-rose-500/10 text-rose-900 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-500/20 text-[11px] font-bold disabled:opacity-40 transition-colors"
                                      >
                                        <TrashIcon className="w-3.5 h-3.5" />
                                        <span className="hidden sm:inline">Delete</span>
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
                        <h2 className="text-sm font-black text-foreground">{assessmentCopy?.cbtLabel ?? 'CBT Assessments'}</h2>
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300">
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
                                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 px-4 py-2 text-xs font-black text-white shadow-sm"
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
                                      <span>{ex.duration_minutes} mins</span>
                                      <span>·</span>
                                      <span>{ex.total_questions} Qs</span>
                                      {exSessions.length > 0 && (
                                        <>
                                          <span>·</span>
                                          <span className="font-semibold text-foreground">{exSessions.length} attempts</span>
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
                                            className="flex-1 text-center rounded-lg px-2.5 py-1.5 text-[11px] bg-amber-700 hover:bg-amber-800 text-white font-black transition-colors"
                                          >
                                            Grade Theory ({exPending}) →
                                          </Link>
                                        );
                                      }
                                      return null;
                                    })()}
                                    <Link href={`/dashboard/cbt/${ex.id}`}
                                      className={`${exPending > 0 ? '' : 'flex-1'} text-center rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors bg-primary/10 hover:bg-primary/20 text-primary`}>
                                      {exPending > 0 ? 'Monitor' : 'Monitor & Results'}
                                    </Link>
                                    <Link href={`/dashboard/cbt/${ex.id}/edit`}
                                      className="rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-[11px] font-bold text-foreground transition-colors">
                                      Edit
                                    </Link>
                                    <Link href={`/dashboard/cbt/${ex.id}?print=1`}
                                      className="rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-[11px] font-bold text-foreground transition-colors">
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
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-500/20 bg-rose-100 dark:bg-rose-500/10 text-rose-900 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-500/20 text-[11px] font-bold disabled:opacity-40 transition-colors"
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
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-4">
                    <div className="flex items-center gap-3">
                      <ChartBarIcon className="w-4 h-4 text-primary" />
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          {assessmentPolicy?.usesHostEvaluation ? 'Learning evidence gradebook' : 'Result evidence gradebook'}
                        </h3>
                        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                          {assessmentPolicy?.usesHostEvaluation
                            ? 'These marks show the Rillcod work taught. Official First Test, Second Test and Examination marks are entered in School results.'
                            : 'Marked class work and CBT feed the Rillcod-managed result after review.'}
                        </p>
                      </div>
                      {isStaff && (
                        <button
                          onClick={() => setManualEntry(!manualEntry)}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${manualEntry ? 'bg-emerald-600 text-white' : 'bg-card shadow-sm text-muted-foreground border border-border hover:bg-muted'}`}
                        >
                          {manualEntry ? <CheckIconOutline className="w-3.5 h-3.5" /> : <PencilSquareIconOutline className="w-3.5 h-3.5" />}
                          {manualEntry ? 'Finish entering marks' : 'Enter marks'}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <Link href={`/dashboard/grades?class_id=${id}`} className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors whitespace-nowrap">
                        Open full gradebook →
                      </Link>
                      <Link href={buildResultsHref({ classId: id, courseId: searchParams.get('course_id') || cls?.current_course_id })} className="text-xs font-bold text-primary hover:text-violet-700 dark:hover:text-violet-300 transition-colors whitespace-nowrap">
                        {assessmentCopy?.resultsAction ?? 'Open results'} →
                      </Link>
                    </div>
                  </div>
                  {matrixError && (
                    <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                      <div>
                        <p className="font-bold">Grade was not saved</p>
                        <p className="mt-0.5 text-xs text-rose-700/80 dark:text-rose-300/80">{matrixError} The recorded grade remains unchanged.</p>
                      </div>
                      <button type="button" onClick={() => setMatrixError(null)} className="shrink-0 font-black" aria-label="Dismiss grade save error">×</button>
                    </div>
                  )}
                  {items.assignments.length === 0 && items.cbt.length === 0 ? (
                    <div className="bg-card shadow-sm border border-border rounded-xl p-12 text-center flex flex-col items-center justify-center">
                      <ChartBarIcon className="w-8 h-8 text-muted-foreground mb-3" />
                      <p className="text-sm text-muted-foreground">No assignments to grade yet.</p>
                    </div>
                  ) : (
                    <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[600px]">
                        <thead>
                          <tr className="border-b border-border bg-muted/30">
                            <th className="px-5 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wider sticky left-0 bg-card z-20">Student</th>
                            {items.assignments.map(a => (
                              <th key={a.id} className="px-4 py-3 text-xs font-bold text-muted-foreground text-center min-w-[120px]">
                                <div className="line-clamp-1 mb-0.5" title={a.title}>{a.title}</div>
                                <div className="text-[10px] text-amber-600/70 dark:text-amber-400/70">{a.max_points ?? '?'} pts</div>
                              </th>
                            ))}
                            {items.cbt.map(c => (
                              <th key={c.id} className="px-4 py-3 text-xs font-bold text-muted-foreground text-center min-w-[120px]">
                                <div className="line-clamp-1 mb-0.5" title={c.title}>{c.title}</div>
                                <div className="text-[10px] text-primary/70">{c.total_questions} Qs</div>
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
                                    onClick={() => {
                                      if (isStaff && !manualEntry) setManualEntry(true);
                                    }}
                                    title={isStaff && !manualEntry ? 'Click to enter marks' : undefined}
                                    className={`px-4 py-4 text-center border-l border-border transition-all relative ${manualEntry ? 'bg-emerald-500/[0.05]' : isStaff ? 'bg-amber-500/[0.01] cursor-pointer hover:bg-emerald-500/[0.04]' : 'bg-amber-500/[0.01]'}`}
                                  >
                                    {manualEntry ? (
                                      <div className="flex flex-col items-center gap-1">
                                        <input
                                          aria-label={`Score for ${enr.full_name} on ${a.title}`}
                                          type="number"
                                          min={0}
                                          max={maxPts}
                                          defaultValue={score ?? ''}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.currentTarget.blur();
                                            }
                                          }}
                                          onBlur={async (e) => {
                                            const input = e.currentTarget;
                                            const val = e.target.value;
                                            if (val === '') {
                                            } else {
                                              const numVal = Number(val);
                                              if (isNaN(numVal) || numVal < 0 || numVal > maxPts) {
                                                alert(`Grade must be a valid number between 0 and ${maxPts}.`);
                                                e.target.value = score !== null ? String(score) : '';
                                                return;
                                              }
                                            }
                                            const numVal = val === '' ? null : Number(val);
                                            const key = `asm-${a.id}-${enr.id}`;
                                            if (numVal === score) return;
                                            if (!sub && numVal === null) return;

                                            setMatrixSaving(p => ({ ...p, [key]: true }));
                                            setMatrixError(null);
                                            try {
                                              if (sub) {
                                                const res = await fetch(`/api/assignment-submissions/${sub.id}`, {
                                                  method: 'PATCH',
                                                  headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify({
                                                    grade: numVal,
                                                    feedback: sub.feedback || null,
                                                    expected_version: sub.version,
                                                  }),
                                                });
                                                if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'The grade service could not save this change.'); }
                                              } else {
                                                const res = await fetch(`/api/assignments/${a.id}/grade`, {
                                                  method: 'POST',
                                                  headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify({ student_id: enr.id, grade: numVal, status: 'graded' }),
                                                });
                                                if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'The grade service could not save this change.'); }
                                              }
                                              await fetchData();
                                            } catch (err) {
                                              input.value = score != null ? String(score) : '';
                                              setMatrixError(err instanceof Error ? err.message : 'The grade service could not save this change.');
                                            } finally {
                                              setMatrixSaving(p => ({ ...p, [key]: false }));
                                            }
                                          }}
                                          className="w-14 h-9 bg-card shadow-sm border border-border rounded-xl text-center text-xs font-black text-foreground focus:border-emerald-500 focus:bg-muted outline-none transition-all"
                                        />
                                        {waec && (
                                          <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${waec.bgColor} ${waec.color}`}>{waec.code}</span>
                                        )}
                                        {matrixSaving[`asm-${a.id}-${enr.id}`] && (
                                          <div className="absolute top-1.5 right-1.5 w-2 h-2 bg-emerald-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
                                        )}
                                      </div>
                                    ) : sub ? (
                                      score !== null ? (
                                        <div className="space-y-1 flex flex-col items-center">
                                          <span className={`text-sm font-black ${waec ? waec.color : 'text-muted-foreground'}`}>
                                            {score}<span className="text-[9px] text-muted-foreground">/{maxPts}</span>
                                          </span>
                                          {waec && (
                                            <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${waec.bgColor} ${waec.color}`}>{waec.code}</span>
                                          )}
                                          <div className="w-12 h-1 bg-card shadow-sm rounded-full overflow-hidden">
                                            <div className={`h-full transition-all duration-1000 ${percentage >= 0.75 ? 'bg-emerald-500' : percentage >= 0.6 ? 'bg-primary' : percentage >= 0.5 ? 'bg-amber-500' : percentage >= 0.4 ? 'bg-primary' : 'bg-rose-500'}`} style={{ width: `${percentage * 100}%` }}></div>
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-[8px] font-black text-primary/60 uppercase tracking-widest bg-primary/10 px-2 py-1 rounded-xl border border-primary/10">Pending</span>
                                      )
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground font-black uppercase tracking-widest">—</span>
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
                                          <span className={`text-sm font-black ${percentage >= 0.7 ? 'text-emerald-600 dark:text-emerald-400' : percentage >= 0.5 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                            {score}
                                          </span>
                                          <div className="w-12 h-1 bg-card shadow-sm rounded-full overflow-hidden mx-auto">
                                            <div className={`h-full transition-all duration-1000 ${percentage >= 0.7 ? 'bg-emerald-500' : percentage >= 0.5 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${percentage * 100}%` }}></div>
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-[8px] font-black text-cyan-600/60 dark:text-cyan-400/60 uppercase tracking-widest bg-cyan-500/10 px-2 py-1 rounded-xl border border-cyan-500/10 animate-pulse">Running</span>
                                      )
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground font-black uppercase tracking-widest">—</span>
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
            <h3 className="font-black text-foreground">Decline transfer request?</h3>
            <p className="mt-2 text-xs text-muted-foreground">{declineCandidate.student?.full_name} will remain in {declineCandidate.from_class?.name}. The requesting teacher will be notified.</p>
            <label className="mt-4 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Reason (optional)</label>
            <textarea autoFocus rows={3} value={declineNote} onChange={(event) => setDeclineNote(event.target.value)} placeholder="Give the other teacher helpful context." className="mt-2 w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-rose-500/50" />
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => setDeclineCandidate(null)} disabled={!!transferBusy} className="flex-1 rounded-xl border border-border px-4 py-2.5 text-xs font-black text-muted-foreground">Keep pending</button>
              <button type="button" onClick={() => decideTransfer(declineCandidate.id, 'decline', declineNote.trim() || null)} disabled={!!transferBusy} className="flex-[2] rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white disabled:opacity-40">{transferBusy ? 'Declining…' : 'Decline request'}</button>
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
      <AddStudentModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={() => {
          setShowRegisterModal(false);
          void refreshRosterSilently();
        }}
        classId={id}
      />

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
                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Topic</label>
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
                  <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Session Date</label>
                  <input
                    type="date"
                    value={sessionForm.session_date}
                    onChange={(e) => setSessionForm({ ...sessionForm, session_date: e.target.value })}
                    className="w-full bg-card shadow-sm border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Start – End Time</label>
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
                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">Notes (optional)</label>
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
    </div>
  );
}

// StarIcon, ArrowRightIcon and XMarkIcon were declared here as inline SVGs and
// never rendered. All three exist in @/lib/icons if they are wanted again.
