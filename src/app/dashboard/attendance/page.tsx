// @refresh reset
'use client';

import { allRows } from '@/lib/supabase/fetch-all-rows';
import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { NeedsHelp } from '@/components/attendance/NeedsHelp';
import { TaughtInLesson, useClassTopics } from '@/components/curriculum/TaughtInLesson';
import { schemeCoverage } from '@/lib/academic/term-scheme';
import {
  ClipboardDocumentCheckIcon, UserGroupIcon, CheckCircleIcon, XCircleIcon,
  ClockIcon, ExclamationCircleIcon, PlusIcon, ChevronDownIcon, CheckIcon,
  ArrowPathIcon, ArrowLeftIcon, PrinterIcon, TableCellsIcon, ChartPieIcon,
  CalendarIcon, CalendarDaysIcon, SparklesIcon,
} from '@/lib/icons';
import { useSearchParams, useRouter } from 'next/navigation';
import MobilePageHero from '@/components/mobile/MobilePageHero';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { buildSessionSuggestion, reusePreviousAttendanceStatuses, sortSessionsNewestFirst } from '@/lib/attendance/predictive-entry';
import { attendanceRate } from '@/lib/attendance/policy';
import { pickTimetableSessionForMeeting, schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

// Extract a scannable student code from a QR value. Handles the current card URL
// (/result-check/RC-XXXXXXXX), the older /verify and /student/<uuid> URLs, and a bare
// RC- code or raw UUID — so every card generation scans into attendance.
function extractScanCode(raw: string): string | null {
  if (!raw) return null;
  const url = raw.match(/\/(?:result-check|verify|student)\/([^/?#\s]+)/i);
  if (url) return decodeURIComponent(url[1]);
  const rc = raw.match(/\bRC-[A-Za-z0-9]{8}\b/);
  if (rc) return rc[0];
  const uuid = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuid) return uuid[0];
  return null;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  present: { label: 'Present', color: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30', icon: CheckCircleIcon },
  absent: { label: 'Absent', color: 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30', icon: XCircleIcon },
  late: { label: 'Late', color: 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30', icon: ClockIcon },
  excused: { label: 'Excused', color: 'bg-primary/20 text-primary border-primary/30', icon: ExclamationCircleIcon },
};

export default function AttendancePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
        <div className="w-10 h-10 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <AttendanceContent />
    </Suspense>
  );
}

function AttendanceContent() {
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const searchParams = useSearchParams();
  const isMinimal = searchParams.get('minimal') === 'true';
  const router = useRouter();
  const rawClassId = searchParams.get('class_id');
  const classIdFromQuery = React.useMemo(() => rawClassId, [rawClassId]);
  const teachingTopicFromQuery = searchParams.get('topic');
  const sessionIdFromQuery = searchParams.get('session_id');
  const teachingSessionFromQuery = Number(searchParams.get('session') || 1);
  const isManager = profile?.role === 'admin' || profile?.role === 'teacher';
  const isSchoolRole = profile?.role === 'school';
  const isCanMark = isManager;
  const [activeTab, setActiveTab] = useState<'mark' | 'log'>(isCanMark ? 'mark' : 'log');
  const [classes, setClasses] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSession, setSelectedSession] = useState<string>('');
  const [students, setStudents] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<Record<string, { status: string; notes: string }>>({});

  // History matrix state
  const [fullAttendanceData, setFullAttendanceData] = useState<any[]>([]);
  const [unconfirmedStudents, setUnconfirmedStudents] = useState<any[]>([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // The register was saved before, now or on another day.
  const [registerTaken, setRegisterTaken] = useState(false);
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [pageMessage, setPageMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [reusingPattern, setReusingPattern] = useState(false);

  // Student: own attendance
  const [myAttendance, setMyAttendance] = useState<any[]>([]);

  // New session form
  const [showNewSession, setShowNewSession] = useState(false);
  const [newSession, setNewSession] = useState({ session_date: '', start_time: '', end_time: '', topic: '' });
  const [creatingSession, setCreatingSession] = useState(false);

  // QR Scanner state
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrScanning, setQrScanning] = useState(false);
  const [qrStudent, setQrStudent] = useState<{ id: string; name: string; school?: string } | null>(null);
  const [qrStatus, setQrStatus] = useState<string>('present');
  const [qrNotes, setQrNotes] = useState('');
  const [qrMsg, setQrMsg] = useState('');
  const [qrMsgType, setQrMsgType] = useState<'ok' | 'err'>('ok');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const hasBarcodeDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher' || profile?.role === 'school';
  const selectedClassRow = classes.find((cls) => cls.id === selectedClass) ?? null;
  const selectedClassTermId = selectedClassRow?.term_id ?? null;
  const classTopics = useClassTopics(selectedClass, selectedClassTermId, isCanMark);
  const nextTopic = classTopics.scheme?.staff ? schemeCoverage(classTopics.scheme).next?.topic ?? '' : '';

  useEffect(() => {
    if (authLoading || profileLoading || !profile) return;
    const db = createClient();
    if (isStaff) {
      // Load classes via the scoped API so ALL role rules apply centrally — admin: all;
      // teacher: own + assigned-school classes, or ONLY own classes when Class Privacy
      // (lms_teacher_isolation) is on; school: own school. No more direct, unscoped query.
      setClassesLoaded(false);
      fetch('/api/classes', { cache: 'no-store' })
        .then(async r => {
          const json = await r.json();
          if (!r.ok) throw new Error(json.error || 'Classes could not be loaded.');
          return json;
        })
        .then(({ data }) => {
          const rows = (data ?? []).map((c: any) => ({
            id: c.id,
            name: c.name,
            term_id: c.term_id ?? c.academic_terms?.id ?? null,
            // Carried so the media prompt knows which school's gallery a
            // classroom photograph belongs in. The API already returns both.
            school_id: c.school_id ?? c.schools?.id ?? null,
            school_name: c.schools?.name ?? null,
            confirmed_students: Number(c.confirmed_students ?? 0),
            unconfirmed_students: Number(c.unconfirmed_students ?? 0),
            programs: c.programs ? { name: c.programs.name } : null,
            academic_terms: c.academic_terms
              ? { term_label: c.academic_terms.term_label, academic_year: c.academic_terms.academic_year }
              : null,
          }));
          rows.sort((a: any, b: any) => (a.name ?? '').localeCompare(b.name ?? ''));
          setClasses(rows);
          setClassesLoaded(true);
        })
        .catch((error) => {
          setClasses([]);
          setClassesLoaded(true);
          setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Classes could not be loaded.' });
        });
    } else {
      // Student: get own attendance with sessions
      db.from('attendance')
        .select('*, class_sessions(session_date, topic, start_time, classes!class_sessions_class_id_fkey(name))')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .then(({ data, error }) => {
          if (error) {
            setMyAttendance([]);
            setPageMessage({ type: 'error', text: error.message || 'Attendance could not be loaded.' });
            return;
          }
          setMyAttendance(data ?? []);
        });
    }
  }, [profile?.id, authLoading]); // eslint-disable-line

  useEffect(() => {
    if (!isStaff || !classesLoaded || classes.length === 0 || selectedClass) return;
    const allowedIds = new Set(classes.map((item) => item.id));
    const storageKey = profile?.id ? `attendance:last-class:${profile.id}` : '';
    let remembered: string | null = null;
    try {
      remembered = storageKey ? window.localStorage.getItem(storageKey) : null;
    } catch {
      // Storage may be disabled in hardened browsers; selection still works normally.
    }
    const nextClass = classIdFromQuery && allowedIds.has(classIdFromQuery)
      ? classIdFromQuery
      : remembered && allowedIds.has(remembered)
        ? remembered
        : classes.length === 1
          ? classes[0].id
          : '';
    if (nextClass) setSelectedClass(nextClass);
  }, [classIdFromQuery, classes, classesLoaded, isStaff, profile?.id, selectedClass]);

  useEffect(() => {
    if (!selectedClass || !profile?.id || !classes.some((item) => item.id === selectedClass)) return;
    try {
      window.localStorage.setItem(`attendance:last-class:${profile.id}`, selectedClass);
    } catch {
      // Remembering context is an enhancement and must never block attendance.
    }
  }, [classes, profile?.id, selectedClass]);

  useEffect(() => {
    if (isCanMark && !selectedClass && activeTab === 'log') {
      setActiveTab('mark');
    }
  }, [isCanMark, selectedClass, activeTab]);

  // Load sessions when class selected
  useEffect(() => {
    if (!selectedClass) return;
    setLoading(true);
    const db = createClient();
    let sessionQuery = db.from('class_sessions')
      .select('*')
      .eq('class_id', selectedClass)
      .order('session_date', { ascending: false });
    if (selectedClassTermId) sessionQuery = sessionQuery.eq('term_id', selectedClassTermId);
    Promise.resolve(sessionQuery)
      .then(({ data, error }) => {
        if (error) throw error;
        const sess = sortSessionsNewestFirst(data ?? []);
        setSessions(sess);
        setSelectedSession('');
        setStudents([]);
        setUnconfirmedStudents([]);
        setAttendance({});

        const today = schoolCalendarDate();
        const namedSession =
          sessionIdFromQuery && sess.find((item) => item.id === sessionIdFromQuery);
        const meeting = Number.isFinite(teachingSessionFromQuery) && teachingSessionFromQuery > 0
          ? Math.floor(teachingSessionFromQuery)
          : 1;
        const timetableSession = pickTimetableSessionForMeeting(sess, meeting, today);
        const timetableSessionIsToday =
          timetableSession &&
          String(timetableSession.session_date).slice(0, 10) === today;

        if (namedSession) {
          setSelectedSession(namedSession.id);
          setLoading(false);
        } else if (classIdFromQuery === selectedClass && timetableSessionIsToday) {
          setSelectedSession(timetableSession.id);
          setLoading(false);
        } else if (classIdFromQuery === selectedClass) {
          setPageMessage({
            type: 'info',
            text: timetableSession
              ? 'That class meeting is on the Rillcod timetable later this week. Pick the published period, or wait until that day.'
              : 'No Rillcod timetable period today. Pick a published period, or create a makeup session.',
          });
          setLoading(false);
        } else {
          setLoading(false);
        }
      })
      .catch((error) => {
        setSessions([]);
        setSelectedSession('');
        setLoading(false);
        setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Sessions could not be loaded.' });
      });
  }, [selectedClass, selectedClassTermId]);

  // Load attendance when session selected
  useEffect(() => {
    if (!selectedSession || !selectedClass) return;

    async function loadAttendance() {
      setLoading(true);
      const db = createClient();
      try {
        // Use the admin-client API route to reliably get enrolled students (bypasses RLS)
        const [studsHttpRes, attRes] = await Promise.all([
          fetch(`/api/classes/${selectedClass}/students`, { cache: 'no-store' }),
          db.from('attendance').select('*').eq('session_id', selectedSession),
        ]);

        const studsJson = await studsHttpRes.json();
        if (!studsHttpRes.ok) throw new Error(studsJson.error || 'Students could not be loaded.');
        if (attRes.error) throw attRes.error;
        const allStuds: any[] = studsJson.students ?? [];
        const confirmedStuds = allStuds.filter((s: any) => s.session_status !== 'carryover_unconfirmed');
        const carryoverStuds = allStuds.filter((s: any) => s.session_status === 'carryover_unconfirmed');
        const studs: any[] = confirmedStuds;
        setStudents(studs);
        setUnconfirmedStudents(carryoverStuds);

        setRegisterTaken((attRes.data ?? []).length > 0);
        const attMap: Record<string, { status: string; notes: string }> = {};
        (attRes.data ?? []).forEach((a: any) => {
          attMap[a.user_id] = { status: a.status, notes: a.notes ?? '' };
        });

        studs.forEach((s: any) => {
          if (!attMap[s.id]) attMap[s.id] = { status: 'present', notes: '' };
        });

        setAttendance(attMap);
        setSaved(false);
      } catch (err) {
        console.error('Attendance Load Error:', err);
        setPageMessage({ type: 'error', text: err instanceof Error ? err.message : 'Attendance could not be loaded.' });
      } finally {
        setLoading(false);
      }
    }

    loadAttendance();
  }, [selectedSession]); // eslint-disable-line

  // Load students for log view (independent of session selection)
  useEffect(() => {
    if (activeTab !== 'log' || !selectedClass) return;
    fetch(`/api/classes/${selectedClass}/students`, { cache: 'no-store' })
      .then(async r => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || 'Students could not be loaded.');
        return json;
      })
      .then(json => {
        const allStuds: any[] = json.students ?? [];
        const confirmedStuds = allStuds.filter((s: any) => s.session_status !== 'carryover_unconfirmed');
        const carryoverStuds = allStuds.filter((s: any) => s.session_status === 'carryover_unconfirmed');
        setStudents(confirmedStuds);
        setUnconfirmedStudents(carryoverStuds);
      })
      .catch((error) => {
        setStudents([]);
        setUnconfirmedStudents([]);
        setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Students could not be loaded.' });
      });
  }, [activeTab, selectedClass]);

  // Load ALL records for the Log view
  useEffect(() => {
    if (activeTab !== 'log' || !selectedClass) return;
    setLoading(true);
    const db = createClient();
    let logQuery = db.from('attendance')
      .select('*, class_sessions!inner(*)')
      .eq('class_sessions.class_id', selectedClass)
      .order('created_at', { ascending: false });
    if (selectedClassTermId) logQuery = logQuery.eq('term_id', selectedClassTermId);
    allRows(logQuery)
      .then(({ data, error }) => {
        if (error) throw error;
        setFullAttendanceData(data ?? []);
        setLoading(false);
      })
      .catch((error) => {
        setFullAttendanceData([]);
        setLoading(false);
        setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Attendance history could not be loaded.' });
      });
  }, [activeTab, selectedClass, selectedClassTermId]);

  const handlePrintLog = () => {
    const clsName = classes.find(c => c.id === selectedClass)?.name || 'Class';
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    // Build Table Rows
    const rows = students.map(student => {
      const studentRecords = fullAttendanceData.filter(d => d.user_id === student.id);
      const total = sessions.length;
      const summary = attendanceRate(studentRecords.map(r => r.status), total);
      const rate = summary.counted > 0 ? Math.round(summary.percentage) : null;
      const rateColor = rate == null ? '#64748b' : rate >= 75 ? '#10b981' : '#f43f5e';

      return `
        <tr>
          <td><strong>${student.full_name}</strong><br/><small>${student.email}</small></td>
          <td style="text-align:center">${total}</td>
          <td style="text-align:center; color: #10b981;">${summary.attended}</td>
          <td style="text-align:center; font-weight: bold; color: ${rateColor};">${rate == null ? 'Not measured' : `${rate}%`}</td>
        </tr>
      `;
    }).join('');

    const html = `
      <html>
      <head>
        <title>Attendance Report - ${clsName}</title>
        <style>
          body { font-family: 'Segoe UI', system-ui; padding: 40px; color: #111; }
          .header { text-align: center; border-bottom: 2px solid #eee; padding-bottom: 20px; margin-bottom: 30px; }
          .brand { font-size: 28px; font-weight: 900; letter-spacing: -1px; }
          .brand span { color: #10b981; }
          h1 { margin: 10px 0; font-size: 20px; text-transform: uppercase; letter-spacing: 2px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th, td { border: 1px solid #eee; padding: 12px; text-align: left; }
          th { background: #f9fafb; font-size: 11px; text-transform: uppercase; color: #666; }
          .footer { margin-top: 50px; font-size: 12px; color: #999; text-align: center; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="brand">RILLCOD <span>TECHNOLOGIES</span></div>
          <h1>Attendance Summary Report</h1>
          <p>Class: ${clsName} | Generated: ${new Date().toLocaleDateString()}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Student Name</th>
              <th style="text-align:center">Sessions</th>
              <th style="text-align:center">Attended</th>
              <th style="text-align:center">Attendance %</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="footer">
          Generated via Rillcod Technologies Portal
          <br/><button class="no-print" onclick="window.print()" style="margin-top:20px; padding: 10px 25px; background: #10b981; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">Print Report</button>
        </div>
      </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const handlePrintSession = () => {
    if (!selectedSession || !currentSession) return;
    const clsName = classes.find(c => c.id === selectedClass)?.name || 'Class';
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const rows = students.map(student => {
      const att = attendance[student.id] ?? { status: 'present', notes: '' };
      const cfg = STATUS_CONFIG[att.status] ?? STATUS_CONFIG.present;
      const statusColor = att.status === 'present'
        ? '#10b981'
        : att.status === 'late'
          ? '#d97706'
          : att.status === 'excused'
            ? '#2563eb'
            : '#f43f5e';
      return `
        <tr>
          <td><strong>${student.full_name}</strong><br/><small>${student.email}</small></td>
          <td style="text-align:center; font-weight: bold; color: ${statusColor}; text-transform: uppercase; font-size: 11px;">${cfg.label}</td>
          <td>${att.notes || '—'}</td>
        </tr>
      `;
    }).join('');

    const html = `
      <html>
      <head>
        <title>Session Attendance - ${currentSession.topic || currentSession.session_date}</title>
        <style>
          body { font-family: 'Segoe UI', system-ui; padding: 40px; color: #111; }
          .header { text-align: center; border-bottom: 2px solid #eee; padding-bottom: 20px; margin-bottom: 30px; }
          .brand { font-size: 28px; font-weight: 900; letter-spacing: -1px; }
          .brand span { color: #10b981; }
          h1 { margin: 10px 0; font-size: 20px; text-transform: uppercase; letter-spacing: 2px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th, td { border: 1px solid #eee; padding: 12px; text-align: left; }
          th { background: #f9fafb; font-size: 11px; text-transform: uppercase; color: #666; }
          .footer { margin-top: 50px; font-size: 12px; color: #999; text-align: center; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="brand">RILLCOD <span>TECHNOLOGIES</span></div>
          <h1>Session Attendance Report</h1>
          <p>Class: ${clsName} | Topic: ${currentSession.topic || '—'} | Date: ${new Date(currentSession.session_date).toLocaleDateString()}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Student Name</th>
              <th style="text-align:center">Status</th>
              <th>Teacher Notes</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="footer">
          Generated via Rillcod Technologies Portal
          <br/><button class="no-print" onclick="window.print()" style="margin-top:20px; padding: 10px 25px; background: #10b981; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">Print Session Report</button>
        </div>
      </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const handleSave = async () => {
    if (!selectedSession) return;
    setSaving(true);
    setPageMessage(null);
    try {
      const records = Object.entries(attendance).map(([user_id, val]) => ({
        session_id: selectedSession,
        user_id,
        status: val.status,
        notes: val.notes || null,
      }));
      const res = await fetch('/api/attendance/upsert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Attendance could not be saved.');
      setSaved(true);
      setRegisterTaken(true);
      setPageMessage({ type: 'info', text: `${records.length} attendance record${records.length === 1 ? '' : 's'} saved.` });
    } catch (error) {
      setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Attendance could not be saved.' });
    } finally {
      setSaving(false);
    }
  };

  const applyPreviousPattern = async () => {
    const currentIndex = sessions.findIndex((session) => session.id === selectedSession);
    const previousSession = currentIndex >= 0 ? sessions[currentIndex + 1] : null;
    if (!previousSession || students.length === 0) return;
    setReusingPattern(true);
    setPageMessage(null);
    try {
      const db = createClient();
      const { data, error } = await db.from('attendance').select('user_id, status').eq('session_id', previousSession.id);
      if (error) throw error;
      const reusableRecords = (data ?? []).flatMap((record) =>
        record.user_id && record.status
          ? [{ user_id: record.user_id, status: record.status }]
          : [],
      );
      const result = reusePreviousAttendanceStatuses(
        students.map((student: any) => student.id),
        reusableRecords,
        attendance,
      );
      setAttendance(result.draft);
      setSaved(false);
      setPageMessage({
        type: 'info',
        text: result.applied > 0
          ? `Drafted ${result.applied} status${result.applied === 1 ? '' : 'es'} from the previous session. Review and save when ready.`
          : 'The previous session had no reusable attendance records.',
      });
    } catch (error) {
      setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'The previous pattern could not be loaded.' });
    } finally {
      setReusingPattern(false);
    }
  };

  const toggleCustomSession = () => {
    if (!showNewSession) {
      const suggestion = buildSessionSuggestion(sessions[0]);
      setNewSession({
        session_date: suggestion.session_date,
        start_time: suggestion.start_time,
        end_time: suggestion.end_time,
        topic: '',
      });
    }
    setShowNewSession((visible) => !visible);
  };

  const createCustomSession = async () => {
    if (!newSession.session_date || !selectedClass) return;
    setCreatingSession(true);
    setPageMessage(null);
    try {
      const res = await fetch('/api/class-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          class_id: selectedClass,
          term_id: selectedClassTermId,
          session_date: newSession.session_date,
          topic: newSession.topic || nextTopic || `Session on ${newSession.session_date}`,
          start_time: newSession.start_time || null,
          end_time: newSession.end_time || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Session could not be created.');
      setSessions((previous) => sortSessionsNewestFirst([...previous, json.data]));
      setSelectedSession(json.data.id);
      setShowNewSession(false);
      setPageMessage({ type: 'info', text: 'Session created. Attendance is ready to review.' });
    } catch (error) {
      setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Session could not be created.' });
    } finally {
      setCreatingSession(false);
    }
  };

  const quickMarkToday = async (
    latestSession?: { start_time?: string | null; end_time?: string | null },
    topic?: string | null,
  ) => {
    if (!selectedClass) return;
    setLoading(true);
    setPageMessage(null);
    const suggestion = buildSessionSuggestion(latestSession ?? sessions[0]);
    const sessionTopic =
      topic?.trim() ||
      teachingTopicFromQuery?.trim() ||
      nextTopic ||
      `Session on ${new Date().toLocaleDateString()}`;
    try {
      const db = createClient();

      // Follow the published Rillcod timetable — never replace it with a second session.
      let todaySessionQuery = db.from('class_sessions')
        .select('*')
        .eq('class_id', selectedClass)
        .eq('session_date', suggestion.session_date)
        .order('start_time');
      if (selectedClassTermId) todaySessionQuery = todaySessionQuery.eq('term_id', selectedClassTermId);
      const { data: existingRows, error: lookupError } = await todaySessionQuery;
      if (lookupError) {
        throw new Error(lookupError.message || 'Today\'s session could not be prepared.');
      }

      const existing = pickTimetableSessionForMeeting(
        existingRows ?? [],
        Number.isFinite(teachingSessionFromQuery) && teachingSessionFromQuery > 0
          ? Math.floor(teachingSessionFromQuery)
          : 1,
        suggestion.session_date,
      ) ?? (existingRows ?? [])[0];

      if (existing) {
        setSelectedSession(existing.id);
        setPageMessage({ type: 'info', text: 'Today\'s Rillcod timetable period is ready.' });
      } else {
        // Create via API (bypasses RLS)
        const res = await fetch('/api/class-sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            class_id: selectedClass,
            term_id: selectedClassTermId,
            session_date: suggestion.session_date,
            topic: sessionTopic,
            start_time: suggestion.start_time,
            end_time: suggestion.end_time,
          }),
        });
        if (!res.ok) {
          const j = await res.json();
          throw new Error(j.error || 'Today\'s session could not be created.');
        }
        const { data: created } = await res.json();
        setSessions(prev => sortSessionsNewestFirst([...prev, created]));
        setSelectedSession(created.id);
        setPageMessage({ type: 'info', text: 'Today\'s session was created with your recent class time pattern.' });
      }
    } catch (error) {
      setPageMessage({ type: 'error', text: error instanceof Error ? error.message : 'Today\'s session could not be prepared.' });
    } finally {
      setLoading(false);
    }
  };

  // Auto-start camera when scanner opens (if BarcodeDetector supported)
  useEffect(() => {
    if (showQrScanner && hasBarcodeDetector && !qrStudent) {
      startQrCamera();
    }
    if (!showQrScanner) {
      stopQrCamera();
    }
  }, [showQrScanner]); // eslint-disable-line

  // Stop camera on unmount / when scanner closed
  useEffect(() => {
    return () => stopQrCamera();
  }, []);

  const stopQrCamera = useCallback(() => {
    if (scanLoopRef.current) cancelAnimationFrame(scanLoopRef.current);
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setQrScanning(false);
  }, []);

  const startQrCamera = useCallback(async () => {
    setQrStudent(null);
    setQrMsg('');
    setQrScanning(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      // @ts-ignore
      const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes.length > 0) {
            const raw = codes[0].rawValue as string;
            const code = extractScanCode(raw);
            if (code) {
              stopQrCamera();
              await resolveScannedStudent(code);
              return;
            }
          }
        } catch {
          // One undecodable video frame is the normal case while the learner lines
          // the code up. The loop has to survive it — a thrown frame must not be
          // what ends scanning.
        }
        scanLoopRef.current = requestAnimationFrame(tick);
      };
      scanLoopRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      setQrMsg('Camera error: ' + (err.message || 'denied'));
      setQrMsgType('err');
      setQrScanning(false);
    }
  }, [stopQrCamera]); // eslint-disable-line

  const handleQrPhoto = useCallback(async (file: File) => {
    setQrStudent(null);
    setQrMsg('');
    try {
      const bitmap = await createImageBitmap(file);
      // @ts-ignore
      const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      if (codes.length === 0) { setQrMsg('No QR code found in image.'); setQrMsgType('err'); return; }
      const code = extractScanCode(codes[0].rawValue as string);
      if (!code) { setQrMsg('QR code is not a student ID.'); setQrMsgType('err'); return; }
      await resolveScannedStudent(code);
    } catch (err: any) {
      setQrMsg('Could not read image: ' + (err.message || 'error'));
      setQrMsgType('err');
    }
  }, []); // eslint-disable-line

  const resolveScannedStudent = useCallback(async (studentId: string) => {
    setQrMsg('Looking up student…');
    setQrMsgType('ok');
    try {
      const res = await fetch(`/api/public/student/${encodeURIComponent(studentId)}`);
      const json = await res.json();
      if (!res.ok || !json.student) { setQrMsg('Student not found.'); setQrMsgType('err'); return; }
      const s = json.student;
      if (!s.full_name && !s.name) {
        setQrMsg(json.needsParentSetup
          ? 'Student found, but parent setup is still required for this card.'
          : 'Student found, but identity is not available for this scan.');
        setQrMsgType('err');
        return;
      }
      setQrStudent({ id: s.id, name: s.full_name || s.name || 'Unknown', school: s.school_name });
      setQrStatus('present');
      setQrNotes('');
      setQrMsg('');
    } catch {
      setQrMsg('Failed to fetch student.'); setQrMsgType('err');
    }
  }, []);

  const markQrStudent = useCallback(async () => {
    if (!qrStudent || !selectedSession) return;
    if (!students.some((student: any) => student.id === qrStudent.id)) {
      setQrMsg(`${qrStudent.name} is not enrolled in the selected class.`);
      setQrMsgType('err');
      return;
    }
    const record = { session_id: selectedSession, user_id: qrStudent.id, status: qrStatus, notes: qrNotes || null };
    const res = await fetch('/api/attendance/upsert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [record] }),
    });
    if (!res.ok) { setQrMsg('Save failed — try again.'); setQrMsgType('err'); return; }
    // Update local attendance state if student is in the loaded list
    setAttendance(prev => ({ ...prev, [qrStudent.id]: { status: qrStatus, notes: qrNotes } }));
    setSaved(false);
    setQrMsg(`✓ ${qrStudent.name} marked as ${qrStatus}`);
    setQrMsgType('ok');
    setQrStudent(null);
  }, [qrStudent, selectedSession, qrStatus, qrNotes, students]);

  if (authLoading || profileLoading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  // ── STUDENT VIEW ─────────────────────────────────────────────────────────
  if (!isStaff) {
    const myAttendanceSummary = attendanceRate(myAttendance.map(a => a.status));
    const present = myAttendanceSummary.attended;
    const rate = myAttendanceSummary.counted > 0 ? Math.round(myAttendanceSummary.percentage) : null;
    return (
      <div className="min-h-screen bg-background text-foreground mobile-page-root">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          {/* ── Schedule Tab Bar (student) ── */}
          <div className="flex items-center gap-1 bg-card border border-border rounded-xl p-1 w-fit flex-wrap">
            <Link href="/dashboard/timetable"
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-sm font-bold transition-all">
              <CalendarDaysIcon className="w-4 h-4" /> Timetable
            </Link>
            <span className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-black">
              <ClipboardDocumentCheckIcon className="w-4 h-4" /> Attendance
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <ClipboardDocumentCheckIcon className="w-5 h-5 text-teal-600 dark:text-teal-400" />
              <span className="text-xs font-bold text-teal-600 dark:text-teal-400 uppercase tracking-widest">Attendance Record</span>
            </div>
            <h1 className="text-3xl font-extrabold">My Attendance</h1>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: 'Total Sessions', value: myAttendance.length, color: 'text-teal-600 dark:text-teal-400' },
              { label: 'Attended', value: present, color: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'Attendance Rate', value: rate == null ? 'Not measured' : `${rate}%`, color: rate == null ? 'text-muted-foreground' : rate >= 75 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400' },
            ].map(s => (
              <div key={s.label} className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl text-center">
                <p className={`text-2xl font-extrabold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
              </div>
            ))}
          </div>
          {myAttendance.length === 0 ? (
            <div className="text-center py-16 bg-card shadow-sm border border-border rounded-xl">
              <ClipboardDocumentCheckIcon className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground">No attendance records yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {myAttendance.map((a: any) => {
                const cfg = STATUS_CONFIG[a.status] ?? STATUS_CONFIG.present;
                return (
                  <div key={a.id} className="bg-card shadow-sm border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{a.class_sessions?.topic || 'Session'}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.class_sessions?.classes?.name} · {a.class_sessions?.session_date && new Date(a.class_sessions.session_date).toLocaleDateString()}
                      </p>
                      {a.notes && <p className="text-xs text-muted-foreground mt-1">{a.notes}</p>}
                    </div>
                    <span className={`w-fit px-2.5 py-1 rounded-full text-xs font-bold border ${cfg.color}`}>{cfg.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── STAFF VIEW ───────────────────────────────────────────────────────────
  const currentSession = sessions.find(s => s.id === selectedSession);
  const currentSessionIndex = sessions.findIndex((session) => session.id === selectedSession);
  const previousSessionForDraft = currentSessionIndex >= 0 ? sessions[currentSessionIndex + 1] : null;
  const currentClass = classes.find(c => c.id === selectedClass);
  const currentClassTerm = [currentClass?.academic_terms?.term_label, currentClass?.academic_terms?.academic_year]
    .filter(Boolean)
    .join(' · ');
  const currentClassProgram = currentClass?.programs?.name ?? null;
  const currentSessionContext = currentSession
    ? [
      currentSession.session_date ? new Date(currentSession.session_date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : null,
      currentSession.start_time && currentSession.end_time ? `${currentSession.start_time}–${currentSession.end_time}` : null,
      currentSession.topic,
    ].filter(Boolean).join(' · ')
    : '';

  return (
    <div className={`min-h-screen bg-background text-foreground ${MOBILE_PAGE_BOTTOM}`}>
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:space-y-6 sm:px-6 lg:px-8 lg:py-8">

        {/* ── My Classes Tab Bar (staff) ── */}
        {!isMinimal && (
          <div className="flex items-center gap-1 bg-card border border-border rounded-xl p-1 w-fit flex-wrap">
            <Link href="/dashboard/classes"
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-sm font-bold transition-all">
              <UserGroupIcon className="w-4 h-4" /> Classes
            </Link>
            <Link href="/dashboard/timetable"
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-sm font-bold transition-all">
              <CalendarDaysIcon className="w-4 h-4" /> Timetable
            </Link>
            <span className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-black">
              <ClipboardDocumentCheckIcon className="w-4 h-4" /> Attendance
            </span>
          </div>
        )}

        {!isMinimal && (
          <MobilePageHero
            badge="Attendance Manager"
            title={selectedClass ? "Class Attendance" : "Attendance Tracking"}
            description="Mark and review student attendance per session."
            icon={ClipboardDocumentCheckIcon}
            actions={
              selectedClass ? (
                <button
                  type="button"
                  onClick={() => router.push(`/dashboard/classes/${selectedClass}`)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeftIcon className="h-3 w-3" /> Back to class
                </button>
              ) : undefined
            }
          />
        )}

        {pageMessage && (
          <div
            role={pageMessage.type === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl border px-4 py-3 text-sm ${pageMessage.type === 'error'
              ? 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300'}`}
          >
            {pageMessage.text}
          </div>
        )}

        {/*
          The moment a register is saved is the only moment a facilitator is
          still standing in the room with a phone. Everything the proposal and
          the report use as evidence — a class at work, a capstone running —
          exists only if somebody captures it here, so the prompt appears once
          the attendance is in and never before.
        */}
        {saved && selectedClassRow?.school_id && (
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-2xl border border-border bg-card px-5 py-3">
            <p className="text-[15px] text-foreground">Did you take a photo or video of the class today?</p>
            <Link href={`/dashboard/showcase?class=${selectedClass}&add=class`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Add it to the class</Link>
          </div>
        )}

        {!isCanMark && (
          <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-teal-600 dark:text-teal-400">Choose Attendance Scope</p>
              <p className="text-sm text-muted-foreground">
                Select the class before reviewing attendance. Program and term are shown to avoid mixing records.
              </p>
            </div>
            <div className="relative">
              <select
                value={selectedClass}
                onChange={e => {
                  setSelectedClass(e.target.value);
                  setSelectedSession('');
                  setActiveTab(isCanMark ? 'mark' : 'log');
                }}
                className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 cursor-pointer appearance-none"
              >
                <option value="">Choose a class...</option>
                {classes.map(c => {
                  const term = [c.academic_terms?.term_label, c.academic_terms?.academic_year].filter(Boolean).join(' ');
                  const countBadge = c.unconfirmed_students > 0 && c.confirmed_students === 0
                    ? `0 confirmed (${c.unconfirmed_students} 3rd-term)`
                    : `${c.confirmed_students ?? 0} confirmed`;
                  return (
                    <option key={c.id} value={c.id}>
                      {[c.name, c.programs?.name, term, countBadge].filter(Boolean).join(' — ')}
                    </option>
                  );
                })}
              </select>
              <ChevronDownIcon className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            </div>
          </div>
        )}

        {selectedClass && currentClass && (
          <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-teal-600 dark:text-teal-400">Attendance Scope</p>
                <h2 className="text-lg font-extrabold text-foreground truncate">{currentClass.name}</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  {[currentClassProgram, currentClassTerm || 'No academic term linked'].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full border border-border bg-background px-3 py-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  {sessions.length} session{sessions.length !== 1 ? 's' : ''}
                </span>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-300">
                  {students.length > 0 ? students.length : (currentClass.confirmed_students ?? 0)} confirmed
                </span>
                {(unconfirmedStudents.length > 0 || (currentClass.unconfirmed_students ?? 0) > 0) && (
                  <Link
                    href={`/dashboard/classes/${selectedClass}?operation=roster`}
                    className="rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
                  >
                    {unconfirmedStudents.length || currentClass.unconfirmed_students} 3rd-term unconfirmed → Confirm
                  </Link>
                )}
              </div>
            </div>
            {currentSession ? (
              <div className="rounded-xl border border-teal-500/20 bg-teal-500/10 px-3 py-2 text-xs text-teal-700 dark:text-teal-300">
                Active session: <span className="font-bold text-teal-800 dark:text-teal-200">{currentSessionContext}</span>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                Choose or create a session before marking attendance. New sessions use this class&apos;s linked term automatically.
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        {selectedClass && (
          <div className="flex items-center gap-1 p-1 bg-card shadow-sm border border-border rounded-xl w-fit">
            {isCanMark && (
              <button onClick={() => setActiveTab('mark')}
                className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-all ${activeTab === 'mark' ? 'bg-teal-600 text-foreground shadow-lg shadow-teal-900/40' : 'text-muted-foreground hover:text-foreground hover:bg-card shadow-sm'}`}>
                <ClipboardDocumentCheckIcon className="w-4 h-4" /> Mark Attendance
              </button>
            )}
            <button onClick={() => setActiveTab('log')}
              className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-all ${activeTab === 'log' ? 'bg-teal-600 text-foreground shadow-lg shadow-teal-900/40' : 'text-muted-foreground hover:text-foreground hover:bg-card shadow-sm'}`}>
              <TableCellsIcon className="w-4 h-4" /> Attendance Log
            </button>
          </div>
        )}

        {/* Tab Content: MARK ATTENDANCE */}
        {activeTab === 'mark' && (
          <>
            {/* Selectors */}
            <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Select Class</label>
                  <div className="relative">
                    <select value={selectedClass} onChange={e => { setSelectedClass(e.target.value); setSelectedSession(''); }}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 cursor-pointer appearance-none">
                      <option value="">Choose a class…</option>
                      {classes.map(c => {
                        const term = [c.academic_terms?.term_label, c.academic_terms?.academic_year].filter(Boolean).join(' ');
                        const countBadge = c.unconfirmed_students > 0 && c.confirmed_students === 0
                          ? `0 confirmed (${c.unconfirmed_students} 3rd-term)`
                          : `${c.confirmed_students ?? 0} confirmed`;
                        return (
                          <option key={c.id} value={c.id}>
                            {[c.name, c.programs?.name, term, countBadge].filter(Boolean).join(' — ')}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDownIcon className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Select Session</label>
                  <div className="relative">
                    <select value={selectedSession} onChange={e => setSelectedSession(e.target.value)}
                      disabled={!selectedClass || sessions.length === 0}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 cursor-pointer appearance-none disabled:opacity-40">
                      <option value="">Choose a session…</option>
                      {sessions.map(s => {
                        const time = s.start_time && s.end_time ? `${s.start_time}-${s.end_time}` : '';
                        return (
                          <option key={s.id} value={s.id}>
                            {[new Date(s.session_date).toLocaleDateString(), time, s.topic].filter(Boolean).join(' — ')}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDownIcon className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  </div>
                </div>
              </div>

              {selectedClass && isCanMark && (
                <div className="flex flex-col gap-4 pt-2">
                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <button onClick={() => quickMarkToday()} disabled={loading}
                      className="w-full sm:flex-1 flex items-center justify-center gap-2 py-3.5 bg-teal-600 hover:bg-teal-500 text-foreground font-extrabold rounded-xl transition-all shadow-lg shadow-teal-900/30">
                      <CalendarIcon className="w-5 h-5 text-teal-800 dark:text-teal-200" />
                      {loading ? 'Processing…' : 'Mark Today\'s Attendance'}
                    </button>
                    <button onClick={toggleCustomSession}
                      className="w-full sm:w-auto px-4 py-3.5 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground transition-all">
                      Past / Custom Date
                    </button>
                    {selectedSession && (
                      <button
                        onClick={() => { setShowQrScanner(v => { if (v) { stopQrCamera(); setQrStudent(null); setQrMsg(''); } return !v; }); }}
                        className={`w-full sm:w-auto px-4 py-3.5 border rounded-xl text-xs font-bold transition-all ${showQrScanner ? 'bg-primary border-primary text-white' : 'bg-card shadow-sm border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}>
                        📷 Scan QR
                      </button>
                    )}
                  </div>

                  {/* QR Scanner Panel */}
                  {showQrScanner && selectedSession && (
                    <div className="bg-card shadow-sm border border-primary/30 rounded-xl p-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                      <p className="text-[10px] font-bold text-primary uppercase tracking-widest">QR Code Attendance Scanner</p>

                      {/* No student yet — camera viewfinder + fallback */}
                      {!qrStudent && (
                        <div className="space-y-3">
                          {/* Camera viewfinder (auto-started) */}
                          {hasBarcodeDetector && (
                            <div className="relative w-full max-w-xs mx-auto aspect-square bg-background rounded-xl overflow-hidden">
                              <video ref={videoRef} className="absolute inset-0 w-full h-full object-cover" playsInline muted />
                              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                <div className="w-48 h-48 border-2 border-primary rounded-sm relative">
                                  <div className="absolute top-0 left-0 w-6 h-6 border-t-4 border-l-4 border-primary" />
                                  <div className="absolute top-0 right-0 w-6 h-6 border-t-4 border-r-4 border-primary" />
                                  <div className="absolute bottom-0 left-0 w-6 h-6 border-b-4 border-l-4 border-primary" />
                                  <div className="absolute bottom-0 right-0 w-6 h-6 border-b-4 border-r-4 border-primary" />
                                  <div className="absolute top-0 left-0 right-0 h-0.5 bg-primary/70 animate-bounce" style={{ animationDuration: '1.5s' }} />
                                </div>
                                <p className="mt-3 text-foreground text-xs font-semibold drop-shadow">
                                  {qrScanning ? 'Point camera at student QR code' : 'Starting camera…'}
                                </p>
                              </div>
                            </div>
                          )}

                          <div className="flex gap-2">
                            {hasBarcodeDetector && !qrScanning && (
                              <button onClick={startQrCamera}
                                className="flex-1 py-2 rounded-xl text-xs font-bold border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-all">
                                🔄 Restart Camera
                              </button>
                            )}
                            <label className={`${hasBarcodeDetector ? 'flex-1' : 'w-full'} py-2 rounded-xl text-xs font-bold border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-all cursor-pointer text-center`}>
                              🖼 Upload Photo Instead
                              <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) { stopQrCamera(); handleQrPhoto(f); } e.target.value = ''; }} />
                            </label>
                          </div>

                          {qrMsg && (
                            <p className={`text-xs font-semibold px-1 ${qrMsgType === 'ok' ? 'text-teal-600 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400'}`}>{qrMsg}</p>
                          )}
                        </div>
                      )}

                      {/* Student found — show card + status buttons */}
                      {qrStudent && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-3 bg-background border border-border rounded-xl p-3">
                            <div className="w-10 h-10 bg-primary/20 border border-primary/30 rounded-xl flex items-center justify-center text-base font-black text-primary flex-shrink-0">
                              {qrStudent.name?.charAt(0) ?? '?'}
                            </div>
                            <div>
                              <p className="font-bold text-foreground text-sm">{qrStudent.name}</p>
                              {qrStudent.school && <p className="text-xs text-muted-foreground">{qrStudent.school}</p>}
                            </div>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-2">Mark as</p>
                            <div className="flex flex-wrap gap-2">
                              {Object.entries(STATUS_CONFIG).map(([val, c]) => (
                                <button key={val} onClick={() => setQrStatus(val)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${qrStatus === val ? `${c.color} scale-105` : 'bg-card border-border text-muted-foreground hover:bg-muted'}`}>
                                  {c.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input type="text" value={qrNotes} onChange={e => setQrNotes(e.target.value)}
                            placeholder="Notes (optional)"
                            className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                          <div className="flex gap-2">
                            <button onClick={markQrStudent}
                              className="flex-1 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition-all">
                              ✓ Confirm Attendance
                            </button>
                            <button onClick={() => { setQrStudent(null); setQrMsg(''); }}
                              className="px-4 py-2.5 bg-card border border-border text-muted-foreground hover:text-foreground rounded-xl text-xs font-bold transition-all">
                              Cancel
                            </button>
                          </div>
                          {qrMsg && (
                            <p className={`text-xs font-semibold px-1 ${qrMsgType === 'ok' ? 'text-teal-600 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400'}`}>{qrMsg}</p>
                          )}
                        </div>
                      )}

                      {/* Scan next after success */}
                      {!qrStudent && qrMsg && qrMsgType === 'ok' && (
                        <button onClick={() => { setQrMsg(''); startQrCamera(); }}
                          className="w-full py-2.5 bg-primary/20 border border-primary/30 text-primary hover:bg-primary/30 rounded-xl text-xs font-bold transition-all">
                          📷 Scan Next Student
                        </button>
                      )}
                    </div>
                  )}

                  {showNewSession && (
                    <div className="bg-card shadow-sm border border-teal-500/10 rounded-xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <p className="text-[10px] font-bold text-teal-600 dark:text-teal-400 uppercase tracking-widest">Session Options</p>
                        <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/20 bg-violet-500/10 px-2.5 py-1 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                          <SparklesIcon className="h-3 w-3" />
                          {sessions[0]?.start_time && sessions[0]?.end_time ? 'Recent class time suggested' : 'Current time suggested'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input type="date" value={newSession.session_date}
                          onChange={e => setNewSession(f => ({ ...f, session_date: e.target.value }))}
                          className="px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 transition-colors" />
                        <input type="time" value={newSession.start_time}
                          onChange={e => setNewSession(f => ({ ...f, start_time: e.target.value }))}
                          className="px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 transition-colors" />
                        <input type="time" value={newSession.end_time}
                          onChange={e => setNewSession(f => ({ ...f, end_time: e.target.value }))}
                          className="px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-500 transition-colors" />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3">
                        <input type="text" value={newSession.topic}
                          onChange={e => setNewSession(f => ({ ...f, topic: e.target.value }))}
                          placeholder={nextTopic || 'Topic (optional)'}
                          className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-teal-500 transition-colors" />
                        <button onClick={createCustomSession} disabled={!newSession.session_date || creatingSession}
                          className="px-4 py-2.5 bg-teal-600/20 text-teal-600 dark:text-teal-400 border border-teal-500/20 rounded-xl text-xs font-bold hover:bg-teal-600/30 transition-all disabled:cursor-not-allowed disabled:opacity-50">
                          {creatingSession ? 'Creating…' : 'Confirm & Create'}
                        </button>
                      </div>
                      <p className="text-[10px] text-muted-foreground px-1">
                        Session will be linked to {currentClassTerm || 'this class term'} for clean logs and report scoring.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Attendance sheet */}
            {loading && (
              <div className="text-center py-12"><div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto" /></div>
            )}

            {!loading && selectedSession && students.length === 0 && (
              <div className="text-center py-12 px-4 bg-card shadow-sm border border-border rounded-xl space-y-3">
                <UserGroupIcon className="w-12 h-12 mx-auto text-muted-foreground mb-1" />
                {unconfirmedStudents.length > 0 ? (
                  <>
                    <p className="text-amber-800 dark:text-amber-200 font-black">
                      0 students confirmed for the current session in this class ({unconfirmedStudents.length} carried over from 3rd Term).
                    </p>
                    <p className="text-muted-foreground text-xs max-w-md mx-auto">
                      Confirm or promote returning students on the class page first so attendance only tracks active current-session learners.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      {selectedClass && (
                        <a
                          href={`/dashboard/classes/${selectedClass}`}
                          className="inline-block px-4 py-2 bg-teal-700 text-white rounded-xl text-xs font-black hover:bg-teal-800 transition-all"
                        >
                          Go to Class → Confirm or Promote {unconfirmedStudents.length} Students
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setStudents(unconfirmedStudents);
                          const nextAtt: Record<string, { status: string; notes: string }> = { ...attendance };
                          unconfirmedStudents.forEach((s: any) => {
                            if (!nextAtt[s.id]) nextAtt[s.id] = { status: 'present', notes: '' };
                          });
                          setAttendance(nextAtt);
                        }}
                        className="inline-block px-4 py-2 bg-card border border-border text-muted-foreground hover:text-foreground rounded-xl text-xs font-bold transition-all"
                      >
                        Load 3rd-Term Roster Anyway ({unconfirmedStudents.length})
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-muted-foreground font-semibold">No enrolled students found for this class.</p>
                    <p className="text-muted-foreground text-sm mt-1">Enroll students first from the class detail page.</p>
                    {selectedClass && (
                      <a
                        href={`/dashboard/classes/${selectedClass}`}
                        className="inline-block mt-4 px-4 py-2 bg-teal-600/20 text-teal-600 dark:text-teal-400 border border-teal-500/20 rounded-xl text-xs font-bold hover:bg-teal-600/30 transition-all"
                      >
                        Go to Class → Enroll Students
                      </a>
                    )}
                  </>
                )}
              </div>
            )}

            {!loading && selectedSession && students.length > 0 && (
              <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
                <div className="p-5 border-b border-border flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-bold text-foreground">
                      {currentSession?.session_date && new Date(currentSession.session_date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                      {currentSession?.topic && ` — ${currentSession.topic}`}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{students.length} students</p>
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    {isCanMark && previousSessionForDraft && (
                      <button
                        type="button"
                        onClick={applyPreviousPattern}
                        disabled={reusingPattern}
                        title="Copy only attendance statuses into this unsaved draft; session notes are never copied"
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-violet-500/20 bg-violet-500/10 px-3 py-2 text-xs font-bold text-violet-700 transition-colors hover:bg-violet-500/20 disabled:opacity-50 dark:text-violet-300 sm:flex-none"
                      >
                        {reusingPattern ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <SparklesIcon className="h-3.5 w-3.5" />}
                        Previous pattern
                      </button>
                    )}
                    {/* Mark all buttons */}
                    {isCanMark && ['present', 'absent'].map(s => (
                      <button key={s} onClick={() => {
                        const next: Record<string, { status: string; notes: string }> = {};
                        students.forEach((st: any) => next[st.id] = { status: s, notes: attendance[st.id]?.notes ?? '' });
                        setAttendance(next);
                        setSaved(false);
                      }}
                        className="flex-1 sm:flex-none px-3 py-1.5 text-xs font-bold text-muted-foreground bg-card shadow-sm hover:bg-muted rounded-xl transition-colors capitalize">
                        All {s}
                      </button>
                    ))}
                    <button onClick={handlePrintSession}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-card shadow-sm hover:bg-muted text-muted-foreground hover:text-foreground border border-border rounded-xl transition-colors">
                      <PrinterIcon className="w-4 h-4" />
                    </button>
                    {isCanMark && (
                      <button onClick={handleSave} disabled={saving}
                        className="flex flex-1 items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold bg-teal-600 hover:bg-teal-500 text-foreground rounded-xl transition-colors disabled:opacity-50 sm:flex-none">
                        {saving ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : saved ? <CheckIcon className="w-3.5 h-3.5" /> : <ClipboardDocumentCheckIcon className="w-3.5 h-3.5" />}
                        {saving ? 'Saving…' : saved ? 'Saved!' : 'Save Attendance'}
                      </button>
                    )}
                  </div>
                </div>

                {isCanMark && registerTaken && <TaughtInLesson topics={classTopics} classId={selectedClass} sessionId={selectedSession} askedWeek={selectedClass === searchParams.get('class_id') ? Number(searchParams.get('week')) || null : null} />}
                {isCanMark && <NeedsHelp sessions={sessions.slice(currentSessionIndex).map((session) => session.id)} learners={students}
                  className={currentClass?.name ?? 'your class'} scheme={classTopics.scheme} registerTaken={registerTaken} saved={saved} />}

                {/* ── Session Attendance Stats ── */}
                {(() => {
                  const vals = Object.values(attendance);
                  const present = vals.filter((a: any) => a.status === 'present').length;
                  const absent = vals.filter((a: any) => a.status === 'absent').length;
                  const late = vals.filter((a: any) => a.status === 'late').length;
                  const excused = vals.filter((a: any) => a.status === 'excused').length;
                  const summary = attendanceRate(vals.map((a: any) => a.status));
                  const rate = summary.counted > 0 ? Math.round(summary.percentage) : null;
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-5 border-b border-border">
                      <div className="bg-background border border-border p-3">
                        <p className={`text-xl font-black ${rate == null ? 'text-muted-foreground' : rate >= 80 ? 'text-emerald-600 dark:text-emerald-400' : rate >= 60 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{rate == null ? 'Not measured' : `${rate}%`}</p>
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-0.5">Attendance Rate</p>
                      </div>
                      <div className="bg-background border border-border p-3">
                        <p className="text-xl font-black text-emerald-600 dark:text-emerald-400">{present}</p>
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-0.5">On time</p>
                      </div>
                      <div className="bg-background border border-border p-3">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xl font-black text-rose-600 dark:text-rose-400">{absent}</p>
                          {absent > 0 && <span className="w-1.5 h-1.5 bg-rose-500 rounded-full animate-pulse" />}
                        </div>
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-0.5">Absent</p>
                      </div>
                      <div className="bg-background border border-border p-3">
                        <p className="text-xl font-black text-amber-600 dark:text-amber-400">{late + excused}</p>
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mt-0.5">Late / Excused</p>
                      </div>
                    </div>
                  );
                })()}

                <div className="divide-y divide-border">
                  {students.map((student: any, i: number) => {
                    const att = attendance[student.id] ?? { status: 'present', notes: '' };
                    const cfg = STATUS_CONFIG[att.status];
                    return (
                      <div key={student.id} className="px-5 py-4 flex flex-col gap-3 lg:flex-row lg:items-center">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className="w-9 h-9 bg-teal-500/10 border border-teal-500/20 rounded-xl flex items-center justify-center text-sm font-black text-teal-600 dark:text-teal-400 flex-shrink-0">
                            {student.full_name?.charAt(0) ?? '?'}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground text-sm">{student.full_name}</p>
                            <p className="text-xs text-muted-foreground truncate">{student.email}</p>
                          </div>
                        </div>
                        <div className="flex w-full flex-col gap-2 lg:w-auto lg:flex-row lg:items-center lg:flex-shrink-0">
                          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                            {Object.entries(STATUS_CONFIG).map(([val, c]) => (
                              <button key={val} onClick={() => {
                                if (!isCanMark) return;
                                setAttendance(a => ({ ...a, [student.id]: { ...a[student.id], status: val } }));
                                setSaved(false);
                              }}
                                disabled={!isCanMark}
                                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all ${att.status === val ? `${c.color} scale-105` : 'bg-card shadow-sm border-border text-muted-foreground hover:bg-muted'} ${!isCanMark ? 'cursor-default' : ''}`}>
                                {c.label}
                              </button>
                            ))}
                          </div>
                          <input type="text" value={att.notes} placeholder="Notes"
                            readOnly={!isCanMark}
                            onChange={e => {
                              if (!isCanMark) return;
                              setAttendance(a => ({ ...a, [student.id]: { ...a[student.id], notes: e.target.value } }));
                              setSaved(false);
                            }}
                            className="w-full lg:w-32 px-2 py-1.5 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-teal-500 transition-colors" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Summary bar */}
                <div className="px-5 py-4 border-t border-border bg-muted/20 flex flex-wrap gap-4 text-xs text-muted-foreground">
                  {Object.entries(STATUS_CONFIG).map(([s, c]) => {
                    const count = Object.values(attendance).filter(a => a.status === s).length;
                    return <span key={s} className={`font-bold ${c.color.split(' ')[1]}`}>{c.label}: {count}</span>;
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* Tab Content: ATTENDANCE LOG */}
        {activeTab === 'log' && (
          <div className="space-y-6">
            <div className="bg-card shadow-sm border border-border rounded-xl p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">Attendance History</h2>
                <p className="text-muted-foreground text-sm">
                  Review {currentClass?.name ?? 'class'} attendance across {sessions.length} session{sessions.length !== 1 ? 's' : ''}
                  {currentClassTerm ? ` · ${currentClassTerm}` : ''}
                </p>
              </div>
              <button
                onClick={handlePrintLog}
                disabled={!selectedClass || students.length === 0}
                className="flex w-full items-center justify-center gap-2 px-6 py-3 bg-muted hover:bg-muted disabled:opacity-40 text-foreground text-xs font-bold rounded-xl transition-all border border-border sm:w-auto"
              >
                <PrinterIcon className="w-4 h-4" /> Print Full Report
              </button>
            </div>

            <div className="bg-card shadow-sm border border-border rounded-xl overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="px-6 py-4 text-left text-[10px] font-black uppercase text-muted-foreground tracking-widest">Student Information</th>
                    <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-muted-foreground tracking-widest">Attended</th>
                    <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-muted-foreground tracking-widest">Late / Excused</th>
                    <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-muted-foreground tracking-widest">Attendance %</th>
                    <th className="px-6 py-4 text-right text-[10px] font-black uppercase text-muted-foreground tracking-widest">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {students.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-sm">
                        {unconfirmedStudents.length > 0 ? (
                          <div className="space-y-2.5">
                            <p className="font-black text-amber-800 dark:text-amber-200">
                              0 students confirmed for the current session in this class ({unconfirmedStudents.length} carried over from 3rd Term).
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <Link
                                href={`/dashboard/classes/${selectedClass}?operation=roster`}
                                className="inline-block rounded-xl bg-teal-700 px-4 py-2 text-xs font-black text-white hover:bg-teal-800"
                              >
                                Go to Class → Confirm or Promote {unconfirmedStudents.length} Students
                              </Link>
                              <button
                                type="button"
                                onClick={() => setStudents(unconfirmedStudents)}
                                className="inline-block rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-muted-foreground hover:text-foreground"
                              >
                                Show 3rd-Term Roster in Log ({unconfirmedStudents.length})
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">No confirmed students in this class yet.</span>
                        )}
                      </td>
                    </tr>
                  )}
                  {students.map(student => {
                    const studentRecords = fullAttendanceData.filter(d => d.user_id === student.id);
                    const summary = attendanceRate(studentRecords.map(r => r.status), sessions.length);
                    const late = studentRecords.filter(r => r.status === 'late').length;
                    const excused = studentRecords.filter(r => r.status === 'excused').length;
                    const rate = summary.counted > 0 ? Math.round(summary.percentage) : null;

                    return (
                      <tr key={student.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4 text-sm">
                          <div className="font-bold text-foreground">{student.full_name}</div>
                          <div className="text-[10px] text-muted-foreground font-medium">{student.email}</div>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">{summary.attended}</span>
                          <span className="text-muted-foreground mx-1">/</span>
                          <span className="text-muted-foreground">{summary.counted}</span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="text-amber-600 dark:text-amber-400 font-bold" title={`${late} late, ${excused} excused`}>{late} / {excused}</span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <div className="flex flex-col items-center gap-1.5">
                            <span className={`text-sm font-black ${rate == null ? 'text-muted-foreground' : rate >= 75 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{rate == null ? 'Not measured' : `${rate}%`}</span>
                            <div className="w-16 h-1 bg-card shadow-sm rounded-full overflow-hidden">
                              <div className={`h-full ${rate != null && rate >= 75 ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${rate ?? 0}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          {rate == null ? (
                            <span className="px-2 py-1 bg-muted text-muted-foreground text-[10px] font-black uppercase rounded-xl border border-border">Not measured</span>
                          ) : rate >= 75 ? (
                            <span className="px-2 py-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase rounded-xl border border-emerald-500/20">Good Standing</span>
                          ) : rate >= 50 ? (
                            <span className="px-2 py-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase rounded-xl border border-amber-500/20">At Risk</span>
                          ) : (
                            <span className="px-2 py-1 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[10px] font-black uppercase rounded-xl border border-rose-500/20">Critical</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
