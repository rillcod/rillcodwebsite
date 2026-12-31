'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  ArrowLeftIcon,
  ArrowsPointingOutIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  LockClosedIcon,
  LockOpenIcon,
  PhoneIcon,
  ShieldCheckIcon,
  XMarkIcon,
} from '@/lib/icons';
import { SINGLE_GRADES, canonicalGrade, parseBandLabel } from '@/lib/classes/naming';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { maskPhone, rankLearners, sureLearner } from '@/lib/students/learner-match';
import { mergeQueues } from '@/lib/classes/intake-queue';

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
  classGradeKey?: string | null;
  classGradeBand?: string | null;
  currentSession: string;
  students: IntakeStudentRow[];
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
  lockGrade?: boolean;
  selectedGrade?: string;
  requirePhone?: boolean;
  instantAccountMode?: boolean;
  issuedLogins?: IssuedStudentLogin[];
  checkedInLog?: CheckedInLogEntry[];
  passAroundAddedCount?: number;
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

export function ClassIntakeAndSessionPanel({
  classId,
  className,
  classGradeKey,
  classGradeBand,
  currentSession,
  students,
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
  // Kid-friendly Pass-Around Mode (full-screen zero-distraction classroom kiosk!)
  const [passAroundMode, setPassAroundMode] = useState(false);
  const [passAroundAddedCount, setPassAroundAddedCount] = useState<number>(() =>
    typeof persistedState.passAroundAddedCount === 'number' ? persistedState.passAroundAddedCount : 0,
  );
  const [kioskCelebration, setKioskCelebration] = useState<string | null>(null);
  const [acknowledgeCandidate, setAcknowledgeCandidate] = useState<DirectoryCandidate | null>(null);
  const [ackPhoneOverride, setAckPhoneOverride] = useState<string>('');
  const [editingAckPhone, setEditingAckPhone] = useState<boolean>(false);
  const [ackGradeOverride, setAckGradeOverride] = useState<string>('');
  const [showKioskState, setShowKioskState] = useState(false);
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
        setPassAroundAddedCount((c) => c + 1);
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
    setKioskCelebration(cand.full_name);
    setTimeout(() => {
      setKioskCelebration(null);
      kioskInputRef.current?.focus();
    }, 1150);
  };

  // Quick intake form + Smart Autocomplete + Zero-Lag Teacher Verification Queue
  const queueStorageKey = `rillcod:intake-queue:${classId}`;
  const [directory, setDirectory] = useState<DirectoryCandidate[]>([]);
  const [fullName, setFullName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [selectedCandidate, setSelectedCandidate] = useState<DirectoryCandidate | null>(null);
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
      if (!confirm(`${pendingQueue.length} ${pendingQueue.length === 1 ? 'name is' : 'names are'} not saved yet. Close anyway? They wait here until you come back.`)) {
        return;
      }
    } else if (issuedLogins.length > 0) {
      if (!confirm('Have you copied the new logins? Close now?')) {
        return;
      }
    }
    onClose();
  };

  const liveSuggestions = useMemo(
    () => findSmartCandidateMatches(fullName, directory, 5),
    [fullName, directory],
  );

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

  // Smart submit:
  // - Matched existing / consent student → 0ms queue (no re-verification)
  // - Brand-new student when instantAccountMode is ON → creates account immediately & shows giant copyable Username + Password!
  // - Otherwise → 0ms queue for teacher post-entry verification
  const handleIntakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      toast.error('Please enter the student full name.');
      kioskInputRef.current?.focus();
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
    const unsure = !matched && rankLearners(trimmed, directory, { phone: parentPhone, limit: 1, lookalikes: true })[0]?.level === 'likely';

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
      toast.info(`${trimmed} is already waiting to be checked.`);
      setFullName('');
      setParentPhone('');
      setKioskPickedGrade('');
      setSelectedCandidate(null);
      setTimeout(() => kioskInputRef.current?.focus(), 20);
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
    if (passAroundMode) {
      setPassAroundAddedCount((c) => c + 1);
      setKioskCelebration(entry.full_name);
      setTimeout(() => {
        setKioskCelebration(null);
        kioskInputRef.current?.focus();
      }, 1150);
    } else {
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
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Batch verification failed.');
    } finally {
      setCommittingBatch(false);
      setSubmitting(false);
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
      <div className="sticky top-0 z-50 shrink-0 border-b border-border bg-card" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}>
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 pb-2">
          <button type="button" onClick={handleSafeClose} aria-label="Go back to class" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-muted px-4 text-sm font-bold text-foreground">
            <ArrowLeftIcon className="h-4 w-4" /> Back
          </button>
          <p className="min-w-0 break-words text-base font-bold text-foreground">{className}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
          <section className="rounded-2xl border border-emerald-600/40 bg-emerald-500/10 p-4 sm:p-5">
            <h2 className="text-lg font-bold text-foreground">Learners sign in on this phone</h2>
            <p className="mt-1 text-sm text-foreground">Press Start and pass the phone round. Each learner finds or types their own name, then gives it to the next one.</p>
            <div className="mt-3 divide-y divide-border rounded-xl border border-border bg-card px-3">
              <label className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 py-2 text-sm font-semibold text-foreground">
                Class in school
                <select value={lockGrade ? selectedGrade : ''} onChange={(e) => { setLockGrade(Boolean(e.target.value)); if (e.target.value) setSelectedGrade(e.target.value); }} className="min-h-11 rounded-lg border border-border bg-background px-2 text-base text-foreground sm:text-sm">
                  <option value="">Each learner chooses</option>
                  {[...new Set([...sectionGrades, ...SINGLE_GRADES])].map((g) => <option key={g} value={g}>All {g}</option>)}
                </select>
              </label>
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-2 text-sm font-semibold text-foreground">
                A parent number must be given
                <input type="checkbox" checked={requirePhone} onChange={(e) => setRequirePhone(e.target.checked)} className="h-6 w-6 shrink-0 accent-emerald-700" />
              </label>
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-2 text-sm font-semibold text-foreground">
                <span>I check the names before they are saved
                  <span className="block font-normal text-muted-foreground">{instantAccountMode ? 'Off: a new learner sees their login at once.' : 'On: the names wait here for you.'}</span>
                </span>
                <input type="checkbox" checked={!instantAccountMode} onChange={(e) => setInstantAccountMode(!e.target.checked)} className="h-6 w-6 shrink-0 accent-emerald-700" />
              </label>
            </div>
            <button type="button" onClick={enterPassAroundMode} className="mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-5 text-base font-bold text-white hover:bg-emerald-800 sm:w-auto">Start</button>
            {checkedInLog.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{checkedInLog.length} signed in on this phone so far.</p>}
          </section>

          {/* Teacher / Admin Post-Entry Smart Verification Queue (zero-lag collection → 1-click verify & save) */}
          {!passAroundMode && pendingQueue.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-bold text-foreground">{pendingQueue.length} {pendingQueue.length === 1 ? 'name' : 'names'} to check</h2>
                  <p className="mt-0.5 text-sm text-foreground">
                    Check the names, then save.{' '}
                    {queueSync === 'device' ? 'Kept on this phone only for now. It will be backed up when the internet returns.' : queueSync === 'saved' ? 'Backed up, and visible on your other devices.' : 'Backing up…'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {pendingQueue.some((r) => !r.matched_student_id && !r.is_new && sureLearner(r.full_name, directory, r.parent_phone)) && (
                    <button
                      type="button"
                      onClick={acceptAllSmartMatches}
                      className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground"
                    >
                      Use the names we already have
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`Remove all ${pendingQueue.length} names? They have not been saved.`)) {
                        setPendingQueue([]);
                      }
                    }}
                    className="min-h-11 rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Remove all
                  </button>
                  <button
                    type="button"
                    disabled={committingBatch}
                    onClick={() => void handleCommitVerifiedQueue()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircleIcon className="w-4 h-4" />
                    {committingBatch ? 'Saving…' : `Save ${pendingQueue.length === 1 ? 'this name' : `all ${pendingQueue.length}`}`}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {pendingQueue.map((entry, i) => {
                  const bestMatch = !entry.matched_student_id && !entry.is_new
                    ? rankLearners(entry.full_name, directory, { phone: entry.parent_phone, limit: 1, lookalikes: true })[0]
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
                          className="flex-1 min-w-0 h-11 rounded-lg border border-border bg-background px-3 text-base sm:text-sm font-bold text-foreground focus:outline-none focus:border-primary"
                        />
                        {entry.matched_student_id ? (
                          <button
                            type="button"
                            title="Press if this is a different learner"
                            onClick={() =>
                              setPendingQueue((prev) =>
                                prev.map((row) =>
                                  row.localId === entry.localId
                                    ? { ...row, matched_student_id: null, matched_label: null, matched_verified: false }
                                    : row,
                                ),
                              )
                            }
                            className="min-h-11 shrink-0 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-300"
                          >
                            We have them ✓
                          </button>
                        ) : (
                          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">
                            New
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${entry.full_name} from queue`}
                          onClick={() =>
                            setPendingQueue((prev) => prev.filter((row) => row.localId !== entry.localId))
                          }
                          className="shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-rose-600 hover:border-rose-500/40"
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
                          className="h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-semibold text-foreground sm:text-sm"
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
                          placeholder="Parent number"
                          className="h-11 w-full rounded-lg border border-border bg-background px-3 text-base text-foreground sm:text-sm"
                        />
                      </div>

                      {/* Smart Duplicate / Existing-Student Suggestion */}
                      {smartSuggestion && (
                        <div className="sm:ml-8 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-sm">
                          <span className="text-amber-950 dark:text-amber-200 font-semibold">
                            Is this <strong>{smartSuggestion.full_name}</strong> ({smartSuggestion.grade || smartSuggestion.section_class || 'in this school'})?
                            {bestMatch ? ` · ${bestMatch.reason}` : ''}
                          </span>
                          <button type="button" className="min-h-11 px-3 text-sm font-bold text-foreground"
                            onClick={() => setPendingQueue((prev) => prev.map((row) => (row.localId === entry.localId ? { ...row, is_new: true } : row)))}>
                            No, someone else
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
                            className="min-h-11 shrink-0 rounded-xl bg-amber-800 px-4 text-sm font-bold text-white hover:bg-amber-900"
                          >
                            Yes
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {issuedLogins.length > 0 && (
            <section className="rounded-2xl border border-emerald-600/40 bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">Logins to give out ({issuedLogins.length})</h2>
                <span className="flex gap-4">
                  <button type="button" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary" onClick={() => void copyTextQuick(issuedLogins.map((c, i) => `${i + 1}. ${c.full_name}${c.grade ? ` (${c.grade})` : ''}: ${c.email} / ${c.password || 'password not changed'} / RC ${c.rc_code}`).join('\n'), 'the logins')}>Copy all</button>
                  <button type="button" className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground" onClick={() => setIssuedLogins([])}>Clear</button>
                </span>
              </div>
              <ul className="divide-y divide-border">
                {issuedLogins.map((c) => (
                  <li key={c.student_id} className="py-2 text-sm text-foreground">
                    <p className="font-bold">{c.full_name}</p>
                    <p className="break-all text-muted-foreground">{c.email} · {c.password ? <b className="text-foreground">{c.password}</b> : 'password not changed'} · {c.rc_code}</p>
                  </li>
                ))}
              </ul>
            </section>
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
