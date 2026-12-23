'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  ArrowLeftIcon,
  ArrowsPointingOutIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  CloudArrowDownIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  LockOpenIcon,
  PhoneIcon,
  PlusIcon,
  PrinterIcon,
  ShieldCheckIcon,
  UserGroupIcon,
  XMarkIcon,
} from '@/lib/icons';
import { SINGLE_GRADES, canonicalGrade, parseBandLabel } from '@/lib/classes/naming';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { maskPhone, rankLearners, sureLearner } from '@/lib/students/learner-match';
import { mergeQueues } from '@/lib/classes/intake-queue';
import { openClassIntakeLetterheadPdf } from '@/lib/classes/print-intake-sheet';

export interface IntakeStudentRow {
  id: string;
  full_name: string;
  email?: string | null;
  grade?: string | null;
  parent_phone?: string | null;
  parent_name?: string | null;
  parent_verified?: boolean;
  parent_phone_source?: string | null;
  session_status?: 'confirmed_current' | 'carryover_unconfirmed';
  confirmed_session?: string | null;
  created_at?: string | null;
}

export interface DestinationClassOption {
  id: string;
  name: string;
  qa_grade_key?: string | null;
}

interface ClassIntakeAndSessionPanelProps {
  classId: string;
  className: string;
  schoolName?: string | null;
  classGradeKey?: string | null;
  classGradeBand?: string | null;
  currentSession: string;
  students: IntakeStudentRow[];
  formerStudents?: IntakeStudentRow[];
  destinationClasses: DestinationClassOption[];
  initialTab?: 'intake' | 'hygiene' | 'adopt';
  onClose: () => void;
  onRefresh: () => void | Promise<void>;
}

function gradesForSectionBand(
  classGradeBand?: string | null,
  classGradeKey?: string | null,
  className?: string | null,
): string[] {
  const band =
    parseBandLabel(classGradeBand) ??
    parseBandLabel(classGradeKey) ??
    parseBandLabel(className?.includes('·') ? className.split('·').pop()?.trim() : className);
  if (!band) return [];
  const grades: string[] = [];
  for (let n = band.low; n <= band.high; n += 1) {
    const label = `${band.lvl} ${n}`;
    if ((SINGLE_GRADES as readonly string[]).includes(label)) {
      grades.push(label);
    }
  }
  return grades;
}

export interface DirectoryCandidate {
  id: string;
  full_name: string;
  grade?: string | null;
  class_id?: string | null;
  section_class?: string | null;
  is_active: boolean;
  in_this_class: boolean;
  parent_name?: string | null;
  parent_phone?: string | null;
  parent_verified: boolean;
  consent_signed?: boolean;
}

/** The name should wait for the teacher instead of being saved straight away. */
class KeepForTeacher extends Error {}

type PendingIntakeEntry = {
  localId: string;
  synced?: boolean;
  /** Staff said this is not the learner with the similar name. */
  is_new?: boolean;
  full_name: string;
  grade: string;
  parent_name?: string;
  parent_phone: string;
  matched_student_id: string | null;
  matched_label?: string | null;
  matched_verified?: boolean;
  consent_signed?: boolean;
};

interface IssuedStudentLogin {
  student_id: string;
  full_name: string;
  grade?: string | null;
  email: string;
  password: string | null;
  rc_code: string;
}

interface CheckedInLogEntry {
  key: string;
  student_id?: string | null;
  full_name: string;
  grade: string;
  parent_phone?: string | null;
  email?: string | null;
  password?: string | null;
  rc_code?: string | null;
  is_new: boolean;
  checked_in_at: string;
}

interface PersistedIntakeUiState {
  tab?: 'intake' | 'hygiene' | 'adopt';
  lockGrade?: boolean;
  selectedGrade?: string;
  requirePhone?: boolean;
  instantAccountMode?: boolean;
  issuedLogins?: IssuedStudentLogin[];
  checkedInLog?: CheckedInLogEntry[];
  passAroundAddedCount?: number;
}

interface ParsedBulkLine {
  full_name: string;
  grade: string;
  parent_phone: string;
  matched: DirectoryCandidate | null;
}

function parseSmartBulkLines(
  rawText: string,
  defaultGrade: string,
  directory: DirectoryCandidate[],
): ParsedBulkLine[] {
  const lines = rawText.split(/\r?\n/);
  const seen = new Set<string>();
  const parsed: ParsedBulkLine[] = [];

  for (const raw of lines) {
    let line = raw
      .replace(/^\s*(?:\d+[.)\-:\s]+|[-•*]+\s+)/, '')
      .trim();
    if (!line) continue;

    // Extract phone number (10-14 digits, optionally starting with +)
    let phone = '';
    const phoneMatch = line.match(/(?:\+?234|0)[789]\d[\d\s\-()]{7,12}/) || line.match(/\+?\d[\d\s\-()]{9,14}/);
    if (phoneMatch) {
      const digits = phoneMatch[0].replace(/\D/g, '');
      if (digits.length >= 10) {
        phone = phoneMatch[0].trim();
        line = line.replace(phoneMatch[0], ' ');
      }
    }

    // Extract grade if mentioned on the line (e.g. Basic 1, JSS 2, SS1, Primary 3)
    let grade = defaultGrade;
    const gradeMatch = line.match(/\b((?:basic|primary|pry|jss|js|sss|ss)\s*[1-6])\b/i);
    if (gradeMatch) {
      const canon = canonicalGrade(gradeMatch[1]);
      if (canon) {
        grade = canon;
        line = line.replace(gradeMatch[0], ' ');
      }
    }

    // Clean leftover separators (, ; | - tab)
    const fullName = line
      .replace(/[,;|\t]+/g, ' ')
      .replace(/\s+-\s+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\-\s,]+|[\-\s,]+$/g, '')
      .trim();

    if (fullName.length < 2) continue;
    // Two learners can share a name, so only a repeated line is dropped.
    const dedupeKey = `${fullName.toLowerCase()}|${phone.replace(/\D/g, '')}|${grade}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const match = sureLearner(fullName, directory, phone);

    parsed.push({
      full_name: match ? match.full_name : fullName,
      grade,
      parent_phone: phone || match?.parent_phone || '',
      matched: match,
    });
  }

  return parsed;
}

function findSmartCandidateMatches(
  query: string,
  candidates: DirectoryCandidate[],
  limit = 5,
): DirectoryCandidate[] {
  return rankLearners(query, candidates, { limit }).map((m) => m.learner);
}

function formatWhatsAppDigits(phone?: string | null): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.length === 11 && digits.startsWith('0')) return `234${digits.slice(1)}`;
  if (digits.length === 10 && /^[789]/.test(digits)) return `234${digits}`;
  if (digits.startsWith('234')) return digits;
  return digits;
}

function suggestNextClass(
  className: string,
  classGradeKey: string | null | undefined,
  destinations: DestinationClassOption[],
): string {
  const cur = canonicalGrade(classGradeKey || className);
  if (!cur) return destinations[0]?.id ?? '';
  const idx = (SINGLE_GRADES as readonly string[]).indexOf(cur);
  const nextGrade = idx >= 0 && idx < SINGLE_GRADES.length - 1 ? SINGLE_GRADES[idx + 1] : null;
  if (!nextGrade) return destinations[0]?.id ?? '';
  const exact = destinations.find(
    (c) =>
      canonicalGrade(c.qa_grade_key || c.name) === nextGrade ||
      c.name.toLowerCase().includes(nextGrade.toLowerCase()),
  );
  return exact?.id ?? destinations[0]?.id ?? '';
}

export function ClassIntakeAndSessionPanel({
  classId,
  className,
  schoolName,
  classGradeKey,
  classGradeBand,
  currentSession,
  students,
  formerStudents = [],
  destinationClasses,
  initialTab = 'intake',
  onClose,
  onRefresh,
}: ClassIntakeAndSessionPanelProps) {
  const sectionGrades = useMemo(
    () => gradesForSectionBand(classGradeBand, classGradeKey, className),
    [classGradeBand, classGradeKey, className],
  );
  const isMultiGradeSection = sectionGrades.length > 1;
  const defaultGrade = sectionGrades[0] || canonicalGrade(classGradeKey || className) || SINGLE_GRADES[0];

  const uiStateStorageKey = `rillcod:intake-state:${classId}`;
  const persistedState = useMemo<PersistedIntakeUiState>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(uiStateStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? (parsed as PersistedIntakeUiState) : {};
    } catch {
      return {};
    }
  }, [uiStateStorageKey]);

  const [tab, setTab] = useState<'intake' | 'hygiene' | 'adopt'>(() =>
    persistedState.tab && ['intake', 'hygiene', 'adopt'].includes(persistedState.tab)
      ? persistedState.tab
      : initialTab,
  );
  // Multi-grade sections (e.g. Basic 1-3, JSS 1-3) default to student/teacher grade selection;
  // single-grade classes (e.g. Basic 1) default to Grade Locked. Teacher choice persists across exits!
  const [lockGrade, setLockGrade] = useState<boolean>(() =>
    typeof persistedState.lockGrade === 'boolean'
      ? persistedState.lockGrade
      : (!isMultiGradeSection && Boolean(sectionGrades.length === 1 || canonicalGrade(classGradeKey || className))),
  );
  const [selectedGrade, setSelectedGrade] = useState<string>(() =>
    persistedState.selectedGrade && (SINGLE_GRADES as readonly string[]).includes(persistedState.selectedGrade)
      ? persistedState.selectedGrade
      : defaultGrade,
  );
  // In multi-grade Pass-Around Kiosk (!lockGrade), each student explicitly picks their own grade
  // instead of silently inheriting the previous classmate's grade.
  const [kioskPickedGrade, setKioskPickedGrade] = useState<string>('');
  const [requirePhone, setRequirePhone] = useState<boolean>(() => Boolean(persistedState.requirePhone));
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  // Kid-friendly Pass-Around Mode (full-screen zero-distraction classroom kiosk!)
  const [passAroundMode, setPassAroundMode] = useState(false);
  const [passAroundAddedCount, setPassAroundAddedCount] = useState<number>(() =>
    typeof persistedState.passAroundAddedCount === 'number' ? persistedState.passAroundAddedCount : 0,
  );
  const [lastAddedName, setLastAddedName] = useState<string | null>(null);
  const [kioskCelebration, setKioskCelebration] = useState<string | null>(null);
  const [acknowledgeCandidate, setAcknowledgeCandidate] = useState<DirectoryCandidate | null>(null);
  const [ackPhoneOverride, setAckPhoneOverride] = useState<string>('');
  const [editingAckPhone, setEditingAckPhone] = useState<boolean>(false);
  const [ackGradeOverride, setAckGradeOverride] = useState<string>('');
  const [showKioskState, setShowKioskState] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [issuedLogins, setIssuedLogins] = useState<IssuedStudentLogin[]>(() =>
    Array.isArray(persistedState.issuedLogins) ? persistedState.issuedLogins : [],
  );
  const [checkedInLog, setCheckedInLog] = useState<CheckedInLogEntry[]>(() =>
    Array.isArray(persistedState.checkedInLog) ? persistedState.checkedInLog : [],
  );
  const [kioskNewLogin, setKioskNewLogin] = useState<IssuedStudentLogin | null>(null);
  const [instantAccountMode, setInstantAccountMode] = useState<boolean>(() =>
    typeof persistedState.instantAccountMode === 'boolean' ? persistedState.instantAccountMode : true,
  );
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [portalMounted, setPortalMounted] = useState(false);
  const kioskInputRef = useRef<HTMLInputElement>(null);
  const overlayRootRef = useRef<HTMLDivElement>(null);

  // Persist all teacher settings, issued logins, and session check-in log per class so moving out
  // and returning (or refreshing) never wipes what was selected or captured.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedIntakeUiState = {
        tab,
        lockGrade,
        selectedGrade,
        requirePhone,
        instantAccountMode,
        // This phone goes round the class, so passwords are never written to it.
        issuedLogins: issuedLogins.slice(0, 120).map((c) => ({ ...c, password: null })),
        checkedInLog: checkedInLog.slice(0, 200).map((c) => ({ ...c, password: null })),
        passAroundAddedCount,
      };
      window.localStorage.setItem(uiStateStorageKey, JSON.stringify(payload));
    } catch {
      /* ignore storage quota errors */
    }
  }, [
    uiStateStorageKey,
    tab,
    lockGrade,
    selectedGrade,
    requirePhone,
    instantAccountMode,
    issuedLogins,
    checkedInLog,
    passAroundAddedCount,
  ]);

  const recordCheckedInStudent = (entry: Omit<CheckedInLogEntry, 'key' | 'checked_in_at'>) => {
    const dedupeKey = entry.student_id || entry.full_name.trim().toLowerCase();
    const record: CheckedInLogEntry = {
      ...entry,
      key: dedupeKey,
      checked_in_at: new Date().toISOString(),
    };
    setCheckedInLog((prev) => [record, ...prev.filter((item) => item.key !== dedupeKey)]);
  };

  useEffect(() => {
    setPortalMounted(true);
    // Lock background page scroll and hide global floating chrome while the full-screen
    // intake & pass-around workspace is open so nothing ever covers the Back button or top menu.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.setAttribute('data-live-meeting', '1');
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.removeAttribute('data-live-meeting');
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleSmartFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        const target = overlayRootRef.current || document.documentElement;
        if (target.requestFullscreen) {
          await target.requestFullscreen();
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      /* fallback silently when browser blocks programmatic fullscreen */
    }
  };

  const [pinSetup, setPinSetup] = useState(false);
  const [kioskPin, setKioskPin] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  /** What the teacher is trying to open while learners hold the phone. */
  const [pinAsk, setPinAsk] = useState<'exit' | 'state' | null>(null);
  const kioskPinRef = useRef('');
  kioskPinRef.current = kioskPin;

  const askTeacher = (what: 'exit' | 'state') => {
    if (kioskPin) { setPinDraft(''); setPinAsk(what); return; }
    if (what === 'exit') exitPassAroundMode(); else setShowKioskState(true);
  };
  const checkPin = () => {
    if (pinDraft !== kioskPin) { toast.error('Wrong PIN.'); setPinDraft(''); return; }
    const what = pinAsk;
    setPinAsk(null); setPinDraft('');
    if (what === 'exit') exitPassAroundMode(); else setShowKioskState(true);
  };

  const enterPassAroundMode = () => { setPinDraft(''); setPinSetup(true); };

  const startPassAround = (pin: string) => {
    setPinSetup(false);
    setKioskPin(pin);
    setPinDraft('');
    setPinAsk(null);
    // Respect whatever Instant Logins / Queue First setting the teacher selected!
    setPassAroundMode(true);
    setKioskPickedGrade('');
    setLastAddedName(null);
    // Automatically request true browser fullscreen on user gesture for distraction-free classroom pass-around
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      const target = overlayRootRef.current || document.documentElement;
      target.requestFullscreen?.().catch(() => {});
    }
  };

  const exitPassAroundMode = () => {
    setKioskPin('');
    setPinAsk(null);
    setShowKioskState(false);
    setPassAroundMode(false);
    setKioskCelebration(null);
    setAcknowledgeCandidate(null);
    setKioskNewLogin(null);
    setKioskPickedGrade('');
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const copyTextQuick = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${label}!`);
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const acceptAllSmartMatches = () => {
    let matchedCount = 0;
    setPendingQueue((prev) =>
      prev.map((row) => {
        if (row.matched_student_id) return row;
        const suggestion = row.is_new ? null : sureLearner(row.full_name, directory, row.parent_phone);
        if (!suggestion) return row;
        matchedCount += 1;
        return {
          ...row,
          full_name: suggestion.full_name,
          parent_name: row.parent_name || suggestion.parent_name || undefined,
          parent_phone: row.parent_phone || suggestion.parent_phone || '',
          matched_student_id: suggestion.id,
          matched_label: suggestion.grade || suggestion.section_class || 'Existing',
          matched_verified: suggestion.parent_verified,
          consent_signed: suggestion.consent_signed,
        };
      }),
    );
    if (matchedCount > 0) {
      toast.success(`Auto-linked ${matchedCount} existing student record${matchedCount === 1 ? '' : 's'}!`);
    }
  };

  const queueCandidateDirect = async (cand: DirectoryCandidate, phoneOverride?: string, gradeOverride?: string) => {
    const finalPhone = phoneOverride?.trim() || cand.parent_phone || '';
    const finalGrade = (gradeOverride?.trim()) || (lockGrade ? selectedGrade : (cand.grade || selectedGrade));

    // In Pass-Around Kiosk with Instant Logins ON, commit immediately so the student sees their
    // complete Student Details & Login Card (Username, Rillcod@XXXX Password & RC Code)!
    if (passAroundMode && instantAccountMode) {
      setSubmitting(true);
      try {
        const res = await fetch(`/api/classes/${classId}/intake`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'intake_add',
            full_name: cand.full_name,
            grade: finalGrade,
            parent_name: cand.parent_name || undefined,
            parent_phone: finalPhone || undefined,
            matched_student_id: cand.id,
            kiosk: true,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 409 && json.code === 'NAME_CHOICE') throw new KeepForTeacher(json.error);
        if (!res.ok) throw new Error(json.error || 'Could not confirm student record.');
        const st = json.student;
        const cred: IssuedStudentLogin | null = st?.email
          ? {
              student_id: st.id,
              full_name: st.full_name || cand.full_name,
              grade: st.grade || finalGrade,
              email: st.email,
              password: st.password ?? null,
              rc_code: st.rc_code || formatAccessCardCodeDisplay(accessCardCodeForStudent(st.id)),
            }
          : null;
        if (cred) {
          setIssuedLogins((prev) => [cred, ...prev.filter((p) => p.student_id !== cred.student_id)]);
        }
        recordCheckedInStudent({
          student_id: st?.id ?? cand.id,
          full_name: st?.full_name || cand.full_name,
          grade: st?.grade || finalGrade,
          parent_phone: finalPhone || st?.parent_phone || null,
          email: cred?.email ?? null,
          password: cred?.password ?? null,
          rc_code: cred?.rc_code ?? null,
          is_new: Boolean(json.created),
        });
        setAcknowledgeCandidate(null);
        setEditingAckPhone(false);
        setAckPhoneOverride('');
        setAckGradeOverride('');
        setKioskPickedGrade('');
        setFullName('');
        setParentPhone('');
        setSelectedCandidate(null);
        setShowSuggestions(false);
        setPassAroundAddedCount((c) => c + 1);
        setLastAddedName(st?.full_name || cand.full_name);
        if (cred) {
          setKioskNewLogin(cred);
        } else {
          setKioskCelebration(cand.full_name);
          setTimeout(() => {
            setKioskCelebration(null);
            kioskInputRef.current?.focus();
          }, 1150);
        }
        await onRefresh();
        return;
      } catch (err: any) {
        // No internet, or the teacher must choose: keep the name in the waiting list.
        if (!(err instanceof TypeError) && !(err instanceof KeepForTeacher)) {
          toast.error(err?.message || 'Could not confirm student record.');
          return;
        }
      } finally {
        setSubmitting(false);
      }
    }

    const alreadyQueued = pendingQueue.some(
      (item) =>
        item.matched_student_id === cand.id ||
        item.full_name.trim().toLowerCase() === cand.full_name.trim().toLowerCase(),
    );
    if (!alreadyQueued) {
      const entry: PendingIntakeEntry = {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        full_name: cand.full_name,
        grade: finalGrade,
        parent_name: cand.parent_name || undefined,
        parent_phone: finalPhone,
        matched_student_id: cand.id,
        matched_label: `${cand.consent_signed ? 'Consent Form' : cand.in_this_class ? 'In this class' : cand.section_class || 'Returning'}${cand.grade ? ` · ${cand.grade}` : ''}`,
        matched_verified: Boolean(cand.parent_verified),
        consent_signed: Boolean(cand.consent_signed),
      };
      setPendingQueue((prev) => [entry, ...prev]);
      setPassAroundAddedCount((c) => c + 1);
      recordCheckedInStudent({
        student_id: cand.id,
        full_name: cand.full_name,
        grade: finalGrade,
        parent_phone: finalPhone || null,
        is_new: false,
      });
    }
    setAcknowledgeCandidate(null);
    setEditingAckPhone(false);
    setAckPhoneOverride('');
    setAckGradeOverride('');
    setKioskPickedGrade('');
    setFullName('');
    setParentPhone('');
    setSelectedCandidate(null);
    setShowSuggestions(false);
    setLastAddedName(cand.full_name);
    setKioskCelebration(cand.full_name);
    setTimeout(() => {
      setKioskCelebration(null);
      kioskInputRef.current?.focus();
    }, 1150);
  };

  // Organize / filter / sort controls for Tab 1 live sheet
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetFilter, setSheetFilter] = useState<'all' | 'missing_phone' | 'pending_verify' | 'verified' | 'old_session'>('all');
  const [sheetSort, setSheetSort] = useState<'name' | 'grade' | 'phone' | 'session'>('name');
  const [reinstatingId, setReinstatingId] = useState<string | null>(null);

  // Quick intake form + Smart Autocomplete + Zero-Lag Teacher Verification Queue
  const queueStorageKey = `rillcod:intake-queue:${classId}`;
  const [directory, setDirectory] = useState<DirectoryCandidate[]>([]);
  const [fullName, setFullName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [selectedCandidate, setSelectedCandidate] = useState<DirectoryCandidate | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [pendingQueue, setPendingQueue] = useState<PendingIntakeEntry[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(`rillcod:intake-queue:${classId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [committingBatch, setCommittingBatch] = useState(false);

  // ── The waiting list lives in the database as well as on this phone ─────────
  const removedKey = `rillcod:intake-removed:${classId}`;
  const removedRef = useRef<Set<string> | null>(null);
  if (!removedRef.current) {
    try { removedRef.current = new Set(JSON.parse(window.localStorage.getItem(removedKey) || '[]')); }
    catch { removedRef.current = new Set(); }
  }
  const queueRef = useRef(pendingQueue);
  const sentRef = useRef(new Map<string, string>());
  const syncingRef = useRef(false);
  const [queueSync, setQueueSync] = useState<'saving' | 'saved' | 'device'>('saving');
  const entryText = (entry: PendingIntakeEntry) => JSON.stringify({ ...entry, synced: undefined });

  const syncQueue = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    const add = queueRef.current.filter((e) => sentRef.current.get(e.localId) !== entryText(e));
    const remove = [...removedRef.current!];
    try {
      const res = await fetch(`/api/classes/${classId}/intake-queue`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ add, remove }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(json.entries)) throw new Error('not saved');
      for (const e of add) sentRef.current.set(e.localId, entryText(e));
      const server = json.entries as PendingIntakeEntry[];
      for (const id of remove) if (!server.some((e) => e.localId === id)) removedRef.current!.delete(id);
      window.localStorage.setItem(removedKey, JSON.stringify([...removedRef.current!]));
      setPendingQueue((prev) => {
        const next = mergeQueues(prev, server, removedRef.current!);
        for (const e of next) if (!sentRef.current.has(e.localId)) sentRef.current.set(e.localId, entryText(e));
        const same = next.length === prev.length && next.every((e, i) => e.localId === prev[i].localId && Boolean(e.synced) === Boolean(prev[i].synced));
        return same ? prev : next;
      });
      setQueueSync('saved');
    } catch {
      setQueueSync('device');
    } finally {
      syncingRef.current = false;
    }
  }, [classId, removedKey]);

  useEffect(() => {
    const now = new Set(pendingQueue.map((e) => e.localId));
    const gone = queueRef.current.filter((e) => !now.has(e.localId));
    queueRef.current = pendingQueue;
    for (const e of gone) removedRef.current!.add(e.localId);
    if (gone.length) window.localStorage.setItem(removedKey, JSON.stringify([...removedRef.current!]));
    if (!gone.length && pendingQueue.every((e) => sentRef.current.get(e.localId) === entryText(e))) return;
    const timer = setTimeout(() => void syncQueue(), 700);
    return () => clearTimeout(timer);
  }, [pendingQueue, removedKey, syncQueue]);

  // Names typed on another phone appear here, and unsent names go up when internet returns.
  useEffect(() => {
    void syncQueue();
    const again = () => { if (document.visibilityState === 'visible') void syncQueue(); };
    const timer = setInterval(again, 20_000);
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [syncQueue]);

  const [submitting, setSubmitting] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/classes/${classId}/intake`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && Array.isArray(json?.candidates)) {
          setDirectory(json.candidates);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [classId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(queueStorageKey, JSON.stringify(pendingQueue));
    } catch {
      /* ignore storage quota errors */
    }
  }, [pendingQueue, queueStorageKey]);

  // Guard browser Back / Reload / Tab close so nobody loses unsaved entries or exits Kiosk by mistake
  useEffect(() => {
    if (!passAroundMode && pendingQueue.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [passAroundMode, pendingQueue.length]);

  const handleSafeClose = () => {
    if (pendingQueue.length > 0) {
      if (!confirm(`You have ${pendingQueue.length} unverified student entr${pendingQueue.length === 1 ? 'y' : 'ies'} in the queue. Close anyway? (Your queue stays saved locally until you return.)`)) {
        return;
      }
    } else if (issuedLogins.length > 0) {
      if (!confirm('Have you finished copying the new student login credentials? Close now?')) {
        return;
      }
    }
    onClose();
  };

  const liveSuggestions = useMemo(
    () => findSmartCandidateMatches(fullName, directory, 5),
    [fullName, directory],
  );

  const parsedBulkPreview = useMemo(
    () => parseSmartBulkLines(bulkPasteText, selectedGrade, directory),
    [bulkPasteText, selectedGrade, directory],
  );

  const handleQueueBulkLines = () => {
    if (parsedBulkPreview.length === 0) {
      toast.error('Paste at least one student name first.');
      return;
    }
    const entryKey = (p: { full_name: string; grade: string; parent_phone: string }) => `${p.full_name.trim().toLowerCase()}|${p.grade}|${p.parent_phone.replace(/\D/g, '')}`;
    const existingNames = new Set(pendingQueue.map(entryKey));
    const additions: PendingIntakeEntry[] = [];
    for (const item of parsedBulkPreview) {
      if (existingNames.has(entryKey(item))) continue;
      existingNames.add(entryKey(item));
      additions.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${additions.length}`,
        full_name: item.full_name,
        grade: item.grade,
        parent_name: item.matched?.parent_name || undefined,
        parent_phone: item.parent_phone,
        matched_student_id: item.matched?.id ?? null,
        matched_label: item.matched
          ? `${item.matched.consent_signed ? 'Consent Form' : item.matched.in_this_class ? 'In this class' : item.matched.section_class || 'Existing'}${item.matched.grade ? ` · ${item.matched.grade}` : ''}`
          : null,
        matched_verified: Boolean(item.matched?.parent_verified),
        consent_signed: Boolean(item.matched?.consent_signed),
      });
    }
    if (additions.length === 0) {
      toast.info('All pasted students are already in your verification queue.');
      return;
    }
    setPendingQueue((prev) => [...additions, ...prev]);
    setBulkPasteText('');
    setShowBulkPaste(false);
    toast.success(`Added ${additions.length} student${additions.length === 1 ? '' : 's'} to Teacher Verification Queue — review and click Verify & Save All!`);
  };

  // Inline phone edit
  const [editingPhoneId, setEditingPhoneId] = useState<string | null>(null);
  const [editingPhoneValue, setEditingPhoneValue] = useState('');
  const [savingPhoneId, setSavingPhoneId] = useState<string | null>(null);

  // Cohort hygiene (Old vs New Session)
  const carryoverStudents = useMemo(
    () => students.filter((s) => s.session_status === 'carryover_unconfirmed'),
    [students],
  );
  const currentSessionStudents = useMemo(
    () => students.filter((s) => s.session_status !== 'carryover_unconfirmed'),
    [students],
  );
  const [selectedHygieneIds, setSelectedHygieneIds] = useState<Set<string>>(
    () => new Set(carryoverStudents.map((s) => s.id)),
  );
  const [destClassId, setDestClassId] = useState<string>(() =>
    suggestNextClass(className, classGradeKey, destinationClasses),
  );
  const [upgradeTargetGrade, setUpgradeTargetGrade] = useState<string>(defaultGrade);
  const [hygieneBusy, setHygieneBusy] = useState<string | null>(null);
  // 1-click Migrate / Adopt students from other classes or archive into THIS class
  const [adoptSearch, setAdoptSearch] = useState('');
  const [adoptFeederOnly, setAdoptFeederOnly] = useState(false);
  const [adoptSelectedIds, setAdoptSelectedIds] = useState<Set<string>>(new Set());
  const [adoptGrade, setAdoptGrade] = useState<string>(defaultGrade);
  const [adoptingBusy, setAdoptingBusy] = useState(false);

  // Smart incoming feeder grade(s) for this class (e.g. JSS 1 → Basic 6/5, SS 1 → JSS 3, Basic 4–6 → Basic 3)
  const suggestedFeederGrades = useMemo(() => {
    const firstGrade = sectionGrades[0] || canonicalGrade(classGradeKey || className);
    if (!firstGrade) return [] as string[];
    const idx = (SINGLE_GRADES as readonly string[]).indexOf(firstGrade);
    if (idx <= 0) return [] as string[];
    const prev = SINGLE_GRADES[idx - 1];
    // For JSS 1, include both Basic 6 and Basic 5 (for 5-year primary schools)
    if (firstGrade === 'JSS 1') return ['Basic 6', 'Basic 5'];
    return [prev];
  }, [sectionGrades, classGradeKey, className]);

  const suggestedIncomingStudents = useMemo(() => {
    if (suggestedFeederGrades.length === 0) return [] as DirectoryCandidate[];
    return directory.filter((c) => {
      if (c.in_this_class || c.id.startsWith('consent:')) return false;
      const g = canonicalGrade(c.grade) || canonicalGrade(c.section_class);
      return Boolean(g && suggestedFeederGrades.includes(g));
    });
  }, [directory, suggestedFeederGrades]);

  const adoptableSchoolStudents = useMemo(() => {
    const q = adoptSearch.trim().toLowerCase();
    const base = adoptFeederOnly && suggestedIncomingStudents.length > 0
      ? suggestedIncomingStudents
      : directory.filter((c) => !c.in_this_class && !c.id.startsWith('consent:'));
    return base
      .filter((c) => {
        if (!q) return true;
        return `${c.full_name} ${c.grade || ''} ${c.section_class || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [directory, adoptSearch, adoptFeederOnly, suggestedIncomingStudents]);

  const handleAdoptIntoThisClass = async () => {
    const ids = Array.from(adoptSelectedIds);
    if (ids.length === 0) {
      toast.error('Select at least one student to adopt into this class.');
      return;
    }
    const chosen = directory.filter((c) => ids.includes(c.id));
    if (
      !confirm(
        `Migrate & adopt ${chosen.length} student${chosen.length === 1 ? '' : 's'} into ${className} as ${adoptGrade}?\n\nTheir grade, class roster, and CBT exam access will immediately switch to ${className}.`,
      )
    ) {
      return;
    }
    setAdoptingBusy(true);
    try {
      const res = await fetch(`/api/classes/${classId}/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'intake_batch_commit',
          entries: chosen.map((c) => ({
            full_name: c.full_name,
            grade: adoptGrade,
            parent_name: c.parent_name || undefined,
            parent_phone: c.parent_phone || undefined,
            matched_student_id: c.id,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not adopt students.');
      toast.success(
        `Adopted ${json.committed ?? chosen.length} student${chosen.length === 1 ? '' : 's'} into ${className} (${adoptGrade})! Exams & rosters synced.`,
      );
      setAdoptSelectedIds(new Set());
      setAdoptSearch('');
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Adoption failed.');
    } finally {
      setAdoptingBusy(false);
    }
  };

  // Support mobile swipe-back & browser Back button cleanly (never block with window.confirm inside popstate!):
  // Push history state ONCE on mount (using refs for latest state so updates never trigger history.back!).
  const closedByPopstateRef = useRef(false);
  const passAroundRef = useRef(passAroundMode);
  const showKioskStateRef = useRef(showKioskState);
  const acknowledgeRef = useRef(Boolean(acknowledgeCandidate));
  const pendingCountRef = useRef(pendingQueue.length);
  const onCloseRef = useRef(onClose);
  passAroundRef.current = passAroundMode;
  showKioskStateRef.current = showKioskState;
  acknowledgeRef.current = Boolean(acknowledgeCandidate);
  pendingCountRef.current = pendingQueue.length;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.history.pushState({ rillcodIntakeModal: true }, '');
    const onPopState = () => {
      if (passAroundRef.current) {
        if (kioskPinRef.current && !acknowledgeRef.current) {
          setShowKioskState(false);
          setPinDraft('');
          setPinAsk('exit');
          window.history.pushState({ rillcodIntakeModal: true }, '');
          return;
        }
        if (showKioskStateRef.current) {
          setShowKioskState(false);
          window.history.pushState({ rillcodIntakeModal: true }, '');
          return;
        }
        if (acknowledgeRef.current) {
          setAcknowledgeCandidate(null);
          setEditingAckPhone(false);
          setAckPhoneOverride('');
          window.history.pushState({ rillcodIntakeModal: true }, '');
          return;
        }
        // Cleanly exit Pass-Around back to Teacher View (all queued entries stay preserved in localStorage!)
        setPassAroundMode(false);
        setShowKioskState(false);
        setAcknowledgeCandidate(null);
        setKioskCelebration(null);
        setKioskNewLogin(null);
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        window.history.pushState({ rillcodIntakeModal: true }, '');
        return;
      }
      closedByPopstateRef.current = true;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      // Never call window.history.back() in unmount cleanup — it fires asynchronously
      // and can accidentally undo navigation when the teacher moves out of the class page!
      if (!closedByPopstateRef.current && window.history.state?.rillcodIntakeModal) {
        try {
          window.history.replaceState(null, '');
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  const withPhoneCount = useMemo(
    () => students.filter((s) => Boolean(formatWhatsAppDigits(s.parent_phone))).length,
    [students],
  );
  const verifiedCount = useMemo(
    () => students.filter((s) => s.parent_verified).length,
    [students],
  );
  const isEntryClass = /\b(basic\s*1|primary\s*1|jss\s*1|ss\s*1)\b/i.test(`${classGradeKey || ''} ${className}`);

  const distinctSectionGrades = useMemo(() => {
    const set = new Set<string>(sectionGrades);
    for (const s of students) {
      const g = canonicalGrade(s.grade) || String(s.grade || '').trim();
      if (g) set.add(g);
    }
    return Array.from(set).sort(
      (a, b) =>
        (SINGLE_GRADES as readonly string[]).indexOf(a) - (SINGLE_GRADES as readonly string[]).indexOf(b) ||
        a.localeCompare(b),
    );
  }, [sectionGrades, students]);

  const filteredStudents = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const list = students.filter((s) => {
      if (gradeFilter !== 'all') {
        const sg = canonicalGrade(s.grade) || String(s.grade || '').trim();
        if (sg !== gradeFilter) return false;
      }
      if (q) {
        const hay = `${s.full_name} ${s.grade || ''} ${s.parent_phone || ''} ${s.parent_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const hasPhone = Boolean(formatWhatsAppDigits(s.parent_phone));
      if (sheetFilter === 'missing_phone') return !hasPhone;
      if (sheetFilter === 'pending_verify') return hasPhone && !s.parent_verified;
      if (sheetFilter === 'verified') return Boolean(s.parent_verified);
      if (sheetFilter === 'old_session') return s.session_status === 'carryover_unconfirmed';
      return true;
    });
    return [...list].sort((a, b) => {
      if (sheetSort === 'grade') return (a.grade || '').localeCompare(b.grade || '') || a.full_name.localeCompare(b.full_name);
      if (sheetSort === 'phone') {
        const score = (s: IntakeStudentRow) => (s.parent_verified ? 0 : formatWhatsAppDigits(s.parent_phone) ? 1 : 2);
        return score(a) - score(b) || a.full_name.localeCompare(b.full_name);
      }
      if (sheetSort === 'session') {
        const score = (s: IntakeStudentRow) => (s.session_status === 'carryover_unconfirmed' ? 0 : 1);
        return score(a) - score(b) || a.full_name.localeCompare(b.full_name);
      }
      return a.full_name.localeCompare(b.full_name);
    });
  }, [students, sheetSearch, sheetFilter, sheetSort, gradeFilter]);

  const copyGroupWelcomeMessage = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com';
    const msg =
      `Welcome to the ${className} (${currentSession}) Rillcod Academy Parents WhatsApp Group! 🎓\n\n` +
      `To verify your contact and check your child's progress reports & results anytime:\n` +
      `1. Visit ${origin}/result-check\n` +
      `2. Enter your child's RC Number (printed on their class card/sheet)\n` +
      `3. Confirm your phone number & complete your parent details once.\n\n` +
      `Thank you for partnering with Rillcod Technologies!`;
    try {
      await navigator.clipboard.writeText(msg);
      toast.success('Copied WhatsApp group welcome & verification message!');
    } catch {
      toast.error('Could not copy message.');
    }
  };

  const buildParentWhatsAppHref = (student: IntakeStudentRow): string | null => {
    const digits = formatWhatsAppDigits(student.parent_phone);
    if (!digits) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com';
    const rc = formatAccessCardCodeDisplay(accessCardCodeForStudent(student.id));
    const text =
      `Hello! This is Rillcod Academy (${className}, ${currentSession}). ` +
      `We registered ${student.full_name} in ${student.grade || className}. ` +
      `To verify your parent contact and view results anytime, please visit ${origin}/result-check ` +
      `using RC Number: ${rc}. Thank you!`;
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  };

  const handleReinstateStudent = async (student: IntakeStudentRow) => {
    if (!confirm(`Bring ${student.full_name} back into ${className} for ${currentSession}?`)) return;
    setReinstatingId(student.id);
    try {
      const res = await fetch(`/api/classes/${classId}/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cohort_hygiene',
          operation: 'reinstate_withdrawn',
          student_ids: [student.id],
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not reinstate student.');
      toast.success(json.message || `${student.full_name} reinstated!`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Reinstate failed.');
    } finally {
      setReinstatingId(null);
    }
  };

  const handleSelectCandidate = (c: DirectoryCandidate) => {
    setSelectedCandidate(c);
    setFullName(c.full_name);
    if (c.parent_phone) {
      setParentPhone(c.parent_phone);
    }
    if (!lockGrade && c.grade && (SINGLE_GRADES as readonly string[]).includes(c.grade)) {
      setSelectedGrade(c.grade);
    }
    setShowSuggestions(false);
  };

  // Smart submit:
  // - Matched existing / consent student → 0ms queue (no re-verification)
  // - Brand-new student when instantAccountMode is ON → creates account immediately & shows giant copyable Username + Password!
  // - Otherwise → 0ms queue for teacher post-entry verification
  const handleIntakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      toast.error('Please enter the student full name.');
      (passAroundMode ? kioskInputRef : nameInputRef).current?.focus();
      return;
    }

    const effectiveGrade = passAroundMode && !lockGrade
      ? (kioskPickedGrade || selectedCandidate?.grade || '')
      : selectedGrade;
    if (!effectiveGrade) {
      toast.error('Please tap your Grade / Class first.');
      return;
    }

    const effectivePhone = parentPhone.trim() || selectedCandidate?.parent_phone || '';
    if (requirePhone && !selectedCandidate?.parent_verified && !selectedCandidate?.consent_signed && !formatWhatsAppDigits(effectivePhone)) {
      toast.error('Please enter a valid 10+ digit parent WhatsApp phone number.');
      return;
    }

    // Smart auto-match if exact match exists in school directory
    let matched = selectedCandidate;
    if (!matched) {
      matched = sureLearner(trimmed, directory, parentPhone);
    }
    // Looks like someone we already have, but not surely. The teacher decides, so a
    // small spelling difference does not become a second account.
    const unsure = !matched && rankLearners(trimmed, directory, { phone: parentPhone, limit: 1 })[0]?.level === 'likely';

    // In Pass-Around Kiosk (with instantAccountMode) OR brand-new student in Quick Add →
    // commit immediately and display the student's full Username, Rillcod@XXXX Password & RC Code!
    if (!unsure && ((passAroundMode && instantAccountMode) || (!matched && instantAccountMode))) {
      setSubmitting(true);
      let keepForTeacher = false;
      try {
        const res = await fetch(`/api/classes/${classId}/intake`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'intake_add',
            full_name: matched?.full_name || trimmed,
            grade: effectiveGrade,
            parent_name: matched?.parent_name || undefined,
            parent_phone: effectivePhone || undefined,
            matched_student_id: matched?.id || undefined,
            kiosk: passAroundMode,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 409 && json.code === 'NAME_CHOICE') throw new KeepForTeacher(json.error);
        if (!res.ok) throw new Error(json.error || 'Could not create student account.');
        const st = json.student;
        const cred: IssuedStudentLogin | null = st?.email
          ? {
              student_id: st.id,
              full_name: st.full_name || matched?.full_name || trimmed,
              grade: st.grade || effectiveGrade,
              email: st.email,
              password: st.password ?? null,
              rc_code: st.rc_code || formatAccessCardCodeDisplay(accessCardCodeForStudent(st.id)),
            }
          : null;
        if (cred) {
          setIssuedLogins((prev) => [cred, ...prev.filter((p) => p.student_id !== cred.student_id)]);
        }
        recordCheckedInStudent({
          student_id: st?.id ?? matched?.id ?? null,
          full_name: st?.full_name || matched?.full_name || trimmed,
          grade: st?.grade || effectiveGrade,
          parent_phone: effectivePhone || st?.parent_phone || null,
          email: cred?.email ?? null,
          password: cred?.password ?? null,
          rc_code: cred?.rc_code ?? null,
          is_new: Boolean(json.created),
        });
        setFullName('');
        setParentPhone('');
        setKioskPickedGrade('');
        setSelectedCandidate(null);
        setShowSuggestions(false);
        setLastAddedName(st?.full_name || trimmed);
        if (passAroundMode) {
          setPassAroundAddedCount((c) => c + 1);
          if (cred) {
            setKioskNewLogin(cred);
          } else {
            setKioskCelebration(st?.full_name || trimmed);
            setTimeout(() => {
              setKioskCelebration(null);
              kioskInputRef.current?.focus();
            }, 1150);
          }
        } else {
          toast.success(`${st?.full_name || trimmed} saved — login credentials shown below!`);
          setTimeout(() => nameInputRef.current?.focus(), 20);
        }
        await onRefresh();
      } catch (err: any) {
        keepForTeacher = err instanceof TypeError || err instanceof KeepForTeacher;
        if (!keepForTeacher) toast.error(err?.message || 'Could not create account.');
      } finally {
        setSubmitting(false);
      }
      if (!keepForTeacher) return;
    }

    // Prevent duplicate entries in the local queue
    const alreadyQueued = pendingQueue.some(
      (item) => item.full_name.trim().toLowerCase() === trimmed.toLowerCase() && item.grade === effectiveGrade
        && item.parent_phone.replace(/\D/g, '') === effectivePhone.replace(/\D/g, ''),
    );
    if (alreadyQueued) {
      toast.info(`${trimmed} is already in the verification queue below.`);
      setFullName('');
      setParentPhone('');
      setKioskPickedGrade('');
      setSelectedCandidate(null);
      setTimeout(() => (passAroundMode ? kioskInputRef : nameInputRef).current?.focus(), 20);
      return;
    }

    const entry: PendingIntakeEntry = {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      full_name: matched?.full_name || trimmed,
      grade: effectiveGrade,
      parent_name: matched?.parent_name || undefined,
      parent_phone: effectivePhone,
      matched_student_id: matched?.id ?? null,
      matched_label: matched
        ? `${matched.in_this_class ? 'In this class' : matched.section_class || 'Returning'}${matched.grade ? ` · ${matched.grade}` : ''}`
        : null,
      matched_verified: Boolean(matched?.parent_verified),
      consent_signed: Boolean(matched?.consent_signed),
    };

    setPendingQueue((prev) => [entry, ...prev]);
    recordCheckedInStudent({
      student_id: matched?.id ?? null,
      full_name: entry.full_name,
      grade: effectiveGrade,
      parent_phone: effectivePhone || null,
      is_new: !matched,
    });
    setFullName('');
    setParentPhone('');
    setKioskPickedGrade('');
    setSelectedCandidate(null);
    setShowSuggestions(false);
    setLastAddedName(entry.full_name);
    if (passAroundMode) {
      setPassAroundAddedCount((c) => c + 1);
      setKioskCelebration(entry.full_name);
      setTimeout(() => {
        setKioskCelebration(null);
        kioskInputRef.current?.focus();
      }, 1150);
    } else {
      setTimeout(() => nameInputRef.current?.focus(), 20);
    }
  };

  const handleCommitVerifiedQueue = async () => {
    if (pendingQueue.length === 0) return;
    setCommittingBatch(true);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/classes/${classId}/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'intake_batch_commit',
          entries: pendingQueue.map((item) => ({
            full_name: item.full_name,
            grade: item.grade,
            parent_name: item.parent_name || undefined,
            parent_phone: item.parent_phone || undefined,
            matched_student_id: item.matched_student_id,
            local_id: item.localId,
            is_new: item.is_new === true,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save verified batch.');
      if (Array.isArray(json.created_credentials) && json.created_credentials.length > 0) {
        setIssuedLogins((prev) => [...json.created_credentials, ...prev]);
      }
      // Only what was really saved leaves the waiting list.
      const saved = new Set<string>(json.saved_ids ?? []);
      if (json.committed > 0) toast.success(json.message);
      if (json.errors?.length) toast.error(json.errors.slice(0, 4).join('\n'), { duration: 12_000 });
      setPendingQueue((prev) => prev.filter((item) => !saved.has(item.localId)));
      setLastAddedName(null);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Batch verification failed.');
    } finally {
      setCommittingBatch(false);
      setSubmitting(false);
    }
  };

  const handleInlinePhoneSave = async (studentId: string) => {
    setSavingPhoneId(studentId);
    try {
      const res = await fetch(`/api/classes/${classId}/intake`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_id: studentId,
          parent_phone: editingPhoneValue.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update phone.');
      toast.success('Parent phone updated.');
      setEditingPhoneId(null);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update phone.');
    } finally {
      setSavingPhoneId(null);
    }
  };

  const copyWhatsAppNumbers = async () => {
    const nums = students
      .map((s) => formatWhatsAppDigits(s.parent_phone))
      .filter((v): v is string => Boolean(v))
      .map((d) => `+${d}`);
    if (nums.length === 0) {
      toast.error('No parent phone numbers captured in this class yet.');
      return;
    }
    try {
      await navigator.clipboard.writeText(nums.join('\n'));
      toast.success(`Copied ${nums.length} WhatsApp parent number${nums.length === 1 ? '' : 's'}!`);
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const copyResultsBroadcast = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.rillcod.com';
    const verifyUrl = `${origin}/result-check`;
    const activeCount = students.length;
    const message = [
      `📢 *${className} — Rillcod Coding & Robotics Results & Progress Update*`,
      `Session: *${currentSession}* (${activeCount} active learner${activeCount === 1 ? '' : 's'})`,
      '',
      'Dear Parents & Guardians,',
      `Your child's latest Coding & Robotics scores, attendance, and term report for *${className}* are available on the Rillcod Parent Portal.`,
      '',
      '✅ *How to Check & Verify in 30 Seconds:*',
      `1. Open: ${verifyUrl}`,
      '2. Enter your child\'s *RC Student Code* (from their access card) or registered parent WhatsApp number.',
      '3. View and download the official stamped term report.',
      '',
      'Need your child\'s RC code or want to update your WhatsApp number? Reply directly to this message and our instructor will assist immediately.',
      '',
      '— *Rillcod Technologies Academy*',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(message);
      toast.success('Copied Results & Verification WhatsApp announcement — ready to paste in the class group!');
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const downloadWhatsAppVCard = () => {
    const entries = students
      .map((s) => ({ student: s, digits: formatWhatsAppDigits(s.parent_phone) }))
      .filter((item): item is { student: IntakeStudentRow; digits: string } => Boolean(item.digits));
    if (entries.length === 0) {
      toast.error('No parent phone numbers captured in this class yet.');
      return;
    }
    const vcf = entries
      .map(({ student, digits }) => {
        const label = `Parent of ${student.full_name} (${student.grade || className})`;
        return [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `FN:${label}`,
          `N:${label};;;;`,
          `TEL;TYPE=CELL,VOICE:+${digits}`,
          `ORG:Rillcod Academy - ${className}`,
          `NOTE:Student: ${student.full_name} | Class: ${className} | Session: ${currentSession}`,
          'END:VCARD',
        ].join('\r\n');
      })
      .join('\r\n');
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${className.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-whatsapp-parents.vcf`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${entries.length} WhatsApp contact${entries.length === 1 ? '' : 's'} (.vcf) — open on phone to import into Contacts.`);
  };

  const exportIntakeCsv = () => {
    const header = ['S/N', 'Full Name', 'Grade', 'Parent Phone', 'WhatsApp Format', 'Parent Status', 'Session Status', 'RC Code'];
    const rows = students.map((s, idx) => {
      const wa = formatWhatsAppDigits(s.parent_phone);
      const pStatus = s.parent_verified
        ? 'Parent Verified'
        : wa
        ? 'Pending Parent Verification'
        : 'No Phone Yet';
      const sStatus = s.session_status === 'carryover_unconfirmed'
        ? 'Prior Session (Unconfirmed)'
        : `Active (${currentSession})`;
      const rc = formatAccessCardCodeDisplay(accessCardCodeForStudent(s.id));
      return [
        String(idx + 1),
        s.full_name,
        s.grade || classGradeKey || className,
        s.parent_phone || '',
        wa ? `+${wa}` : '',
        pStatus,
        sStatus,
        rc,
      ];
    });
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${className.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-class-intake-${currentSession.replace('/', '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${students.length} student record${students.length === 1 ? '' : 's'} to CSV.`);
  };

  const runCohortHygiene = async (
    operation: 'confirm_current' | 'archive_old' | 'promote_to_class' | 'sync_grades_to_class',
    explicitIds?: string[],
  ) => {
    const ids = explicitIds ?? Array.from(selectedHygieneIds);
    if (ids.length === 0) {
      toast.error('Select at least one student first.');
      return;
    }
    if (operation === 'promote_to_class' && !destClassId) {
      toast.error('Choose the destination class first.');
      return;
    }
    const labelMap = {
      confirm_current: `Confirm ${ids.length} student(s) as active in ${className} for ${currentSession}?`,
      archive_old: `Archive ${ids.length} prior-session student(s) out of ${className}'s active roster? Their past results and certificates stay 100% safe.`,
      promote_to_class: `Move ${ids.length} student(s) to the selected next class for ${currentSession}?`,
      sync_grades_to_class: `Upgrade ${ids.length} student(s) (including consent-form records) to ${upgradeTargetGrade} in ${className}?`,
    };
    if (!confirm(labelMap[operation])) return;

    setHygieneBusy(operation);
    try {
      const res = await fetch(`/api/classes/${classId}/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cohort_hygiene',
          operation,
          student_ids: ids,
          destination_class_id: operation === 'promote_to_class' ? destClassId : undefined,
          target_grade: operation === 'sync_grades_to_class' ? upgradeTargetGrade : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update session cohort.');
      toast.success(json.message || 'Session cohort updated.');
      setSelectedHygieneIds(new Set());
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Cohort cleanup failed.');
    } finally {
      setHygieneBusy(null);
    }
  };

  const panelContent = (
    <div
      ref={overlayRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${className} Digital Class Intake and Session Workspace`}
      className="fixed inset-0 z-[10050] h-[100dvh] w-full bg-background text-foreground flex flex-col overflow-hidden isolate"
    >
      {/* FULL-SCREEN MOBILE-FIRST KID-FRIENDLY PASS-AROUND KIOSK */}
      {passAroundMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Student Pass-Around Check-In"
          className="fixed inset-0 z-[10060] h-[100dvh] w-full bg-background text-foreground flex flex-col overflow-hidden isolate"
        >
          {/* Sticky top bar: safe-area padded, 1-tap Back + Class & Count + Smart Fullscreen + Live Teacher State Check */}
          <div
            className="sticky top-0 z-50 px-3 sm:px-6 pb-2.5 border-b border-border bg-card flex items-center justify-between gap-2 shrink-0 shadow-sm pointer-events-auto"
            style={{ paddingTop: 'max(0.65rem, env(safe-area-inset-top, 0px))' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label="Exit pass-around mode and go back"
                onClick={() => askTeacher('exit')}
                className="relative z-10 shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl border border-border bg-muted hover:bg-muted/80 active:scale-95 text-xs font-black text-foreground transition-all cursor-pointer touch-manipulation"
              >
                <ArrowLeftIcon className="w-4 h-4" />
                <span>Back</span>
              </button>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-black text-foreground truncate">
                  {className} {lockGrade ? `· ${selectedGrade}` : ''}
                </p>
                <p className="text-[11px] font-semibold text-muted-foreground truncate">
                  {passAroundAddedCount > 0
                    ? `${passAroundAddedCount} checked in · ${pendingQueue.length} queued`
                    : `${students.length} in class · ${currentSession}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void toggleSmartFullscreen()}
                aria-label={isNativeFullscreen ? 'Exit full screen' : 'Enter full screen'}
                title={isNativeFullscreen ? 'Exit full screen' : 'Full screen kiosk'}
                className={`inline-flex items-center gap-1 min-h-11 px-3 py-2 rounded-xl border text-xs font-black transition-all cursor-pointer touch-manipulation ${
                  isNativeFullscreen
                    ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                    : 'border-border bg-background hover:bg-muted text-foreground'
                }`}
              >
                <ArrowsPointingOutIcon className="w-4 h-4" />
                <span className="hidden sm:inline">{isNativeFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
              </button>

              <button
                type="button"
                onClick={() => { if (showKioskState) setShowKioskState(false); else askTeacher('state'); }}
                aria-expanded={showKioskState}
                className={`shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl border text-xs font-black transition-all cursor-pointer touch-manipulation ${
                  showKioskState
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card hover:bg-muted text-foreground'
                }`}
              >
                <ClipboardDocumentListIcon className="w-4 h-4" />
                <span>{showKioskState ? 'Resume' : `State (${Math.max(checkedInLog.length, pendingQueue.length + issuedLogins.length)})`}</span>
              </button>
            </div>
          </div>

          {/* Mobile Keyboard-Safe Scrollable Body (top-aligned on mobile so keyboard never clips card!) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-8 pt-3 pb-28 sm:py-8 flex flex-col sm:items-center sm:justify-center">
            <div className="w-full max-w-2xl mx-auto">
              {pinAsk ? (
                <form onSubmit={(e) => { e.preventDefault(); checkPin(); }} className="mx-auto max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 text-center">
                  <h2 className="text-xl font-bold text-foreground">Teacher only</h2>
                  <input type="password" inputMode="numeric" autoComplete="off" autoFocus aria-label="Teacher PIN" value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="h-14 w-full rounded-xl border-2 border-border bg-background text-center text-2xl font-bold tracking-[0.4em] text-foreground" />
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => { setPinAsk(null); setPinDraft(''); }} className="min-h-12 rounded-xl border border-border text-sm font-bold text-foreground">Go back</button>
                    <button type="submit" disabled={!pinDraft} className="min-h-12 rounded-xl bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">Open</button>
                  </div>
                </form>
              ) : showKioskState ? (
                <div className="rounded-2xl sm:rounded-3xl border-2 border-primary/30 bg-card p-4 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                        Teacher Live Check-In State
                      </p>
                      <h2 className="text-lg sm:text-xl font-black text-foreground mt-0.5">
                        {className} · {currentSession}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowKioskState(false);
                        setTimeout(() => kioskInputRef.current?.focus(), 30);
                      }}
                      className="shrink-0 min-h-9 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider"
                    >
                      Resume Check-In
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                      <div className="text-lg font-black tabular-nums text-foreground">{students.length}</div>
                      <div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">In Class</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-center">
                      <div className="text-lg font-black tabular-nums text-amber-800 dark:text-amber-300">{pendingQueue.length}</div>
                      <div className="text-[9px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">In Queue</div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-center">
                      <div className="text-lg font-black tabular-nums text-emerald-800 dark:text-emerald-300">{issuedLogins.length}</div>
                      <div className="text-[9px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">New Logins</div>
                    </div>
                  </div>

                  {/* Quick Teacher Controls right inside Kiosk State */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLockGrade((v) => !v)}
                      className={`inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${
                        lockGrade
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-muted/50 text-foreground'
                      }`}
                    >
                      {lockGrade ? <LockClosedIcon className="w-3 h-3" /> : <LockOpenIcon className="w-3 h-3" />}
                      {lockGrade ? `Grade: ${selectedGrade}` : 'Student Picks Grade'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRequirePhone((v) => !v)}
                      className={`inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${
                        requirePhone
                          ? 'border-amber-600 bg-amber-500/15 text-amber-900 dark:text-amber-200'
                          : 'border-border bg-muted/50 text-muted-foreground'
                      }`}
                    >
                      <PhoneIcon className="w-3 h-3" />
                      {requirePhone ? 'Phone Required' : 'Phone Flexible'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstantAccountMode((v) => !v)}
                      className={`inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${
                        instantAccountMode
                          ? 'border-emerald-600 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                          : 'border-border bg-muted/50 text-muted-foreground'
                      }`}
                    >
                      <ShieldCheckIcon className="w-3 h-3" />
                      {instantAccountMode ? 'Instant Logins' : 'Queue First'}
                    </button>
                  </div>

                  {checkedInLog.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          Checked In This Session ({checkedInLog.length})
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void copyTextQuick(
                                checkedInLog
                                  .map(
                                    (c, idx) =>
                                      `${idx + 1}. ${c.full_name} (${c.grade})${c.email ? ` | User: ${c.email}` : ''}${c.password ? ` | Pass: ${c.password}` : ''}${c.rc_code ? ` | RC: ${c.rc_code}` : ''}`,
                                  )
                                  .join('\n'),
                                'All Checked-In Students',
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-black uppercase"
                          >
                            Copy All
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm('Clear the local check-in log? (All saved students remain safely on the class roster.)')) {
                                setCheckedInLog([]);
                                setPassAroundAddedCount(0);
                              }
                            }}
                            className="px-2 py-1 rounded-lg border border-border text-[10px] font-bold text-muted-foreground hover:text-foreground"
                          >
                            Clear Log
                          </button>
                        </div>
                      </div>
                      <div className="max-h-44 overflow-y-auto rounded-xl border border-emerald-500/30 divide-y divide-border">
                        {checkedInLog.map((c, idx) => (
                          <div key={c.key} className="px-3 py-2 flex items-center justify-between gap-2 bg-emerald-500/[0.04]">
                            <div className="min-w-0">
                              <p className="text-xs font-black text-foreground truncate">
                                {idx + 1}. {c.full_name} <span className="font-semibold text-muted-foreground">· {c.grade}</span>
                              </p>
                              <p className="text-[10px] font-mono text-muted-foreground truncate">
                                {c.email ? `${c.email}${c.password ? ` · ${c.password}` : ''}` : c.parent_phone || 'Queued for review'}
                                {c.rc_code ? ` · ${c.rc_code}` : ''}
                              </p>
                            </div>
                            {c.email && (
                              <button
                                type="button"
                                onClick={() =>
                                  void copyTextQuick(
                                    `${c.full_name}\nUsername: ${c.email}\nPassword: ${c.password || ''}\nRC Code: ${c.rc_code || ''}`,
                                    c.full_name,
                                  )
                                }
                                className="shrink-0 px-2 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-black uppercase"
                              >
                                Copy
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {issuedLogins.length > 0 && checkedInLog.length === 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                        New Student Logins Created ({issuedLogins.length})
                      </p>
                      <div className="max-h-36 overflow-y-auto rounded-xl border border-emerald-500/30 divide-y divide-border">
                        {issuedLogins.map((c) => (
                          <div key={c.student_id} className="px-3 py-2 flex items-center justify-between gap-2 bg-emerald-500/[0.04]">
                            <div className="min-w-0">
                              <p className="text-xs font-black text-foreground truncate">{c.full_name}</p>
                              <p className="text-[10px] font-mono text-muted-foreground truncate">
                                {c.email}{c.password ? ` · ${c.password}` : ''} · {c.rc_code}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void copyTextQuick(
                                  `${c.full_name}\nUsername: ${c.email}\nPassword: ${c.password || ''}\nRC Code: ${c.rc_code}`,
                                  c.full_name,
                                )
                              }
                              className="shrink-0 px-2 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-black uppercase"
                            >
                              Copy
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {pendingQueue.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                          Checked In So Far (Pending Review)
                        </p>
                        <button
                          type="button"
                          disabled={committingBatch}
                          onClick={() => void handleCommitVerifiedQueue()}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase tracking-wider disabled:opacity-50"
                        >
                          {committingBatch ? 'Saving…' : `Save All Now (${pendingQueue.length})`}
                        </button>
                      </div>
                      <div className="max-h-56 overflow-y-auto rounded-xl border border-border divide-y divide-border">
                        {pendingQueue.map((item, idx) => (
                          <div key={item.localId} className="px-3 py-2 flex items-center justify-between gap-2 bg-background/60">
                            <div className="min-w-0">
                              <p className="text-xs font-black text-foreground truncate">
                                {idx + 1}. {item.full_name}
                              </p>
                              <p className="text-[10px] font-semibold text-muted-foreground truncate">
                                {item.grade}{item.parent_phone ? ` · ${item.parent_phone}` : ' · No phone yet'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPendingQueue((prev) => prev.filter((p) => p.localId !== item.localId))}
                              className="shrink-0 px-2 py-1 rounded-lg border border-rose-500/30 text-[10px] font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      No students waiting in the review queue yet.
                      {issuedLogins.length > 0 ? ` (${issuedLogins.length} new account${issuedLogins.length === 1 ? '' : 's'} already created & saved!)` : ''}
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <button
                      type="button"
                      onClick={exitPassAroundMode}
                      className="flex-1 min-h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider px-4 py-2.5 shadow-sm"
                    >
                      {pendingQueue.length > 0
                        ? `Exit to Review & Save (${pendingQueue.length}) →`
                        : 'Back to Class Intake Sheet →'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowKioskState(false);
                        setTimeout(() => kioskInputRef.current?.focus(), 30);
                      }}
                      className="min-h-11 rounded-xl border border-border bg-muted hover:bg-muted/80 text-foreground text-xs font-black uppercase tracking-wider px-4 py-2.5"
                    >
                      Keep Passing Device
                    </button>
                  </div>
                </div>
              ) : kioskNewLogin ? (
                <div className="rounded-2xl sm:rounded-3xl border-2 border-emerald-500 bg-card p-4 sm:p-8 shadow-2xl space-y-4 sm:space-y-5">
                  <div className="text-center space-y-1.5">
                    <div className="mx-auto flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-emerald-700 text-white shadow-md">
                      <CheckCircleIcon className="w-7 h-7 sm:w-8 sm:h-8" />
                    </div>
                    <p className="text-[11px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                      Checked In · Student Login &amp; Class Details
                    </p>
                    <h2 className="text-xl sm:text-3xl font-black text-foreground">
                      {kioskNewLogin.full_name}
                    </h2>
                    <p className="text-xs font-bold text-primary">
                      {className}{kioskNewLogin.grade ? ` · ${kioskNewLogin.grade}` : ''} · {currentSession}
                    </p>
                    <p className="text-xs sm:text-sm text-muted-foreground">
                      {kioskNewLogin.password ? 'Write down your login before you pass the phone.' : 'You already have a login. Ask your teacher if you forgot your password.'}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-2xl border-2 border-primary/30 bg-primary/[0.06] p-3.5 sm:p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                          Username / Login Email
                        </p>
                        <p className="text-base sm:text-xl font-mono font-black text-foreground break-all mt-0.5">
                          {kioskNewLogin.email}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyTextQuick(kioskNewLogin.email, 'Username')}
                        className="shrink-0 min-h-11 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider shadow-sm"
                      >
                        Copy
                      </button>
                    </div>

                    {kioskNewLogin.password && (
                      <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.08] p-3.5 sm:p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-800 dark:text-emerald-300">
                            Password
                          </p>
                          <p className="text-lg sm:text-2xl font-mono font-black text-foreground mt-0.5">
                            {kioskNewLogin.password}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyTextQuick(kioskNewLogin.password!, 'Password')}
                          className="shrink-0 min-h-11 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-black uppercase tracking-wider shadow-sm"
                        >
                          Copy
                        </button>
                      </div>
                    )}

                    <div className="rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                          Student RC Number (For Results)
                        </p>
                        <p className="text-sm sm:text-base font-mono font-black text-foreground mt-0.5">
                          {kioskNewLogin.rc_code}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextQuick(
                            `${kioskNewLogin.full_name}\nUsername: ${kioskNewLogin.email}\nPassword: ${kioskNewLogin.password || ''}\nRC Code: ${kioskNewLogin.rc_code}`,
                            'All Login Details',
                          )
                        }
                        className="shrink-0 min-h-10 px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-black text-foreground hover:bg-muted"
                      >
                        Copy All
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setKioskNewLogin(null);
                      setTimeout(() => kioskInputRef.current?.focus(), 20);
                    }}
                    className="w-full h-14 sm:h-16 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-base sm:text-lg font-black uppercase tracking-wider shadow-lg transition-all active:scale-[0.99]"
                  >
                    I&apos;ve Copied It — Next Classmate →
                  </button>
                </div>
              ) : kioskCelebration ? (
                <button
                  type="button"
                  onClick={() => {
                    setKioskCelebration(null);
                    setTimeout(() => kioskInputRef.current?.focus(), 20);
                  }}
                  className="w-full rounded-2xl sm:rounded-3xl border-2 border-emerald-500 bg-emerald-500/10 p-6 sm:p-12 text-center space-y-3 shadow-xl"
                >
                  <div className="mx-auto flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-emerald-700 text-white shadow-lg">
                    <CheckCircleIcon className="w-9 h-9 sm:w-10 sm:h-10" />
                  </div>
                  <h2 className="text-xl sm:text-3xl font-black text-foreground">
                    Well done, {kioskCelebration}!
                  </h2>
                  <p className="text-sm sm:text-lg font-bold text-emerald-800 dark:text-emerald-300">
                    Pass the device to your next classmate 👉
                  </p>
                  <p className="text-xs text-muted-foreground pt-1">
                    Tap anywhere to continue immediately
                  </p>
                </button>
              ) : acknowledgeCandidate ? (
                <div className="rounded-2xl sm:rounded-3xl border-2 border-emerald-500/50 bg-card p-4 sm:p-8 shadow-2xl space-y-4 sm:space-y-5 text-center">
                  <div className="mx-auto flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-md">
                    <ShieldCheckIcon className="w-7 h-7 sm:w-8 sm:h-8" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                      {acknowledgeCandidate.consent_signed
                        ? 'Parent Consent Form Found ✓'
                        : 'Student Record Found ✓'}
                    </p>
                    <h2 className="text-xl sm:text-3xl font-black text-foreground">
                      {acknowledgeCandidate.full_name}
                    </h2>
                  </div>

                  <div className="rounded-2xl border border-border bg-muted/40 p-3.5 sm:p-4 text-left space-y-2.5 text-sm">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground font-semibold">Current Class / Grade</span>
                        <span className="font-black text-foreground">
                          {ackGradeOverride || (lockGrade ? selectedGrade : (acknowledgeCandidate.grade || selectedGrade))}
                        </span>
                      </div>
                      {!lockGrade && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {(sectionGrades.length > 1 ? sectionGrades : SINGLE_GRADES.slice(0, 6)).map((g) => {
                            const active = (ackGradeOverride || acknowledgeCandidate.grade || selectedGrade) === g;
                            return (
                              <button
                                key={g}
                                type="button"
                                onClick={() => setAckGradeOverride(g)}
                                className={`px-2.5 py-1 rounded-lg border text-xs font-black transition-colors ${
                                  active
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-card text-foreground hover:border-primary/50'
                                }`}
                              >
                                {g}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1.5 pt-1 border-t border-border/60">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground font-semibold">
                          Parent WhatsApp{requirePhone ? ' *' : ' (optional)'}
                        </span>
                        {!editingAckPhone && acknowledgeCandidate.parent_phone && (
                          <button
                            type="button"
                            onClick={() => {
                              setAckPhoneOverride('');
                              setEditingAckPhone(true);
                            }}
                            className="text-[11px] font-black text-primary hover:underline"
                          >
                            Change number
                          </button>
                        )}
                      </div>
                      {editingAckPhone || !acknowledgeCandidate.parent_phone ? (
                        <input
                          type="tel"
                          aria-label="Update parent WhatsApp number"
                          value={editingAckPhone ? ackPhoneOverride : ackPhoneOverride}
                          onChange={(e) => {
                            if (!editingAckPhone) setEditingAckPhone(true);
                            setAckPhoneOverride(e.target.value);
                          }}
                          placeholder="0801 234 5678"
                          autoFocus={editingAckPhone}
                          className="w-full h-12 rounded-xl border-2 border-primary/50 bg-background px-3.5 text-base font-mono font-bold text-foreground focus:border-primary focus:outline-none"
                        />
                      ) : (
                        <p className="text-base sm:text-xl font-mono font-black text-emerald-700 dark:text-emerald-400 tracking-wide">
                          {maskPhone(acknowledgeCandidate.parent_phone) || 'On file'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        queueCandidateDirect(
                          acknowledgeCandidate,
                          (editingAckPhone || !acknowledgeCandidate.parent_phone) ? ackPhoneOverride : undefined,
                          ackGradeOverride || undefined,
                        )
                      }
                      className="w-full h-14 sm:h-16 rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-base sm:text-lg font-black uppercase tracking-wider shadow-lg transition-all active:scale-[0.99]"
                    >
                      {submitting ? 'Saving Record…' : 'Yes, This Is My Record — Confirm ✓'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAcknowledgeCandidate(null);
                        setEditingAckPhone(false);
                        setAckPhoneOverride('');
                        setTimeout(() => kioskInputRef.current?.focus(), 20);
                      }}
                      className="w-full h-11 rounded-xl border border-border bg-muted/50 hover:bg-muted text-xs font-black uppercase tracking-wider text-muted-foreground hover:text-foreground"
                    >
                      Not Me — Go Back
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleIntakeSubmit}
                  className="rounded-2xl sm:rounded-3xl border-2 border-primary/30 bg-card p-4 sm:p-8 shadow-xl space-y-4 sm:space-y-5"
                >
                  <div className="text-center space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] sm:text-[11px] font-black uppercase tracking-widest text-primary">
                      <span>1. Type Name</span>
                      <span className="opacity-40">→</span>
                      <span>{fullName.trim().length >= 2 ? '2. Tap Name or Done' : '2. Confirm'}</span>
                    </div>
                    <h2 className="text-xl sm:text-3xl font-black text-foreground leading-tight">
                      What is your full name?
                    </h2>
                    <p className="text-xs sm:text-sm text-muted-foreground">
                      Type slowly — if your name appears below, tap it!
                    </p>
                  </div>

                  {/* Mobile-Friendly Name Input with 1-Tap Clear */}
                  <div className="space-y-2">
                    <div className="relative">
                      <input
                        ref={kioskInputRef}
                        type="text"
                        required
                        autoFocus
                        autoComplete="off"
                        aria-label="Your full name"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setSelectedCandidate(null);
                        }}
                        placeholder="e.g. Chinedu Okafor"
                        className="w-full h-[52px] sm:h-16 rounded-2xl border-2 border-primary/40 bg-background pl-4 pr-11 sm:px-5 text-lg sm:text-2xl font-black text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15"
                      />
                      {fullName.length > 0 && (
                        <button
                          type="button"
                          aria-label="Clear typed name"
                          onClick={() => {
                            setFullName('');
                            setSelectedCandidate(null);
                            kioskInputRef.current?.focus();
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                        >
                          <XMarkIcon className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Direct Tap-to-Check-In Suggestion Cards */}
                    {liveSuggestions.length > 0 && !selectedCandidate && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          👇 Tap your name if you see it:
                        </p>
                        <div className="space-y-1.5">
                          {liveSuggestions.slice(0, 4).map((cand) => {
                            const hasPhoneOrConsent = cand.consent_signed || cand.parent_verified || Boolean(cand.parent_phone);
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => {
                                  // Always open the clear Confirmation Card so every returning/consent student
                                  // confirms their identity, grade, and optional parent phone with zero silent resets!
                                  setAckPhoneOverride('');
                                  setEditingAckPhone(false);
                                  setAckGradeOverride(cand.grade && (SINGLE_GRADES as readonly string[]).includes(cand.grade) ? cand.grade : '');
                                  setAcknowledgeCandidate(cand);
                                }}
                                className="w-full min-h-13 rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.08] hover:bg-emerald-500/15 px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-all active:scale-[0.99]"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm sm:text-lg font-black text-foreground truncate">
                                    {cand.full_name}
                                  </p>
                                  <p className="text-[11px] font-semibold text-muted-foreground truncate">
                                    {cand.grade || cand.section_class || className}
                                    {cand.consent_signed
                                      ? ' · Consent form on file ✓'
                                      : hasPhoneOrConsent
                                      ? ' · Already in system ✓'
                                      : ' · Existing student'}
                                  </p>
                                </div>
                                <span className="shrink-0 rounded-xl bg-emerald-700 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-white shadow-sm">
                                  That&apos;s Me ✓
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Progressive Reveal: only show Grade / Phone / Submit once child starts typing */}
                  {fullName.trim().length >= 2 && (
                    <div className="space-y-3.5 pt-2 border-t border-border/60">
                      {/* Grade selector ONLY if teacher did not lock the grade */}
                      {!lockGrade && (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                            Tap Your Grade / Class *{!kioskPickedGrade && <span className="ml-1 text-amber-600 dark:text-amber-400">(Choose yours)</span>}
                          </label>
                          {sectionGrades.length > 1 && (
                            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                              {sectionGrades.map((g) => (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => {
                                    setKioskPickedGrade(g);
                                    setSelectedGrade(g);
                                  }}
                                  className={`min-h-11 rounded-xl sm:rounded-2xl border-2 text-xs sm:text-base font-black transition-all ${
                                    kioskPickedGrade === g
                                      ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                      : 'border-border bg-background text-foreground hover:border-primary/50'
                                  }`}
                                >
                                  {g}
                                </button>
                              ))}
                            </div>
                          )}
                          <select
                            aria-label="Your grade"
                            value={kioskPickedGrade}
                            onChange={(e) => {
                              setKioskPickedGrade(e.target.value);
                              if (e.target.value) setSelectedGrade(e.target.value);
                            }}
                            className={`w-full rounded-xl sm:rounded-2xl border-2 border-border bg-background px-3.5 font-bold text-foreground ${
                              sectionGrades.length > 1 ? 'h-10 text-xs text-muted-foreground' : 'h-12 sm:h-14 text-base sm:text-lg'
                            }`}
                          >
                            <option value="">{sectionGrades.length > 1 ? 'Or pick another grade…' : 'Select your Grade / Class *'}</option>
                            {SINGLE_GRADES.map((g) => (
                              <option key={g} value={g}>{sectionGrades.length > 1 ? `Other grade: ${g}` : g}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Parent WhatsApp Phone Input (silent optionality — never tells kids to skip!) */}
                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-muted-foreground mb-1">
                          Parent WhatsApp Number
                          {requirePhone && <span className="text-rose-600 dark:text-rose-400"> *</span>}
                        </label>
                        <input
                          type="tel"
                          required={requirePhone}
                          aria-label="Parent WhatsApp number"
                          value={parentPhone}
                          onChange={(e) => setParentPhone(e.target.value)}
                          placeholder="0801 234 5678"
                          className="w-full h-12 sm:h-14 rounded-xl sm:rounded-2xl border-2 border-border bg-background px-4 text-base sm:text-lg font-bold text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
                        />
                      </div>

                      {/* Submit Button */}
                      <button
                        type="submit"
                        disabled={submitting || fullName.trim().length < 2}
                        className="w-full h-13 sm:h-16 rounded-2xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-base sm:text-xl font-black uppercase tracking-wider shadow-lg transition-all active:scale-[0.99]"
                      >
                        {submitting ? 'Creating Account…' : 'Done — Next Classmate →'}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}
      {pinSetup && (
        <div role="dialog" aria-modal="true" aria-label="Start pass-around" className="fixed inset-0 z-[10070] flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => { e.preventDefault(); if (pinDraft.length >= 4) startPassAround(pinDraft); }} className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6">
            <h2 className="text-lg font-bold text-foreground">Lock the phone to check-in</h2>
            <p className="text-sm text-muted-foreground">Choose a 4 number PIN. Learners cannot leave check-in or see other learners&apos; details without it.</p>
            <input inputMode="numeric" autoComplete="off" autoFocus aria-label="Choose a PIN" placeholder="4 numbers" value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 8))}
              className="h-12 w-full rounded-xl border border-border bg-background text-center text-xl font-bold tracking-[0.3em] text-foreground" />
            <button type="submit" disabled={pinDraft.length < 4} className="min-h-12 w-full rounded-xl bg-emerald-700 text-sm font-bold text-white disabled:opacity-50">Start</button>
            <div className="flex justify-between text-sm font-semibold">
              <button type="button" className="min-h-11 text-muted-foreground" onClick={() => setPinSetup(false)}>Cancel</button>
              <button type="button" className="min-h-11 text-muted-foreground" onClick={() => startPassAround('')}>Start without a PIN</button>
            </div>
          </form>
        </div>
      )}
      {/* Crisp 2-row sticky mobile & desktop header — always visible Back button, zero screen crowding */}
      <div
        className="sticky top-0 z-50 bg-card border-b border-border shrink-0 shadow-sm pointer-events-auto"
        style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
      >
        {/* Row 1: Always-visible Back button + Class Title + Smart Fullscreen + Pass-Around + Close */}
        <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleSafeClose}
              aria-label="Go back to class"
              className="relative z-10 shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 active:scale-95 border border-border text-xs font-black text-foreground transition-all cursor-pointer touch-manipulation"
            >
              <ArrowLeftIcon className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-foreground truncate">
                {className}
              </h3>
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground truncate">
                <span className="text-primary font-black">
                  {isMultiGradeSection
                    ? `${sectionGrades[0]}–${sectionGrades[sectionGrades.length - 1]}`
                    : selectedGrade}
                </span>
                <span>·</span>
                <span>{currentSession}</span>
                {carryoverStudents.length > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-amber-700 dark:text-amber-300 font-black">
                      {carryoverStudents.length} old session
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={enterPassAroundMode}
              className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white text-xs font-black transition-all shadow-sm cursor-pointer touch-manipulation"
              title="Open full-screen student pass-around check-in"
            >
              <UserGroupIcon className="w-4 h-4" />
              <span className="hidden xs:inline sm:inline">Pass-Around</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleSmartFullscreen()}
              aria-label={isNativeFullscreen ? 'Exit full screen' : 'Enter full screen'}
              title={isNativeFullscreen ? 'Exit full screen' : 'Expand to full screen'}
              className={`inline-flex h-11 w-11 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-xl border text-xs font-black transition-all cursor-pointer touch-manipulation ${
                isNativeFullscreen
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
            >
              <ArrowsPointingOutIcon className="w-4 h-4" />
              <span className="hidden md:inline">{isNativeFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>

            <button
              type="button"
              onClick={handleSafeClose}
              aria-label="Close digital class sheet"
              className="shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted active:scale-95 transition-all cursor-pointer touch-manipulation"
            >
              <XMarkIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Row 2: 3-Step Guided Workflow Tabs (1. Clean Slate -> 2. Adopt Returning -> 3. Intake & Pass-Around) */}
        {!passAroundMode && (
          <div className="max-w-5xl mx-auto px-3 sm:px-5 pb-2.5">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 border border-border">
              <button
                type="button"
                onClick={() => setTab('hygiene')}
                className={`min-h-9 px-2 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all inline-flex items-center justify-center gap-1 ${
                  tab === 'hygiene'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">1. Clean Slate</span>
                {carryoverStudents.length > 0 && (
                  <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                    tab === 'hygiene' ? 'bg-white/20 text-white' : 'bg-amber-500 text-black'
                  }`}>
                    {carryoverStudents.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('adopt')}
                className={`min-h-9 px-2 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all inline-flex items-center justify-center gap-1 ${
                  tab === 'adopt'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">2. Adopt</span>
                {suggestedIncomingStudents.length > 0 && (
                  <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                    tab === 'adopt' ? 'bg-white/20 text-white' : 'bg-emerald-700 text-white'
                  }`}>
                    {suggestedIncomingStudents.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('intake')}
                className={`min-h-9 px-2 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-all inline-flex items-center justify-center gap-1 ${
                  tab === 'intake'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">3. Intake</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable full-screen content container */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto w-full">

      {/* TAB 1: DIGITAL INTAKE & WHATSAPP CONTACT LIST */}
      {tab === 'intake' && (
        <div className="p-4 sm:p-6 space-y-5">
          {/* Newly Created Student Login Credentials Banner (Very Visible & 1-Tap Copy) */}
          {issuedLogins.length > 0 && (
            <div className="rounded-2xl border-2 border-emerald-500/50 bg-emerald-500/[0.06] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-emerald-800 dark:text-emerald-300">
                    ✓ New Student Login Credentials Ready ({issuedLogins.length})
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Share or copy these usernames and passwords so students can log in immediately.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void copyTextQuick(
                        issuedLogins
                          .map(
                            (c, idx) =>
                              `${idx + 1}. ${c.full_name} (${c.grade || className}) — Username: ${c.email} | Password: ${c.password || 'N/A'} | RC: ${c.rc_code}`,
                          )
                          .join('\n'),
                        'All New Credentials',
                      )
                    }
                    className="min-h-9 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-black uppercase tracking-wider shadow-sm"
                  >
                    Copy All Logins
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssuedLogins([])}
                    className="min-h-9 px-2.5 py-1.5 rounded-lg border border-border bg-card text-[11px] font-bold text-muted-foreground hover:text-foreground"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {issuedLogins.map((c) => (
                  <div
                    key={c.student_id}
                    className="rounded-xl border border-emerald-500/30 bg-card p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-foreground truncate">{c.full_name}</span>
                      <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-mono font-bold text-muted-foreground">
                        {c.rc_code}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[9px] font-black uppercase text-muted-foreground">Username</span>
                          <span className="font-mono font-bold text-foreground break-all">{c.email}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyTextQuick(c.email, 'Username')}
                          className="shrink-0 px-2 py-1 rounded bg-primary text-primary-foreground text-[10px] font-black uppercase"
                        >
                          Copy
                        </button>
                      </div>
                      <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[9px] font-black uppercase text-muted-foreground">Password</span>
                          <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                            {c.password || 'Existing'}
                          </span>
                        </div>
                        {c.password && (
                          <button
                            type="button"
                            onClick={() => void copyTextQuick(c.password!, 'Password')}
                            className="shrink-0 px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-black uppercase"
                          >
                            Copy
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Teacher Grade Lock + Pass-Around Student Entry Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setLockGrade((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border text-xs font-black transition-colors ${
                  lockGrade
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                }`}
              >
                {lockGrade ? <LockClosedIcon className="w-3.5 h-3.5" /> : <LockOpenIcon className="w-3.5 h-3.5" />}
                {lockGrade ? `Grade Locked: ${selectedGrade}` : 'Student Picks Grade'}
              </button>
              {lockGrade && (
                <select
                  aria-label="Locked class grade"
                  value={selectedGrade}
                  onChange={(e) => setSelectedGrade(e.target.value)}
                  className="min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground"
                >
                  {SINGLE_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => setRequirePhone((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border text-xs font-black transition-colors ${
                  requirePhone
                    ? 'border-amber-600 bg-amber-500/15 text-amber-900 dark:text-amber-200'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <PhoneIcon className="w-3.5 h-3.5" />
                {requirePhone ? 'WhatsApp No: Required' : 'WhatsApp No: Flexible'}
              </button>
              <button
                type="button"
                onClick={() => setInstantAccountMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border text-xs font-black transition-colors ${
                  instantAccountMode
                    ? 'border-emerald-600 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <ShieldCheckIcon className="w-3.5 h-3.5" />
                {instantAccountMode ? 'New Kids: Show Login Immediately' : 'New Kids: Queue for Review'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPaste((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border text-xs font-black uppercase tracking-wider transition-colors ${
                  showBulkPaste
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/20'
                }`}
              >
                <ClipboardDocumentListIcon className="w-4 h-4" />
                {showBulkPaste ? 'Hide Bulk Paste' : 'Bulk Paste List'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (passAroundMode) exitPassAroundMode();
                  else enterPassAroundMode();
                }}
                className={`inline-flex items-center gap-1.5 min-h-9 px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${
                  passAroundMode
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm'
                    : 'border border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20'
                }`}
              >
                <UserGroupIcon className="w-4 h-4" />
                {passAroundMode ? 'Exit Pass-Around Mode' : 'Student Pass-Around Mode'}
              </button>
            </div>
          </div>

          {/* Smart Bulk Paste Registration Assistant */}
          {!passAroundMode && showBulkPaste && (
            <div className="rounded-2xl border-2 border-primary/40 bg-primary/[0.04] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-primary">
                    Smart Bulk Registration Assistant
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Paste names from WhatsApp, Excel, or Notes — one per line (optional phone or grade on any line). Existing &amp; consent-form students auto-match with zero duplicates!
                  </p>
                </div>
                {parsedBulkPreview.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-black">
                    <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-primary">
                      {parsedBulkPreview.length} detected
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-800 dark:text-emerald-300">
                      {parsedBulkPreview.filter((p) => p.matched).length} auto-matched
                    </span>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                      {parsedBulkPreview.filter((p) => !p.matched).length} brand new
                    </span>
                  </div>
                )}
              </div>

              <textarea
                rows={5}
                aria-label="Bulk paste student names and optional parent phone numbers"
                value={bulkPasteText}
                onChange={(e) => setBulkPasteText(e.target.value)}
                placeholder={'1. Chinedu Okafor, 08031234567\n2. Amaka Eze - 08098765432\n3. Tunde Bello, Basic 2, 07011223344\n4. Grace Musa'}
                className="w-full rounded-xl border border-border bg-background p-3 text-xs sm:text-sm font-mono text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary"
              />

              {parsedBulkPreview.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border text-xs">
                  {parsedBulkPreview.slice(0, 20).map((item, idx) => (
                    <div key={`${item.full_name}-${idx}`} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10px] text-muted-foreground">{idx + 1}.</span>
                        <span className="font-bold text-foreground truncate">{item.full_name}</span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">{item.grade}</span>
                        {item.parent_phone && (
                          <span className="font-mono text-[10px] text-muted-foreground">{item.parent_phone}</span>
                        )}
                      </div>
                      {item.matched ? (
                        <span className="shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[9px] font-black text-emerald-800 dark:text-emerald-300">
                          {item.matched.consent_signed ? 'Consent Match ✓' : 'Existing ✓'}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[9px] font-black uppercase text-muted-foreground">
                          New
                        </span>
                      )}
                    </div>
                  ))}
                  {parsedBulkPreview.length > 20 && (
                    <p className="px-3 py-1.5 text-[10px] text-muted-foreground text-center">
                      +{parsedBulkPreview.length - 20} more parsed…
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBulkPasteText('');
                    setShowBulkPaste(false);
                  }}
                  className="min-h-10 px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={parsedBulkPreview.length === 0}
                  onClick={handleQueueBulkLines}
                  className="min-h-10 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-xs font-black uppercase tracking-wider shadow-sm"
                >
                  <PlusIcon className="w-4 h-4" />
                  Add {parsedBulkPreview.length} to Verification Queue →
                </button>
              </div>
            </div>
          )}

          {/* Fast Intake Entry Form (Paper-Sheet Replacement) */}
          <form
            onSubmit={handleIntakeSubmit}
            className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
              passAroundMode
                ? 'border-emerald-500/50 bg-emerald-500/[0.06]'
                : 'border-primary/25 bg-primary/[0.03]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-foreground">
                  {passAroundMode
                    ? '👋 Student Self-Entry — Type Your Name & Parent Phone'
                    : 'Quick Add Student to Live Class List'}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Full name appears on results &amp; report cards. Parent phone is{' '}
                  <strong className="text-foreground">optional</strong> (especially for Basic classes) — parents verify &amp; complete extra details when checking results.
                </p>
              </div>
              {passAroundMode && passAroundAddedCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 text-xs font-black text-white">
                  <CheckCircleIcon className="w-3.5 h-3.5" />
                  {passAroundAddedCount} added
                </span>
              )}
            </div>

            {lastAddedName && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span>
                  ✓ <strong>{lastAddedName}</strong> saved to {className}!{' '}
                  {passAroundMode ? 'Hand the device to the next classmate.' : 'Ready for the next student.'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className={`relative ${lockGrade ? 'sm:col-span-5' : 'sm:col-span-4'}`}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Student Full Name *
                  </label>
                  {selectedCandidate && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[9px] font-black text-emerald-800 dark:text-emerald-300">
                      <ShieldCheckIcon className="w-3 h-3" />
                      {selectedCandidate.parent_verified ? 'Already Verified ✓' : 'In System ✓'}
                    </span>
                  )}
                </div>
                <input
                  ref={nameInputRef}
                  type="text"
                  required
                  autoComplete="off"
                  value={fullName}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setSelectedCandidate(null);
                    setShowSuggestions(true);
                  }}
                  placeholder="Start typing name — existing students auto-suggest…"
                  className="w-full min-h-11 rounded-xl border border-border bg-background px-3.5 py-2 text-sm font-bold text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />

                {/* Smart Instant Suggestions & Auto-Fill Dropdown */}
                {showSuggestions && liveSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-primary/35 bg-card shadow-xl overflow-hidden divide-y divide-border">
                    <div className="px-3 py-1.5 bg-primary/5 text-[9px] font-black uppercase tracking-widest text-primary">
                      Already in system — tap to auto-fill &amp; skip re-verification
                    </div>
                    {liveSuggestions.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onMouseDown={(ev) => {
                          ev.preventDefault();
                          handleSelectCandidate(cand);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-muted/60 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black text-foreground truncate">{cand.full_name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {cand.in_this_class
                              ? 'Already in this class'
                              : cand.is_active
                              ? cand.section_class || 'Existing student'
                              : 'Previously archived (returning)'}
                            {cand.grade ? ` · ${cand.grade}` : ''}
                            {cand.parent_phone ? ` · ${cand.parent_phone}` : ''}
                          </p>
                        </div>
                        {cand.parent_verified ? (
                          <span className="shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[9px] font-black text-emerald-800 dark:text-emerald-300">
                            Verified ✓
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-black text-primary">
                            Auto-fill
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!lockGrade && (
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                    Grade / Class *
                  </label>
                  <select
                    aria-label="Student grade"
                    value={selectedGrade}
                    onChange={(e) => setSelectedGrade(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    {SINGLE_GRADES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className={lockGrade ? 'sm:col-span-4' : 'sm:col-span-3'}>
                <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                  Parent WhatsApp Number{requirePhone ? ' *' : ''}
                </label>
                <input
                  type="tel"
                  required={requirePhone}
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="0801 234 5678"
                  className="w-full min-h-11 rounded-xl border border-border bg-background px-3.5 py-2 text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className={lockGrade ? 'sm:col-span-3 flex items-end' : 'sm:col-span-2 flex items-end'}>
                <button
                  type="submit"
                  disabled={submitting || fullName.trim().length < 2}
                  className="w-full min-h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-45 px-4 py-2 text-xs font-black uppercase tracking-wider text-primary-foreground shadow-sm transition-colors"
                >
                  <PlusIcon className="w-4 h-4" />
                  Add &amp; Next
                </button>
              </div>
            </div>
            </form>

          {/* Teacher / Admin Post-Entry Smart Verification Queue (zero-lag collection → 1-click verify & save) */}
          {!passAroundMode && pendingQueue.length > 0 && (
            <div className="rounded-2xl border-2 border-primary/40 bg-primary/[0.04] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-primary">
                    Teacher / Admin Verification Queue ({pendingQueue.length} ready)
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Check the names, then save.{' '}
                    {queueSync === 'device' ? 'Kept on this phone only for now. It will be backed up when the internet returns.' : queueSync === 'saved' ? 'Backed up, and visible on your other devices.' : 'Backing up…'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {pendingQueue.some((r) => !r.matched_student_id && !r.is_new && sureLearner(r.full_name, directory, r.parent_phone)) && (
                    <button
                      type="button"
                      onClick={acceptAllSmartMatches}
                      className="min-h-10 px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-black uppercase tracking-wider shadow-sm"
                    >
                      Auto-Link All Matches
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`Clear all ${pendingQueue.length} unsaved entries from the queue?`)) {
                        setPendingQueue([]);
                      }
                    }}
                    className="min-h-10 px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-bold text-muted-foreground hover:text-foreground"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={committingBatch}
                    onClick={() => void handleCommitVerifiedQueue()}
                    className="min-h-10 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider shadow-sm"
                  >
                    <CheckCircleIcon className="w-4 h-4" />
                    {committingBatch ? 'Verifying & Saving…' : `Verify & Save All (${pendingQueue.length})`}
                  </button>
                </div>
              </div>

              <div className="max-h-96 overflow-y-auto space-y-2.5 pr-0.5">
                {pendingQueue.map((entry, i) => {
                  const bestMatch = !entry.matched_student_id && !entry.is_new
                    ? rankLearners(entry.full_name, directory, { phone: entry.parent_phone, limit: 1 })[0]
                    : undefined;
                  const smartSuggestion = bestMatch && bestMatch.level !== 'maybe' ? bestMatch.learner : null;
                  return (
                    <div key={entry.localId} className="rounded-xl border border-border bg-card p-3 shadow-sm space-y-2.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-black text-muted-foreground">
                          {i + 1}
                        </span>
                        <input
                          type="text"
                          aria-label={`Queued student name ${i + 1}`}
                          value={entry.full_name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPendingQueue((prev) =>
                              prev.map((row) => (row.localId === entry.localId ? { ...row, full_name: val } : row)),
                            );
                          }}
                          className="flex-1 min-w-0 h-10 rounded-lg border border-border bg-background px-3 text-sm font-bold text-foreground focus:outline-none focus:border-primary"
                        />
                        {entry.matched_student_id ? (
                          <button
                            type="button"
                            title="Matched to existing student — click to treat as brand new instead"
                            onClick={() =>
                              setPendingQueue((prev) =>
                                prev.map((row) =>
                                  row.localId === entry.localId
                                    ? { ...row, matched_student_id: null, matched_label: null, matched_verified: false }
                                    : row,
                                ),
                              )
                            }
                            className="shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-1 text-[10px] font-black text-emerald-800 dark:text-emerald-300"
                          >
                            {entry.matched_verified ? 'Verified ✓' : 'Existing ✓'}
                          </button>
                        ) : (
                          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[10px] font-black uppercase text-muted-foreground">
                            New
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${entry.full_name} from queue`}
                          onClick={() =>
                            setPendingQueue((prev) => prev.filter((row) => row.localId !== entry.localId))
                          }
                          className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-rose-600 hover:border-rose-500/40"
                        >
                          <XMarkIcon className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-0 sm:pl-8">
                        <select
                          aria-label={`Queued student grade ${i + 1}`}
                          value={entry.grade}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPendingQueue((prev) =>
                              prev.map((row) => (row.localId === entry.localId ? { ...row, grade: val } : row)),
                            );
                          }}
                          className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs font-bold text-foreground"
                        >
                          {SINGLE_GRADES.map((g) => (
                            <option key={g} value={g}>{g}</option>
                          ))}
                        </select>
                        <input
                          type="tel"
                          aria-label={`Queued parent phone ${i + 1}`}
                          value={entry.parent_phone}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPendingQueue((prev) =>
                              prev.map((row) => (row.localId === entry.localId ? { ...row, parent_phone: val } : row)),
                            );
                          }}
                          placeholder="Parent WhatsApp (e.g. 0801 234 5678)"
                          className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs font-mono text-foreground"
                        />
                      </div>

                      {/* Smart Duplicate / Existing-Student Suggestion */}
                      {smartSuggestion && (
                        <div className="sm:ml-8 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px]">
                          <span className="text-amber-950 dark:text-amber-200 font-semibold">
                            Match found: <strong>{smartSuggestion.full_name}</strong> ({smartSuggestion.grade || smartSuggestion.section_class || 'In school'})
                            {bestMatch ? ` · ${bestMatch.reason}` : ''}
                          </span>
                          <button type="button" className="min-h-9 px-2 text-xs font-bold text-foreground underline"
                            onClick={() => setPendingQueue((prev) => prev.map((row) => (row.localId === entry.localId ? { ...row, is_new: true } : row)))}>
                            Different learner
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingQueue((prev) =>
                                prev.map((row) =>
                                  row.localId === entry.localId
                                    ? {
                                        ...row,
                                        full_name: smartSuggestion.full_name,
                                        parent_phone: row.parent_phone || smartSuggestion.parent_phone || '',
                                        matched_student_id: smartSuggestion.id,
                                        matched_label: smartSuggestion.grade || smartSuggestion.section_class || 'Existing',
                                        matched_verified: smartSuggestion.parent_verified,
                                      }
                                    : row,
                                ),
                              )
                            }
                            className="shrink-0 rounded-md bg-amber-800 hover:bg-amber-900 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white"
                          >
                            Link &amp; Auto-Fill
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Teacher / Admin Live List + WhatsApp Export (hidden in Pass-Around Mode!) */}
          {!passAroundMode && (
            <div className="space-y-3">
              {/* Accurate Headcount + WhatsApp / Admin Export Bar */}
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-lg bg-card border border-border px-3 py-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Count</p>
                    <p className="text-lg font-black text-foreground">{students.length}</p>
                  </div>
                  <div className="rounded-lg bg-card border border-emerald-500/30 px-3 py-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">WhatsApp Ready</p>
                    <p className="text-lg font-black text-emerald-700 dark:text-emerald-400">{withPhoneCount} <span className="text-[11px] font-bold text-muted-foreground">({verifiedCount} verified)</span></p>
                  </div>
                  <div className="rounded-lg bg-card border border-amber-500/30 px-3 py-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">Old Session</p>
                    <p className="text-lg font-black text-amber-800 dark:text-amber-300">{carryoverStudents.length}</p>
                  </div>
                  <div className="rounded-lg bg-card border border-border px-3 py-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Withdrawn (Safe)</p>
                    <p className="text-lg font-black text-muted-foreground">{formerStudents.length}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={downloadWhatsAppVCard}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-white shadow-sm"
                  >
                    <PhoneIcon className="w-3.5 h-3.5" />
                    WhatsApp (.vcf)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ok = openClassIntakeLetterheadPdf({
                        className,
                        schoolName,
                        currentSession,
                        classGradeKey: lockGrade ? selectedGrade : classGradeKey,
                        students: filteredStudents,
                        withdrawnCount: formerStudents.length,
                      });
                      if (!ok) toast.error('Allow pop-ups to open the letterhead PDF preview.');
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-primary-foreground shadow-sm"
                  >
                    <PrinterIcon className="w-3.5 h-3.5" />
                    Letterhead PDF
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowExportMenu((v) => !v)}
                      aria-expanded={showExportMenu}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card hover:bg-muted px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-foreground"
                    >
                      <CloudArrowDownIcon className="w-3.5 h-3.5" />
                      More Exports ▾
                    </button>
                    {showExportMenu && (
                      <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 w-56 rounded-xl border border-border bg-card shadow-xl py-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            exportIntakeCsv();
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted flex items-center gap-2"
                        >
                          <CloudArrowDownIcon className="w-4 h-4 text-primary" />
                          Attendance / Admin CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            void copyWhatsAppNumbers();
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted flex items-center gap-2"
                        >
                          <ClipboardDocumentListIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                          Copy WhatsApp Numbers
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            void copyGroupWelcomeMessage();
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted flex items-center gap-2"
                        >
                          <PhoneIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                          Copy Group Welcome Post
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowExportMenu(false);
                            void copyResultsBroadcast();
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-bold text-foreground hover:bg-muted flex items-center gap-2"
                        >
                          <CheckCircleIcon className="w-4 h-4 text-primary" />
                          Copy Results &amp; Verify Post
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Search, Organize & Filter Controls */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="search"
                    aria-label="Search class intake list"
                    value={sheetSearch}
                    onChange={(e) => setSheetSearch(e.target.value)}
                    placeholder="Search student name or parent phone…"
                    className="flex-1 min-h-9 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground"
                  />
                  <select
                    aria-label="Sort class intake list"
                    value={sheetSort}
                    onChange={(e) => setSheetSort(e.target.value as any)}
                    className="min-h-9 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground"
                  >
                    <option value="name">Sort: Name A–Z</option>
                    <option value="grade">Sort: Grade</option>
                    <option value="phone">Sort: Phone Status</option>
                    <option value="session">Sort: Old Session First</option>
                  </select>
                </div>
                {/* Multi-Grade Section Filter Chips (e.g. Basic 1 | Basic 2 | Basic 3) */}
                {distinctSectionGrades.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground shrink-0 pr-1">
                      Grades:
                    </span>
                    <button
                      type="button"
                      onClick={() => setGradeFilter('all')}
                      className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                        gradeFilter === 'all'
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      All Grades ({students.length})
                    </button>
                    {distinctSectionGrades.map((g) => {
                      const count = students.filter((s) => (canonicalGrade(s.grade) || String(s.grade || '').trim()) === g).length;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGradeFilter(g)}
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                            gradeFilter === g
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {g} ({count})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {([
                    { id: 'all', label: `All Active (${students.length})` },
                    { id: 'missing_phone', label: `Missing Phone (${Math.max(0, students.length - withPhoneCount)})` },
                    { id: 'pending_verify', label: `Pending Verify (${Math.max(0, withPhoneCount - verifiedCount)})` },
                    { id: 'verified', label: `Verified (${verifiedCount})` },
                    ...(carryoverStudents.length > 0 ? [{ id: 'old_session', label: `Old Session (${carryoverStudents.length})` }] : []),
                  ] as Array<{ id: typeof sheetFilter; label: string }>).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setSheetFilter(pill.id)}
                      className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                        sheetFilter === pill.id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Digital Intake List */}
              {filteredStudents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                  {students.length === 0
                    ? `No students in ${className} yet. Start adding names above — they automatically populate the live class list and WhatsApp contact sheet.`
                    : 'No students match your current filter.'}
                </div>
              ) : (
                <div className="max-h-96 overflow-y-auto rounded-xl border border-border divide-y divide-border">
                  {filteredStudents.map((s, idx) => {
                    const isEditing = editingPhoneId === s.id;
                    const hasPhone = Boolean(formatWhatsAppDigits(s.parent_phone));
                    const waHref = buildParentWhatsAppHref(s);
                    return (
                      <div
                        key={s.id}
                        className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-card hover:bg-muted/20"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[11px] font-mono text-muted-foreground w-6 shrink-0">
                            {idx + 1}.
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-foreground truncate">
                                {s.full_name}
                              </span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-black text-muted-foreground">
                                {s.grade || classGradeKey || '—'}
                              </span>
                              {s.session_status === 'carryover_unconfirmed' && (
                                <span className="rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800 dark:text-amber-300">
                                  Old Session
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pl-8 sm:pl-0 flex-wrap">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="tel"
                                aria-label={`Parent phone for ${s.full_name}`}
                                value={editingPhoneValue}
                                onChange={(e) => setEditingPhoneValue(e.target.value)}
                                placeholder="0801 234 5678"
                                autoFocus
                                className="h-8 w-36 rounded-lg border border-primary bg-background px-2 text-xs font-mono text-foreground"
                              />
                              <button
                                type="button"
                                disabled={savingPhoneId === s.id}
                                onClick={() => void handleInlinePhoneSave(s.id)}
                                className="h-8 px-2.5 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase"
                              >
                                {savingPhoneId === s.id ? '…' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPhoneId(null)}
                                className="h-8 px-2 rounded-lg border border-border text-[10px] font-bold text-muted-foreground"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPhoneId(s.id);
                                  setEditingPhoneValue(s.parent_phone || '');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background hover:border-primary/50 px-2.5 py-1 text-xs font-mono text-foreground transition-colors"
                              >
                                <PhoneIcon className="w-3 h-3 text-muted-foreground" />
                                {s.parent_phone || 'Add phone'}
                              </button>

                              {waHref && (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Send WhatsApp message to parent of ${s.full_name}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2 py-1 text-[10px] font-black uppercase tracking-wider text-white"
                                >
                                  WhatsApp
                                </a>
                              )}

                              {s.parent_verified ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                                  <ShieldCheckIcon className="w-3 h-3" />
                                  Verified
                                </span>
                              ) : hasPhone ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300">
                                  Pending Verify
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-muted-foreground">
                                  Optional
                                </span>
                              )}
                            </>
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
      )}

      {/* TAB 2: OLD VS NEW SESSION COHORT CLEANUP */}
      {tab === 'hygiene' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className={`rounded-xl border p-3.5 text-xs space-y-1 ${
            carryoverStudents.length > 0
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200'
          }`}>
            <p className="font-black uppercase tracking-wider">
              {carryoverStudents.length > 0
                ? `${carryoverStudents.length} Prior-Session Student${carryoverStudents.length === 1 ? '' : 's'} Mixed Into ${className}`
                : `✓ ${className} is 100% Clean for ${currentSession}`}
            </p>
            <p className="opacity-90">
              {carryoverStudents.length > 0
                ? isEntryClass
                  ? `${className} is a fresh-intake entry class. Move last session's set up to the next class or archive them cleanly (all past results stay safe) so only new ${currentSession} students remain here.`
                  : `Separate last session's students from this session's new/confirmed students: Promote them to the next class, Archive anyone who left, or Confirm returning students.`
                : `Every student currently on this roster is confirmed for ${currentSession}. You can still select students below if you need to promote or archive anyone.`}
            </p>
          </div>

          {/* 1-Click Clean Slate Smart Decision Wizard (zero manual ticking!) */}
          {carryoverStudents.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {destinationClasses.length > 0 && (
                <button
                  type="button"
                  disabled={hygieneBusy !== null}
                  onClick={() => void runCohortHygiene('promote_to_class', carryoverStudents.map((s) => s.id))}
                  className="text-left rounded-xl border-2 border-primary/40 bg-primary/[0.06] hover:bg-primary/10 p-3.5 transition-all disabled:opacity-40 space-y-1"
                >
                  <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                    {isEntryClass ? '★ Recommended · Clean Slate' : '1-Click Promote All Old Set'}
                  </p>
                  <p className="text-sm font-black text-foreground">
                    Move {carryoverStudents.length} → {destinationClasses.find((c) => c.id === destClassId)?.name || 'Next Class'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Upgrades grades &amp; switches exams to next class, leaving {className} spotless for {currentSession}.
                  </p>
                </button>
              )}
              <button
                type="button"
                disabled={hygieneBusy !== null}
                onClick={() => void runCohortHygiene('archive_old', carryoverStudents.map((s) => s.id))}
                className="text-left rounded-xl border-2 border-rose-500/35 bg-rose-500/[0.05] hover:bg-rose-500/10 p-3.5 transition-all disabled:opacity-40 space-y-1"
              >
                <p className="text-[10px] font-black uppercase tracking-widest text-rose-700 dark:text-rose-400">
                  Start 100% Clean Slate
                </p>
                <p className="text-sm font-black text-foreground">
                  Archive All {carryoverStudents.length} Old-Session Students
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Clears {className} immediately. Past results stay safe &amp; anyone who returns can be reinstated in 1 click.
                </p>
              </button>
              <button
                type="button"
                disabled={hygieneBusy !== null}
                onClick={() => void runCohortHygiene('confirm_current', carryoverStudents.map((s) => s.id))}
                className="text-left rounded-xl border-2 border-emerald-500/35 bg-emerald-500/[0.05] hover:bg-emerald-500/10 p-3.5 transition-all disabled:opacity-40 space-y-1"
              >
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-800 dark:text-emerald-300">
                  Same Set Returning
                </p>
                <p className="text-sm font-black text-foreground">
                  Confirm All {carryoverStudents.length} for {currentSession}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Keeps everyone in {className} and marks them active for this session&apos;s attendance &amp; reports.
                </p>
              </button>
            </div>
          )}

          {/* Bulk Action Bar */}
          <div className="rounded-xl border border-border bg-muted/40 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedHygieneIds(new Set(carryoverStudents.map((s) => s.id)))}
                className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/20"
              >
                Select All Old Session ({carryoverStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedHygieneIds(new Set(students.map((s) => s.id)))}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-[11px] font-bold text-foreground hover:bg-muted"
              >
                Select All ({students.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedHygieneIds(new Set())}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-[11px] font-bold text-muted-foreground hover:text-foreground"
              >
                Clear ({selectedHygieneIds.size})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {destinationClasses.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Destination class for promotion"
                    value={destClassId}
                    onChange={(e) => setDestClassId(e.target.value)}
                    className="min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground max-w-[190px]"
                  >
                    {destinationClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        → {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={hygieneBusy !== null || selectedHygieneIds.size === 0}
                    onClick={() => void runCohortHygiene('promote_to_class')}
                    className="min-h-9 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[11px] font-black uppercase tracking-wider"
                  >
                    {hygieneBusy === 'promote_to_class' ? 'Moving…' : 'Promote Selected'}
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={hygieneBusy !== null || selectedHygieneIds.size === 0}
                onClick={() => void runCohortHygiene('confirm_current')}
                className="min-h-9 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-[11px] font-black uppercase tracking-wider"
              >
                {hygieneBusy === 'confirm_current' ? 'Saving…' : `Confirm Returning (${currentSession})`}
              </button>

              <button
                type="button"
                disabled={hygieneBusy !== null || selectedHygieneIds.size === 0}
                onClick={() => void runCohortHygiene('archive_old')}
                className="min-h-9 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-40 text-white text-[11px] font-black uppercase tracking-wider"
              >
                {hygieneBusy === 'archive_old' ? 'Archiving…' : 'Archive Old Set'}
              </button>

              {/* Fix stale entry grades (e.g. consent-form JSS 1 stuck after moving to JSS 2) */}
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Target grade for upgrade"
                  value={upgradeTargetGrade}
                  onChange={(e) => setUpgradeTargetGrade(e.target.value)}
                  className="min-h-9 rounded-lg border border-border bg-card px-2 py-1 text-xs font-bold text-foreground"
                >
                  {SINGLE_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={hygieneBusy !== null || selectedHygieneIds.size === 0}
                  onClick={() => void runCohortHygiene('sync_grades_to_class')}
                  className="min-h-9 px-3 py-1.5 rounded-lg border border-primary bg-primary/10 hover:bg-primary/20 disabled:opacity-40 text-primary text-[11px] font-black uppercase tracking-wider"
                >
                  {hygieneBusy === 'sync_grades_to_class' ? 'Upgrading…' : 'Upgrade Grade'}
                </button>
              </div>
            </div>
          </div>

          {/* Split List: Prior Session vs Active Current Session */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Prior Session / Unconfirmed */}
            <div className="rounded-xl border border-amber-500/35 overflow-hidden">
              <div className="bg-amber-500/10 px-3.5 py-2 border-b border-amber-500/25 flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">
                  Prior Session / Unconfirmed ({carryoverStudents.length})
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-border bg-card">
                {carryoverStudents.length === 0 ? (
                  <p className="p-4 text-xs text-muted-foreground text-center">
                    No unconfirmed prior-session students in this class.
                  </p>
                ) : (
                  carryoverStudents.map((s) => {
                    const checked = selectedHygieneIds.has(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer hover:bg-muted/30"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedHygieneIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(s.id)) next.delete(s.id);
                                else next.add(s.id);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-amber-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{s.full_name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {s.grade || '—'} · Added {s.created_at ? new Date(s.created_at).toLocaleDateString() : 'earlier'}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {s.parent_phone || 'No phone'}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Active This Session */}
            <div className="rounded-xl border border-emerald-500/35 overflow-hidden">
              <div className="bg-emerald-500/10 px-3.5 py-2 border-b border-emerald-500/25 flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                  Active This Session · {currentSession} ({currentSessionStudents.length})
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-border bg-card">
                {currentSessionStudents.length === 0 ? (
                  <p className="p-4 text-xs text-muted-foreground text-center">
                    No students confirmed for {currentSession} yet.
                  </p>
                ) : (
                  currentSessionStudents.map((s) => {
                    const checked = selectedHygieneIds.has(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer hover:bg-muted/30"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedHygieneIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(s.id)) next.delete(s.id);
                                else next.add(s.id);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-emerald-700 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{s.full_name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {s.grade || '—'} · Confirmed {currentSession}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {s.parent_phone || 'No phone'}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DEDICATED ADOPT RETURNING STUDENTS & SAFE ARCHIVE */}
      {tab === 'adopt' && (
        <div className="p-4 sm:p-5 space-y-4">
          {/* 1-Click Migrate / Adopt Students from Previous Classes or Archive into THIS Class */}
          <div className="rounded-xl border border-primary/35 bg-primary/[0.03] overflow-hidden">
            <div className="bg-primary/10 px-3.5 py-2.5 border-b border-primary/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-black uppercase tracking-wider text-primary">
                  Migrate / Adopt Returning Students Into {className}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Pull students from last session&apos;s class or archive directly into {className} — automatically upgrades their grade, syncs CBT exams to this class, and preserves past results.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  aria-label="Grade for adopted students"
                  value={adoptGrade}
                  onChange={(e) => setAdoptGrade(e.target.value)}
                  className="min-h-9 rounded-lg border border-border bg-card px-2 py-1 text-xs font-bold text-foreground"
                >
                  {SINGLE_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={adoptingBusy || adoptSelectedIds.size === 0}
                  onClick={() => void handleAdoptIntoThisClass()}
                  className="min-h-9 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[11px] font-black uppercase tracking-wider shadow-sm"
                >
                  {adoptingBusy ? 'Migrating…' : `Adopt Selected (${adoptSelectedIds.size})`}
                </button>
              </div>
            </div>
            <div className="p-3 space-y-2.5 bg-card">
              {suggestedIncomingStudents.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.06] px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdoptFeederOnly((v) => !v)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                        adoptFeederOnly
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-emerald-600/40 bg-card text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/15'
                      }`}
                    >
                      ★ Suggested from {suggestedFeederGrades.join(' / ')} ({suggestedIncomingStudents.length})
                    </button>
                    <span className="text-[11px] text-muted-foreground">
                      Likely incoming students ready for {className}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAdoptFeederOnly(true);
                      setAdoptSelectedIds(new Set(suggestedIncomingStudents.map((s) => s.id)));
                    }}
                    className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white"
                  >
                    Select All {suggestedIncomingStudents.length} Suggested
                  </button>
                </div>
              )}
              <input
                type="search"
                aria-label="Search school students to migrate into this class"
                value={adoptSearch}
                onChange={(e) => setAdoptSearch(e.target.value)}
                placeholder="Search any student in this school by name, previous class, or grade (e.g. JSS 1, Basic 1)…"
                className="w-full min-h-9 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground"
              />
              {adoptableSchoolStudents.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">
                  {adoptSearch ? 'No matching school students outside this class.' : 'All active school students are already in this class.'}
                </p>
              ) : (
                <div className="max-h-52 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                  {adoptableSchoolStudents.map((c) => {
                    const checked = adoptSelectedIds.has(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-muted/30"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setAdoptSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(c.id)) next.delete(c.id);
                                else next.add(c.id);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-primary shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{c.full_name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">
                              {c.is_active ? (c.section_class || 'Other class') : 'Archived / Unassigned'}
                              {c.grade ? ` · Currently ${c.grade}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {c.parent_phone || 'No phone'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Withdrawn / Safe Archive (Excluded from active counts & reports, 1-click Reinstate if they return) */}
          {formerStudents.length > 0 && (
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="bg-muted/50 px-3.5 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  Withdrawn / Safe Archive ({formerStudents.length}) — Excluded from Active Counts &amp; Reports
                </span>
                <span className="text-[10px] font-semibold text-muted-foreground">
                  Records &amp; past results preserved · 1-click restore if they return
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-border bg-card">
                {formerStudents.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-muted/20"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-muted-foreground truncate">{s.full_name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {s.grade || '—'} · {s.parent_phone || 'No phone'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={reinstatingId === s.id}
                      onClick={() => void handleReinstateStudent(s)}
                      className="shrink-0 inline-flex items-center rounded-lg border border-emerald-600/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 disabled:opacity-40"
                    >
                      {reinstatingId === s.id ? 'Restoring…' : 'Reinstate'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
        </div>
      </div>
    </div>
  );

  if (portalMounted && typeof document !== 'undefined') {
    return createPortal(panelContent, document.body);
  }
  return panelContent;
}

export default ClassIntakeAndSessionPanel;
