// @refresh reset
'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import SchoolWipeButton from '@/components/schools/SchoolWipeButton';
import { createClient } from '@/lib/supabase/client';
import {
  BuildingOfficeIcon, MagnifyingGlassIcon, PlusIcon,
  PhoneIcon, EnvelopeIcon, MapPinIcon, UsersIcon,
  ExclamationTriangleIcon, EyeIcon, ChevronDownIcon, KeyIcon,
  CheckCircleIcon, ClockIcon, XCircleIcon, PencilSquareIcon, ShieldCheckIcon,
  XMarkIcon, ClipboardIcon,
  UserGroupIcon, AcademicCapIcon, ChartBarIcon, TrophyIcon, ArrowPathIcon,
  ArrowRightIcon, DocumentTextIcon, ClipboardDocumentListIcon, CalendarDaysIcon,
  ArrowsRightLeftIcon,
} from '@/lib/icons';
import { generateTempPassword } from '@/lib/utils/password';
import { SchoolGalleryViewer } from '@/components/schools/SchoolGalleryViewer';
import { TeacherSwapModal } from '@/components/teachers/TeacherSwapModal';
import { toast } from 'sonner';

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    approved: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    active: 'bg-primary/20   text-primary   border-primary/30',
    pending: 'bg-amber-500/20  text-amber-600 dark:text-amber-400  border-amber-500/30',
    rejected: 'bg-rose-500/20   text-rose-600 dark:text-rose-400   border-rose-500/30',
    inactive: 'bg-muted      text-muted-foreground   border-border',
  };
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border capitalize ${map[status] ?? 'bg-muted text-muted-foreground border-border'}`}>
      {status}
    </span>
  );
}

export default function SchoolsPage() {
  const { profile, loading: authLoading } = useAuth();
  const [schools, setSchools] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [acting, setActing] = useState<string | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creatingSchool, setCreatingSchool] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    schoolType: '',
    contactPerson: '',
    address: '',
    lga: '',
    city: '',
    state: '',
    phone: '',
    email: '',
    password: '',
    studentCount: '',
    programInterest: '',
    status: 'approved',
    enrollmentTypes: ['school'] as string[],
    rillcodQuotaPercent: '0',
    programmeStanding: 'optional',
    sessionsPerWeek: '2',
    examCapture: 'physical',
    testCapture: 'physical',
  });

  const isAdmin = profile?.role === 'admin';
  const [allTeachers, setAllTeachers] = useState<any[]>([]);
  const [assignedTeachers, setAssignedTeachers] = useState<any[]>([]);
  const [teacherModalSearch, setTeacherModalSearch] = useState('');
  const [assignTab, setAssignTab] = useState<'info' | 'teachers' | 'gallery' | 'account'>('info');
  const [assigning, setAssigning] = useState<string | null>(null);
  const [swapTeacherTarget, setSwapTeacherTarget] = useState<{ id: string; full_name: string; email: string } | null>(null);

  const [accEmail, setAccEmail] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [creatingAcc, setCreatingAcc] = useState(false);
  const [accCreated, setAccCreated] = useState<{ email: string; pw: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingSchool, setEditingSchool] = useState<any | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [gapCount, setGapCount] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<any | null>(null);

  // Load active teachers directly via role-filtered API (fast & lightweight)
  useEffect(() => {
    if (!isAdmin) return;
    fetch('/api/portal-users?role=teacher', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setAllTeachers((j.data ?? []).filter((u: any) => u.is_active !== false)))
      .catch(() => {});
  }, [isAdmin]);

  // Load teachers assigned to the currently open school + pre-fill account email/password
  useEffect(() => {
    if (!detail?.id) {
      setAssignedTeachers([]);
      setTeacherModalSearch('');
      return;
    }
    setAccEmail(detail.email || '');
    setAccPassword(generateTempPassword());
    fetch(`/api/schools/${detail.id}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (j?.data) {
          setAssignedTeachers(j.data.teacher_schools ?? []);
        }
      })
      .catch(() => {});
  }, [detail?.id]); // eslint-disable-line

  useEffect(() => {
    if (authLoading || !profile || !isAdmin) return;
    let cancelled = false;
    async function load() {
      if (hasLoadedRef.current) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/schools${showArchived ? '?archived=true' : ''}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load schools');
        if (!cancelled) {
          setSchools(json.data ?? []);
          hasLoadedRef.current = true;
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? 'Failed to load schools');
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }
    load();
    checkGaps();
    return () => { cancelled = true; };
  }, [profile?.id, isAdmin, authLoading, showArchived]); // eslint-disable-line

  const checkGaps = async () => {
    try {
      const res = await fetch('/api/admin/sync-users');
      const json = await res.json();
      if (res.ok) setGapCount(json.gaps?.schools_needing_portal ?? 0);
    } catch { /* ignore */ }
  };

  const handleSync = async () => {
    if (!confirm('This will create portal accounts for all schools without one. Continue?')) return;
    setSyncing(true); setSyncResult(null);
    try {
      const res = await fetch('/api/admin/sync-users', { method: 'POST' });
      const json = await res.json();
      setSyncResult(json);
      const schoolsRes = await fetch('/api/schools');
      const schoolsJson = await schoolsRes.json();
      if (schoolsRes.ok) setSchools(schoolsJson.data ?? []);
      await checkGaps();
    } catch (e: any) {
      setSyncResult({ error: e.message });
    }
    setSyncing(false);
  };

  const updateStatus = async (id: string, status: 'approved' | 'rejected') => {
    setActing(id);
    try {
      const res = await fetch(`/api/approvals/schools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: status }),
      });
      if (res.ok) {
        setSchools(prev => prev.map(s => s.id === id ? { ...s, status } : s));
        if (detail?.id === id) setDetail((d: any) => ({ ...d, status }));
        const target = schools.find(s => s.id === id);
        toast.success(`${target?.name || 'School'} marked ${status}`);
        if (target?.email) {
          fetch('/api/schools/notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: target.email, status, schoolName: target.name }),
          }).catch(() => null);
        }
      }
    } catch { /* ignore */ }
    setActing(null);
  };

  const toggleEnrollmentType = (value: string) => {
    setCreateForm(prev => ({
      ...prev,
      enrollmentTypes: prev.enrollmentTypes.includes(value)
        ? prev.enrollmentTypes.filter(t => t !== value)
        : [...prev.enrollmentTypes, value]
    }));
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation shown inside the modal so users always see what's missing
    setFormError(null);
    if (!createForm.name.trim()) {
      setFormError('School Name is required.');
      return;
    }
    if (!createForm.contactPerson.trim()) {
      setFormError('Contact Person is required.');
      return;
    }
    if (!createForm.email.trim()) {
      setFormError('Email address is required for portal account linkage.');
      return;
    }

    setCreatingSchool(true);
    setError(null);
    try {
      const payload = {
        name: createForm.name.trim(),
        school_type: createForm.schoolType || null,
        contact_person: createForm.contactPerson || null,
        address: createForm.address || null,
        lga: createForm.lga || null,
        city: createForm.city || null,
        state: createForm.state || null,
        phone: createForm.phone || null,
        email: createForm.email || null,
        student_count: createForm.studentCount ? parseInt(createForm.studentCount, 10) : null,
        program_interest: createForm.programInterest
          ? createForm.programInterest.split(',').map(p => p.trim()).filter(Boolean)
          : [],
        status: createForm.status || 'approved',
        enrollment_types: createForm.enrollmentTypes.length ? createForm.enrollmentTypes : ['school'],
        rillcod_quota_percent: parseFloat(createForm.rillcodQuotaPercent) || 0,
        programme_standing: createForm.programmeStanding === 'compulsory' ? 'compulsory' : 'optional',
        sessions_per_week: createForm.sessionsPerWeek === '1' ? 1 : 2,
        exam_capture: createForm.examCapture === 'cbt' ? 'cbt' : 'physical',
        test_capture: createForm.testCapture === 'cbt' ? 'cbt' : 'physical',
        is_active: true,
      };

      if (editingSchool) {
        const res = await fetch(`/api/schools/${editingSchool.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to update school');
        setSchools(prev => prev.map(s => s.id === json.data.id ? json.data : s));
        if (detail?.id === json.data.id) setDetail(json.data);
        toast.success(`Updated ${json.data?.name || 'school'}`);
        setEditingSchool(null);
      } else {
        const res = await fetch('/api/schools', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to create school');

        // If created as approved by admin, run the approval API immediately to generate Portal Account
        if (payload.status === 'approved') {
          const approvalRes = await fetch(`/api/approvals/schools`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: json.school.id,
              action: 'approved',
              ...(createForm.password ? { password: createForm.password } : {}),
            }),
          });
          if (!approvalRes.ok) {
            const approvalJson = await approvalRes.json().catch(() => ({}));
            throw new Error(approvalJson.error ?? 'School created but portal account generation failed');
          }
          const approvalJson = await approvalRes.json();
          // Show credentials if returned
          if (approvalJson.credentials) {
            setAccCreated({ email: approvalJson.credentials.email, pw: approvalJson.credentials.password });
            setAssignTab('account');
            setDetail(json.school);
          }
          // Refresh list
          const reloadRes = await fetch('/api/schools');
          const reloadJson = await reloadRes.json();
          if (reloadRes.ok) setSchools(reloadJson.data ?? []);
          toast.success(`Created ${payload.name} & generated portal login`);
        } else {
          setSchools(prev => [json.school, ...prev]);
          toast.success(`Created ${payload.name}`);
        }
      }

      setShowCreate(false);
      setCreateForm({
        name: '',
        schoolType: '',
        contactPerson: '',
        address: '',
        lga: '',
        city: '',
        state: '',
        phone: '',
        email: '',
        password: '',
        studentCount: '',
        programInterest: '',
        status: 'approved',
        enrollmentTypes: ['school'],
        rillcodQuotaPercent: '0',
        programmeStanding: 'optional',
        sessionsPerWeek: '2',
        examCapture: 'physical',
        testCapture: 'physical',
      });
    } catch (e: any) {
      setFormError(e.message ?? 'Failed to save school');
      toast.error(e.message ?? 'Failed to save school');
    } finally {
      setCreatingSchool(false);
    }
  };

  const handleRestore = async (id: string) => {
    setRestoring(id);
    try {
      const res = await fetch(`/api/schools/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore' }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? 'Failed to restore school');
      }
      // Restored school leaves the archived list
      setSchools(prev => prev.filter(s => s.id !== id));
      toast.success('School restored to active list');
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to restore school');
    } finally {
      setRestoring(null);
    }
  };

  const handleDeleteSchool = async (id: string) => {
    if (!confirm('Archive this school? It will be removed from all lists but its records (students, staff, finance, reports) are preserved and it can be restored later.')) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/schools/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? 'Failed to archive school');
      }
      setSchools(prev => prev.filter(s => s.id !== id));
      if (detail?.id === id) setDetail(null);
      toast.success('School archived safely (records preserved)');
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to archive school');
    } finally {
      setDeleting(null);
    }
  };

  const startEdit = (school: any) => {
    setEditingSchool(school);
    setCreateForm({
      name: school.name || '',
      schoolType: school.school_type || '',
      contactPerson: school.contact_person || '',
      address: school.address || '',
      lga: school.lga || '',
      city: school.city || '',
      state: school.state || '',
      phone: school.phone || '',
      email: school.email || '',
      password: '',
      studentCount: school.student_count?.toString() || '',
      programInterest: school.program_interest?.join(', ') || '',
      status: school.status || 'approved',
      enrollmentTypes: school.enrollment_types || ['school'],
      rillcodQuotaPercent: (school as any).rillcod_quota_percent?.toString() || '0',
      programmeStanding: school.programme_standing === 'compulsory' ? 'compulsory' : 'optional',
      sessionsPerWeek: school.sessions_per_week === 1 ? '1' : '2',
      examCapture: school.exam_capture === 'cbt' ? 'cbt' : 'physical',
      testCapture: school.test_capture === 'cbt' ? 'cbt' : 'physical',
    });
    setShowCreate(true);
  };

  const assignTeacher = async (teacherId: string) => {
    if (!detail?.id) return;
    setAssigning(teacherId);
    try {
      const res = await fetch(`/api/schools/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'assign_teacher', teacher_id: teacherId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not assign teacher');
      if (json.data) {
        setAssignedTeachers(prev => [...prev, json.data]);
        toast.success(`Assigned ${json.data?.portal_users?.full_name || 'teacher'} to ${detail.name}`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Could not assign teacher');
    }
    setAssigning(null);
  };

  const removeTeacher = async (assignmentId: string) => {
    if (!detail?.id) return;
    setAssigning(assignmentId);
    try {
      const res = await fetch(`/api/schools/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_teacher', assignment_id: assignmentId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not unassign teacher');
      setAssignedTeachers(prev => prev.filter(t => t.id !== assignmentId));
      toast.success(`Unassigned teacher from ${detail.name}`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not unassign teacher');
    }
    setAssigning(null);
  };

  const createSchoolAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.id || !accEmail.trim()) return;
    setCreatingAcc(true); setError(null);
    try {
      const tempPassword = accPassword.trim() || generateTempPassword();
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: accEmail.trim(),
          password: tempPassword,
          fullName: detail.name,
          role: 'school',
          school_id: detail.id
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create account');
      setAccCreated({ email: accEmail.trim(), pw: tempPassword });
      toast.success(`Portal login created for ${detail.name}`);
      // Refresh list & active school detail silently
      fetch(`/api/schools${showArchived ? '?archived=true' : ''}`)
        .then(r => r.json())
        .then(j => {
          const list = j.data ?? [];
          setSchools(list);
          const refreshed = list.find((x: any) => x.id === detail.id);
          if (refreshed) setDetail(refreshed);
        })
        .catch(() => {});
      void checkGaps();
    } catch (e: any) {
      toast.error(e.message || 'Failed to create portal account');
    } finally {
      setCreatingAcc(false);
    }
  };

  const filtered = schools.filter(s => {
    const q = search.trim().toLowerCase();
    const ms = !q ||
      (s.name ?? '').toLowerCase().includes(q) ||
      (s.email ?? '').toLowerCase().includes(q) ||
      (s.contact_person ?? '').toLowerCase().includes(q) ||
      (s.city ?? '').toLowerCase().includes(q) ||
      (s.state ?? '').toLowerCase().includes(q);
    const mf = filter === 'all'
      ? true
      : filter === 'approved'
        ? (s.status === 'approved' || s.status === 'active')
        : s.status === filter;
    return ms && mf;
  });

  const counts = {
    total: schools.length,
    approved: schools.filter(s => s.status === 'approved' || s.status === 'active').length,
    pending: schools.filter(s => s.status === 'pending').length,
    rejected: schools.filter(s => s.status === 'rejected').length,
  };

  if (authLoading || loading) return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="animate-pulse space-y-2">
          <div className="h-4 bg-muted rounded w-32" />
          <div className="h-8 bg-muted rounded w-64" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-24 animate-pulse" />)}
        </div>
        {[1, 2, 3].map(i => <div key={i} className="bg-card shadow-sm border border-border rounded-xl h-24 animate-pulse" />)}
      </div>
    </div>
  );

  if (profile?.role === 'school') return <SchoolSelfView />;

  if (!isAdmin) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <p className="text-muted-foreground">Admin access required.</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">

      {/* ── Sync Result Modal ── */}
      {syncResult && (
        <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-center justify-center p-4 bg-foreground/35 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="bg-background border border-border rounded-xl w-full max-w-lg shadow-2xl max-h-[80dvh] flex flex-col">
            <div className="flex items-center justify-between p-6 border-b border-border flex-shrink-0">
              <div className="flex items-center gap-3">
                <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-lg font-extrabold text-foreground">School Sync Complete</h2>
              </div>
              <button onClick={() => setSyncResult(null)} className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all">
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {syncResult.error ? (
                <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
                  <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                  <p className="text-rose-600 dark:text-rose-400 text-sm">{syncResult.error}</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'Schools Fixed', value: syncResult.summary?.schools_fixed ?? 0, color: 'text-emerald-600 dark:text-emerald-400' },
                      { label: 'Errors', value: syncResult.summary?.errors ?? 0, color: 'text-rose-600 dark:text-rose-400' },
                    ].map(s => (
                      <div key={s.label} className="bg-card shadow-sm border border-border rounded-xl p-3 text-center">
                        <p className={`text-2xl font-black ${s.color}`}>{s.value}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{s.label}</p>
                      </div>
                    ))}
                  </div>
                  {syncResult.credentials?.filter((c: any) => c.password && !c.password.includes('existing')).length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">New School Credentials — share with each school</p>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {syncResult.credentials.filter((c: any) => c.password && !c.password.includes('existing')).map((c: any, i: number) => (
                          <div key={i} className="bg-card shadow-sm border border-border rounded-xl p-3 font-mono text-xs">
                            <p className="text-foreground font-bold">{c.name}</p>
                            <p className="text-muted-foreground mt-0.5">{c.email}</p>
                            <p className="text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">pw: {c.password}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {syncResult.errors?.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-rose-600/60 dark:text-rose-400/60 uppercase tracking-widest mb-2">Errors ({syncResult.errors.length})</p>
                      <div className="space-y-1 text-xs text-rose-600/80 dark:text-rose-400/80 bg-rose-500/5 border border-rose-500/20 rounded-xl p-3">
                        {syncResult.errors.map((e: string, i: number) => <p key={i}>• {e}</p>)}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="p-4 border-t border-border flex-shrink-0">
              <button onClick={() => setSyncResult(null)} className="w-full py-2.5 bg-primary hover:bg-primary text-primary-foreground font-bold rounded-xl text-sm transition-all">
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-5">

        {/* Compact Header & Live Summary Bar — zero duplicate People tab bar or giant stat cards */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">Partner Schools</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-bold text-muted-foreground">
              <span>{counts.total} total</span>
              <span className="text-border">·</span>
              <span className="text-emerald-700 dark:text-emerald-400">{counts.approved} active</span>
              {counts.pending > 0 && (
                <>
                  <span className="text-border">·</span>
                  <span className="text-amber-700 dark:text-amber-400">{counts.pending} pending</span>
                </>
              )}
              {counts.rejected > 0 && (
                <>
                  <span className="text-border">·</span>
                  <span className="text-rose-700 dark:text-rose-400">{counts.rejected} rejected</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {refreshing && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground">
                <ArrowPathIcon className="w-3.5 h-3.5 animate-spin text-primary" /> Syncing…
              </span>
            )}
            <button
              onClick={handleSync}
              disabled={syncing}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-all disabled:opacity-50 ${gapCount ? 'bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/30'
                : 'bg-background border border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
            >
              {syncing ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckCircleIcon className="w-4 h-4" />}
              {syncing ? 'Syncing…' : gapCount ? `Sync Logins (${gapCount})` : 'Sync Logins'}
            </button>
            <button
              onClick={() => { setEditingSchool(null); setShowCreate(true); }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:opacity-90 text-primary-foreground text-xs font-black rounded-xl transition-opacity shadow-sm"
            >
              <PlusIcon className="w-4 h-4" /> Add School
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
            <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            <p className="text-rose-600 dark:text-rose-400 text-sm">{error}</p>
          </div>
        )}

        {/* Pending alert */}
        {counts.pending > 0 && (
          <div className="flex items-center gap-4 bg-amber-500/10 border border-amber-500/20 rounded-xl p-4">
            <ClockIcon className="w-6 h-6 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <div className="flex-1">
              <p className="font-bold text-amber-600 dark:text-amber-400">{counts.pending} school{counts.pending !== 1 ? 's' : ''} awaiting approval</p>
              <p className="text-xs text-muted-foreground mt-0.5">Review and approve or reject below</p>
            </div>
            <button onClick={() => setFilter('pending')}
              className="px-4 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-bold rounded-xl transition-colors">
              Show Pending
            </button>
          </div>
        )}

        {/* Interactive 4-Card School Overview Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => { setShowArchived(false); setFilter('all'); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              !showArchived && filter === 'all'
                ? 'border-primary/40 bg-primary/[0.06]'
                : 'border-border bg-card hover:border-primary/30'
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Total Schools</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">{counts.total}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">All partner schools</p>
          </button>
          <button
            type="button"
            onClick={() => { setShowArchived(false); setFilter('approved'); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              !showArchived && filter === 'approved'
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : 'border-border bg-card hover:border-emerald-500/30'
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">Active Partners</p>
            <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">{counts.approved}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Approved &amp; running</p>
          </button>
          <button
            type="button"
            onClick={() => { setShowArchived(false); setFilter('pending'); }}
            className={`text-left rounded-2xl border p-3.5 transition-colors ${
              !showArchived && filter === 'pending'
                ? 'border-amber-500/40 bg-amber-500/15'
                : 'border-border bg-card hover:border-amber-500/30'
            }`}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">Awaiting Approval</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">{counts.pending}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Click to review</p>
          </button>
          <div className="rounded-2xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">Portal Accounts</p>
            <p className="text-xl font-black text-foreground tabular-nums mt-0.5">
              {schools.filter((s) => (s.portal_users?.length ?? 0) > 0).length}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {gapCount ? `${gapCount} need login sync` : 'All active synced'}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex gap-3">
          <div className="relative flex-1">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Search schools" type="text" placeholder="Search by name, email, state…" value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors" />
          </div>
          <div className="relative">
            <select value={filter} onChange={e => setFilter(e.target.value)}
              className="pl-4 pr-8 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary cursor-pointer appearance-none">
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="active">Active</option>
              <option value="rejected">Rejected</option>
            </select>
            <ChevronDownIcon className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
          <button
            type="button"
            onClick={() => setShowArchived(v => !v)}
            className={`px-4 py-3 rounded-xl text-sm font-bold border transition-colors whitespace-nowrap ${
              showArchived
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                : 'bg-card border-border text-muted-foreground hover:text-foreground'
            }`}
            title={showArchived ? 'Back to active schools' : 'View archived schools'}
          >
            {showArchived ? '← Active Schools' : '🗄 Archived'}
          </button>
        </div>

        {showArchived && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-amber-600 dark:text-amber-400 font-semibold">
            Viewing archived schools. Their records are preserved — click <strong>Restore</strong> to bring one back.
          </div>
        )}

        {/* Empty */}
        {filtered.length === 0 && !error && (
          <div className="text-center py-20 bg-card shadow-sm border border-border rounded-xl">
            <BuildingOfficeIcon className="w-14 h-14 mx-auto text-muted-foreground mb-4" />
            <p className="text-lg font-semibold text-muted-foreground">No schools found</p>
            <p className="text-sm text-muted-foreground mt-1">Schools appear here once they register via the public form</p>
          </div>
        )}

        {/* School list */}
        {filtered.length > 0 && (
          <div className="bg-card shadow-sm border border-border rounded-xl overflow-hidden">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="font-bold text-foreground flex items-center gap-2">
                <BuildingOfficeIcon className="w-5 h-5 text-primary" /> School Registry
              </h3>
              <span className="text-xs text-muted-foreground">{filtered.length} shown</span>
            </div>
            <div className="divide-y divide-border">
              {filtered.map(s => (
                <div key={s.id} className="p-4 sm:p-5 hover:bg-muted/30 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-start gap-3 sm:gap-4">
                    <div className="flex gap-3 sm:gap-4 flex-1 min-w-0">
                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-primary/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <BuildingOfficeIcon className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-2 flex-wrap mb-1">
                          <span className="font-bold text-foreground leading-snug">{s.name}</span>
                          <StatusBadge status={s.status ?? 'pending'} />
                          {s.portal_users?.length > 0 && (
                            <span className="flex items-center gap-1 px-2 py-0.5 bg-primary/10 text-primary text-[10px] font-black uppercase tracking-tighter rounded-full border border-primary/20">
                              <ShieldCheckIcon className="w-3 h-3" /> Account
                            </span>
                          )}
                          {s.school_type && (
                            <span className="text-xs text-muted-foreground bg-card px-2 py-0.5 rounded-full">{s.school_type}</span>
                          )}
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${s.programme_standing === 'compulsory' ? 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'}`}>
                            {s.programme_standing === 'compulsory' ? 'School papers' : 'Rillcod evidence'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {s.contact_person && <span>{s.contact_person}</span>}
                          {s.email && <span className="flex items-center gap-1 min-w-0"><EnvelopeIcon className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate max-w-[160px] sm:max-w-none">{s.email}</span></span>}
                          {s.phone && (
                            <a
                              href={`https://wa.me/${(() => {
                                const d = String(s.phone).replace(/[^0-9]/g, '');
                                return d.length >= 10 && d.startsWith('0') ? `234${d.slice(1)}` : d;
                              })()}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                              title="Message school on WhatsApp"
                            >
                              <PhoneIcon className="w-3.5 h-3.5" />{s.phone}
                            </a>
                          )}
                          {(s.lga || s.state) && <span className="flex items-center gap-1"><MapPinIcon className="w-3.5 h-3.5" />{[s.lga, s.state].filter(Boolean).join(', ')}</span>}
                          {s.student_count > 0 && <span className="flex items-center gap-1"><UsersIcon className="w-3.5 h-3.5" />{s.student_count} students</span>}
                        </div>
                        {(s.enrollment_types?.length > 0 || s.program_interest?.length > 0) && (
                          <div className="flex gap-1.5 mt-2 flex-wrap">
                            {s.enrollment_types?.map((t: string) => (
                              <span key={t} className="text-[10px] font-bold px-2 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded-full capitalize">{t}</span>
                            ))}
                            {s.program_interest?.map((p: string) => (
                              <span key={p} className="text-[10px] font-bold px-2 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded-full">{p}</span>
                            ))}
                          </div>
                        )}
                        <p className="text-[10px] text-muted-foreground mt-1.5">Registered {new Date(s.created_at).toLocaleDateString()}</p>
                      </div>
                    </div>

                    {/* Unified responsive action row (no mobile/desktop duplication) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border/50 lg:pt-0 lg:border-t-0 lg:flex-shrink-0">
                      <button onClick={() => setDetail(s)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-card shadow-sm hover:bg-muted text-foreground text-[10px] font-black uppercase rounded-xl transition-all border border-border whitespace-nowrap">
                        <EyeIcon className="w-3.5 h-3.5 text-primary" /> Manage
                      </button>
                      {!showArchived && (
                        <>
                          <Link
                            href={`/dashboard/finance?tab=billing&schoolId=${encodeURIComponent(s.id)}`}
                            className="flex items-center gap-1 px-2.5 py-2 bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-[10px] font-bold uppercase rounded-xl transition-all border border-border whitespace-nowrap"
                            title="Open School Billing Documents"
                          >
                            <DocumentTextIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Billing
                          </Link>
                          <Link
                            href={`/dashboard/partnerships?school=${encodeURIComponent(s.name)}`}
                            className="flex items-center gap-1 px-2.5 py-2 bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-[10px] font-bold uppercase rounded-xl transition-all border border-border whitespace-nowrap"
                            title="Open Proposal & MoU Desk for this school"
                          >
                            <ClipboardDocumentListIcon className="w-3.5 h-3.5 text-primary" /> MoU
                          </Link>
                        </>
                      )}
                      {showArchived ? (
                        <button onClick={() => handleRestore(s.id)} disabled={restoring === s.id}
                          className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-400 text-[10px] font-black uppercase rounded-xl transition-all disabled:opacity-50 border border-emerald-500/20 whitespace-nowrap">
                          <CheckCircleIcon className="w-3.5 h-3.5" /> {restoring === s.id ? '…' : 'Restore'}
                        </button>
                      ) : (
                        <>
                          <button onClick={() => startEdit(s)}
                            className="flex items-center gap-1.5 px-3 py-2 bg-card shadow-sm hover:bg-muted text-muted-foreground hover:text-foreground text-[10px] font-black uppercase rounded-xl transition-all border border-border whitespace-nowrap">
                            <PencilSquareIcon className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button onClick={() => handleDeleteSchool(s.id)} disabled={deleting === s.id}
                            title="Deactivate (soft) — records preserved, restorable"
                            className="flex items-center gap-1.5 px-3 py-2 bg-amber-600/10 hover:bg-amber-600/20 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase rounded-xl transition-all disabled:opacity-50 border border-amber-500/20 whitespace-nowrap">
                            <XCircleIcon className="w-3.5 h-3.5" /> {deleting === s.id ? '…' : 'Archive'}
                          </button>
                          <SchoolWipeButton school={{ id: s.id, name: s.name }} onWiped={() => setSchools(prev => prev.filter(x => x.id !== s.id))} />
                          {(s.status === 'pending' || !s.status) && (
                            <button onClick={() => updateStatus(s.id, 'approved')} disabled={acting === s.id}
                              className="flex items-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase rounded-xl transition-all disabled:opacity-50 whitespace-nowrap shadow-sm">
                              <CheckCircleIcon className="w-3.5 h-3.5" /> Approve
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Detail modal */}
        {detail && (
          <div className="mobile-native-dialog fixed inset-0 bg-foreground/35 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-background border border-border rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
              <div className="flex items-center justify-between p-6 border-b border-border flex-shrink-0">
                <div className="flex items-center gap-4">
                  <div>
                    <h3 className="font-bold text-foreground text-lg">{detail.name}</h3>
                    <StatusBadge status={detail.status ?? 'pending'} />
                  </div>
                  <Link
                    href={`/dashboard/timetable?school_id=${detail.id}`}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase rounded-xl transition-all shadow-sm"
                  >
                    <CalendarDaysIcon className="w-3.5 h-3.5" /> View Timetable
                  </Link>
                </div>
                <button onClick={() => { setDetail(null); setAssignTab('info'); }} className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                  <XCircleIcon className="w-5 h-5" />
                </button>
              </div>

              {/* Modal tabs */}
              <div className="flex gap-1 p-3 border-b border-border bg-white/[0.02] flex-shrink-0">
                {(['info', 'teachers', 'gallery', 'account'] as const).map(t => (
                  <button key={t} onClick={() => setAssignTab(t)}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold capitalize transition-all ${assignTab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-card shadow-sm hover:text-foreground'
                      }`}>
                    {t === 'teachers'
                      ? `Teachers (${assignedTeachers.length})`
                      : t === 'account'
                        ? 'Portal Account'
                        : t === 'gallery'
                          ? 'Gallery'
                          : 'School Info'}
                  </button>
                ))}
              </div>

              <div className="overflow-y-auto flex-1">
                {assignTab === 'info' && (
                  <div className="p-6 space-y-4 text-sm">
                    {[
                      { label: 'School Type', value: detail.school_type },
                      { label: 'Result pathway', value: detail.programme_standing === 'compulsory' ? 'School papers — First Test, Second Test and Examination' : 'Rillcod evidence — classwork, projects and Rillcod assessments' },
                      { label: 'Teaching sessions / week', value: detail.sessions_per_week === 1 ? 'Once' : 'Twice' },
                      { label: 'Test sitting', value: detail.programme_standing === 'compulsory' ? (detail.test_capture === 'cbt' ? 'CBT' : 'Printed paper') : null },
                      { label: 'Exam sitting', value: detail.programme_standing === 'compulsory' ? (detail.exam_capture === 'cbt' ? 'CBT (advanced labs)' : 'Printed paper') : null },
                      { label: 'Contact Person', value: detail.contact_person },
                      { label: 'School\u2019s email', value: detail.email },
                      { label: 'Phone', value: detail.phone },
                      { label: 'Address', value: detail.address },
                      { label: 'LGA / State', value: [detail.lga, detail.state].filter(Boolean).join(', ') },
                      { label: 'Student Count', value: detail.student_count ? `${detail.student_count} students` : null },
                      { label: 'Programme interests', value: detail.program_interest?.join(', ') },
                      { label: 'Registered', value: detail.created_at ? new Date(detail.created_at).toLocaleDateString() : null },
                    ].map(({ label, value }) => value ? (
                      <div key={label} className="flex items-start gap-3 py-2 border-b border-border last:border-0">
                        <span className="text-muted-foreground w-28 flex-shrink-0 text-xs uppercase tracking-wider font-semibold pt-0.5">{label}</span>
                        <span className="text-muted-foreground min-w-0 break-words">{value}</span>
                      </div>
                    ) : null)}
                    {detail.enrollment_types?.length > 0 && (
                      <div className="flex items-start gap-3 py-2 border-b border-border">
                        <span className="text-muted-foreground w-28 flex-shrink-0 text-xs uppercase tracking-wider font-semibold pt-0.5">Enrol Types</span>
                        <div className="flex flex-wrap gap-1.5">
                          {detail.enrollment_types.map((t: string) => (
                            <span key={t} className="text-[10px] font-bold px-2.5 py-1 bg-primary/10 text-primary border border-primary/20 rounded-full capitalize">{t}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {assignTab === 'teachers' && (
                  <div className="p-4 space-y-4">
                    {/* Already assigned */}
                    <div>
                      <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">Assigned</p>
                      {assignedTeachers.length === 0 ? (
                        <p className="text-muted-foreground text-sm text-center py-4">No teachers assigned yet</p>
                      ) : (
                        <div className="space-y-2">
                          {assignedTeachers.map((ts: any) => {
                            const t = ts.portal_users ?? ts;
                            return (
                              <div key={ts.id} className="flex items-center gap-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl px-4 py-3">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary from-primary to-primary flex items-center justify-center text-xs font-black text-foreground flex-shrink-0">
                                  {(t.full_name ?? '?')[0]}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-foreground text-sm truncate">{t.full_name}</p>
                                  <p className="text-xs text-muted-foreground truncate">{t.email}</p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSwapTeacherTarget({
                                        id: ts.teacher_id ?? t.id,
                                        full_name: t.full_name ?? t.email ?? 'Teacher',
                                        email: t.email ?? '',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 rounded-xl transition-all"
                                    title="Swap this teacher's classes at this school to another or new teacher"
                                  >
                                    <ArrowsRightLeftIcon className="w-3.5 h-3.5" /> Swap
                                  </button>
                                  <button onClick={() => removeTeacher(ts.id)} disabled={assigning === ts.id}
                                    className="px-2.5 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 rounded-xl transition-all disabled:opacity-50">
                                    Unassign
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Available to assign */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Available Teachers</p>
                      </div>
                      {allTeachers.length > 4 && (
                        <div className="relative">
                          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                          <input
                            type="text"
                            aria-label="Filter available teachers"
                            value={teacherModalSearch}
                            onChange={(e) => setTeacherModalSearch(e.target.value)}
                            placeholder="Filter teachers by name or email…"
                            className="w-full pl-8 pr-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary"
                          />
                        </div>
                      )}
                      <div className="space-y-2">
                        {allTeachers
                          .filter(t => !assignedTeachers.some((ts: any) => ts.teacher_id === t.id))
                          .filter(t => {
                            const q = teacherModalSearch.trim().toLowerCase();
                            return !q || (t.full_name || '').toLowerCase().includes(q) || (t.email || '').toLowerCase().includes(q);
                          })
                          .map(t => (
                            <div key={t.id} className="flex items-center gap-3 bg-card shadow-sm border border-border rounded-xl px-4 py-3">
                              <div className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-black flex-shrink-0">
                                {(t.full_name ?? '?')[0]}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-foreground text-sm truncate">{t.full_name}</p>
                                <p className="text-xs text-muted-foreground truncate">{t.email}</p>
                              </div>
                              <button onClick={() => assignTeacher(t.id)} disabled={assigning === t.id}
                                className="px-3 py-1.5 text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-xl transition-all disabled:opacity-50">
                                {assigning === t.id ? '…' : 'Assign'}
                              </button>
                            </div>
                          ))}
                        {allTeachers.filter(t => !assignedTeachers.some((ts: any) => ts.teacher_id === t.id)).length === 0 && (
                          <p className="text-muted-foreground text-sm text-center py-4">All active teachers are already assigned</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* The evidence a school accumulates: photographs and clips from its own
                    sessions. This is where they come from — a proposal's strip of real
                    classrooms, and the capstone a report points a QR code at. */}
                {assignTab === 'gallery' && (
                  <div className="p-4 sm:p-6">
                    <SchoolGalleryViewer schoolId={detail.id} schoolName={detail.name} />
                  </div>
                )}

                {assignTab === 'account' && (
                  <div className="p-6 space-y-5">
                    {Array.isArray(detail.portal_users) && detail.portal_users.length > 0 && !accCreated && (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-black uppercase tracking-wider">
                          <ShieldCheckIcon className="w-4 h-4 shrink-0" />
                          Linked School Portal Login{detail.portal_users.length > 1 ? 's' : ''}
                        </div>
                        <div className="space-y-1.5">
                          {detail.portal_users.map((pu: any) => (
                            <div key={pu.id} className="flex items-center justify-between gap-2 bg-card border border-border rounded-lg px-3 py-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-bold text-foreground truncate">{pu.full_name || detail.name}</p>
                                <p className="font-mono text-muted-foreground truncate">{pu.email}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(pu.email || '');
                                  toast.success('Portal email copied');
                                }}
                                className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold text-foreground shrink-0"
                              >
                                Copy
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-sm text-muted-foreground">
                      {Array.isArray(detail.portal_users) && detail.portal_users.length > 0
                        ? 'Add an additional school administrator login below if needed.'
                        : 'Create a portal account so this school can log in and view their students & reports.'}
                    </p>

                    {accCreated ? (
                      <div className="space-y-4">
                        <div className="text-center py-5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                          <ShieldCheckIcon className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                          <h4 className="font-bold text-foreground">Portal Account Created</h4>
                          <p className="text-xs text-muted-foreground mt-1">Share these login details with the school administrator.</p>
                        </div>

                        {[
                          { label: 'Login Email', value: accCreated.email },
                          { label: 'Temporary Password', value: accCreated.pw },
                        ].map(({ label, value }) => (
                          <div key={label}>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">{label}</p>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 px-4 py-2.5 bg-card shadow-sm border border-border rounded-xl text-foreground font-mono text-sm select-all">
                                {value}
                              </code>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(value);
                                  toast.success(`${label} copied`);
                                }}
                                className="p-2.5 bg-card shadow-sm hover:bg-muted border border-border rounded-xl text-muted-foreground hover:text-foreground transition-colors">
                                <ClipboardIcon className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              const msg = `Welcome to Rillcod Technologies, ${detail.name}!\n\nSchool Portal Login: https://rillcod.com/login\nEmail: ${accCreated.email}\nTemporary Password: ${accCreated.pw}\n\nPlease sign in and change your password on first login.`;
                              const digits = String(detail.phone || '').replace(/[^0-9]/g, '');
                              const target = digits.length >= 10 && digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
                              window.open(
                                target ? `https://wa.me/${target}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`,
                                '_blank',
                                'noopener,noreferrer',
                              );
                            }}
                            className="w-full flex items-center justify-center gap-2 py-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl transition-all"
                          >
                            <PhoneIcon className="w-4 h-4" /> Send via WhatsApp
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(`School Portal Login: https://rillcod.com/login\nEmail: ${accCreated.email}\nPassword: ${accCreated.pw}`);
                              toast.success('Login details copied');
                              setAccCreated(null);
                            }}
                            className="w-full flex items-center justify-center gap-2 py-3 bg-primary hover:opacity-90 text-primary-foreground text-xs font-black rounded-xl transition-all"
                          >
                            <ClipboardIcon className="w-4 h-4" /> Copy &amp; Done
                          </button>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={createSchoolAccount} className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School&apos;s email (for signing in)</label>
                          <input type="email" required value={accEmail} onChange={e => setAccEmail(e.target.value)}
                            placeholder="admin@school.com" className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary" />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest">Initial Password</label>
                            <button
                              type="button"
                              onClick={() => setAccPassword(generateTempPassword())}
                              className="text-[11px] font-black text-primary hover:underline"
                            >
                              Generate
                            </button>
                          </div>
                          <input type="text" required value={accPassword} onChange={e => setAccPassword(e.target.value)}
                            placeholder="At least 8 characters" className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary" />
                        </div>
                        <button type="submit" disabled={creatingAcc}
                          className="w-full flex justify-center items-center gap-2 py-3 bg-primary hover:opacity-90 text-primary-foreground font-bold rounded-xl transition-all disabled:opacity-50">
                          {creatingAcc ? 'Creating…' : <><KeyIcon className="w-4 h-4" /> Create Portal Account</>}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>

              {assignTab === 'info' && (detail.status === 'pending' || !detail.status) && (
                <div className="flex gap-3 p-6 border-t border-border flex-shrink-0">
                  <button onClick={() => updateStatus(detail.id, 'approved')} disabled={acting === detail.id}
                    className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold rounded-xl transition-all disabled:opacity-50">
                    Approve School
                  </button>
                  <button onClick={() => updateStatus(detail.id, 'rejected')} disabled={acting === detail.id}
                    className="flex-1 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-bold rounded-xl transition-all disabled:opacity-50">
                    Reject
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {showCreate && (
          <div className="mobile-native-dialog fixed inset-0 bg-foreground/35 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-background border border-border rounded-xl w-full max-w-xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
              <div className="flex items-center justify-between p-6 border-b border-border">
                <div>
                  <h3 className="font-bold text-foreground text-lg">{editingSchool ? 'Edit School' : 'Add Partner School'}</h3>
                  <p className="text-xs text-muted-foreground">{editingSchool ? `Modifying ${editingSchool.name}` : 'Create a school directly from the admin dashboard'}</p>
                </div>
                <button onClick={() => { setShowCreate(false); setEditingSchool(null); }} className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                  <XCircleIcon className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleCreateSchool} className="p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    <ExclamationTriangleIcon className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School Name *</label>
                    <input
                      value={createForm.name}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="School name"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School Type</label>
                    <input
                      value={createForm.schoolType}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, schoolType: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="Basic / Secondary / Unified"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-widest text-muted-foreground">Result pathway</label>
                    <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-muted/20 p-1.5 sm:grid-cols-2" role="radiogroup" aria-label="School result pathway">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={createForm.programmeStanding !== 'compulsory'}
                        onClick={() => setCreateForm(prev => ({ ...prev, programmeStanding: 'optional' }))}
                        className={`min-h-16 rounded-xl border px-3 py-2.5 text-left transition-colors ${createForm.programmeStanding !== 'compulsory' ? 'border-cyan-500/40 bg-cyan-500/10 text-foreground shadow-sm' : 'border-transparent text-muted-foreground hover:bg-card'}`}
                      >
                        <span className="block text-sm font-black">Rillcod evidence</span>
                        <span className="mt-0.5 block text-[11px] leading-4">Classwork, projects and Rillcod assessments drive the result.</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={createForm.programmeStanding === 'compulsory'}
                        onClick={() => setCreateForm(prev => ({ ...prev, programmeStanding: 'compulsory' }))}
                        className={`min-h-16 rounded-xl border px-3 py-2.5 text-left transition-colors ${createForm.programmeStanding === 'compulsory' ? 'border-violet-500/40 bg-violet-500/10 text-foreground shadow-sm' : 'border-transparent text-muted-foreground hover:bg-card'}`}
                      >
                        <span className="block text-sm font-black">School papers</span>
                        <span className="mt-0.5 block text-[11px] leading-4">First Test, Second Test and Examination are authoritative.</span>
                      </button>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                      One central switch for this school. It changes future drafts and teaching tools; published reports keep the pathway recorded when they were released.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Teaching sessions per week</label>
                    <select
                      value={createForm.sessionsPerWeek}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, sessionsPerWeek: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary appearance-none"
                    >
                      <option value="2">Twice (most schools)</option>
                      <option value="1">Once</option>
                    </select>
                  </div>
                  {createForm.programmeStanding === 'compulsory' ? (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School tests</label>
                        <select
                          value={createForm.testCapture}
                          onChange={(e) => setCreateForm(prev => ({ ...prev, testCapture: e.target.value }))}
                          className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary appearance-none"
                        >
                          <option value="physical">Printed First and Second Test</option>
                          <option value="cbt">CBT First and Second Test</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School examination</label>
                        <select
                          value={createForm.examCapture}
                          onChange={(e) => setCreateForm(prev => ({ ...prev, examCapture: e.target.value }))}
                          className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary appearance-none"
                        >
                          <option value="physical">Printed examination paper</option>
                          <option value="cbt">CBT — advanced labs sit here</option>
                        </select>
                      </div>
                      <p className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-5 text-muted-foreground sm:col-span-2">
                        Rillcod continues teaching on school instruction weeks. These choices only control how the school&apos;s official tests and examination are captured; they do not change the teaching timetable.
                      </p>
                    </>
                  ) : (
                    <p className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-5 text-muted-foreground sm:col-span-2">
                      Rillcod supplies the teaching sequence and CBT evaluations for optional-programme learners.
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Contact Person</label>
                    <input
                      value={createForm.contactPerson}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, contactPerson: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="Principal / Admin"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Status</label>
                    <select
                      value={createForm.status}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, status: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary appearance-none"
                    >
                      <option value="approved">Approved</option>
                      <option value="pending">Pending</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Address</label>
                  <input
                    value={createForm.address}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, address: e.target.value }))}
                    className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                    placeholder="School address"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">LGA</label>
                    <input
                      value={createForm.lga}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, lga: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="LGA"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">City</label>
                    <input
                      value={createForm.city}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, city: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="City"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">State</label>
                    <input
                      value={createForm.state}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, state: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="State"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Phone</label>
                    <input
                      value={createForm.phone}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, phone: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="+234..."
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">School&apos;s email</label>
                    <input
                      type="email"
                      value={createForm.email}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, email: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="email@school.com"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Student Count</label>
                    <input
                      type="number"
                      value={createForm.studentCount}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, studentCount: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                      placeholder="500"
                    />
                  </div>
                </div>

                <div className="bg-primary/5 border border-primary/10 rounded-xl p-4">
                  <div className="flex items-center gap-3 mb-4">
                    <ChartBarIcon className="w-4 h-4 text-primary" />
                    <span className="text-xs font-extrabold text-foreground uppercase tracking-widest">Financial & Quota terms</span>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Rillcod Quota Percent (%)</label>
                    <div className="flex items-center gap-4">
                      <input
                        type="range" min="0" max="100" step="1"
                        value={createForm.rillcodQuotaPercent}
                        onChange={(e) => setCreateForm(prev => ({ ...prev, rillcodQuotaPercent: e.target.value }))}
                        className="flex-1 h-2 bg-muted rounded-xl appearance-none cursor-pointer"
                      />
                      <input
                        type="number"
                        value={createForm.rillcodQuotaPercent}
                        onChange={(e) => setCreateForm(prev => ({ ...prev, rillcodQuotaPercent: e.target.value }))}
                        className="w-20 px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-2 italic">The percentage of fees collected by the school that belongs to Rillcod Technologies.</p>
                  </div>
                </div>

                {/* Portal account password — only relevant when creating a new approved school */}
                {!editingSchool && createForm.status === 'approved' && (
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                      Portal Account Password
                      <span className="ml-2 normal-case font-normal text-muted-foreground">(leave blank to auto-generate)</span>
                    </label>
                    <input
                      type="text"
                      value={createForm.password}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, password: e.target.value }))}
                      className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-mono"
                      placeholder="At least 6 characters"
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">This will be the school&apos;s login password. Share it with them after creation.</p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Program Interests (comma separated)</label>
                  <input
                    value={createForm.programInterest}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, programInterest: e.target.value }))}
                    className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                    placeholder="Coding Fundamentals, Robotics"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-2">Enrollment Types</label>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {['school', 'online', 'in_person', 'special'].map((type) => (
                      <label key={type} className="flex items-center gap-2 bg-card shadow-sm border border-border rounded-xl px-3 py-2">
                        <input
                          type="checkbox"
                          checked={createForm.enrollmentTypes.includes(type)}
                          onChange={() => toggleEnrollmentType(type)}
                          className="h-4 w-4 rounded border-border bg-muted"
                        />
                        <span className="capitalize">{type}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingSchool}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-primary hover:bg-primary text-primary-foreground font-bold rounded-xl transition-all disabled:opacity-50"
                >
                  {creatingSchool ? 'Saving…' : <>{editingSchool ? <PencilSquareIcon className="w-4 h-4" /> : <PlusIcon className="w-4 h-4" />} {editingSchool ? 'Update School' : 'Create School'}</>}
                </button>
              </form>
            </div>
          </div>
        )}

        {swapTeacherTarget && detail && (
          <TeacherSwapModal
            teacher={swapTeacherTarget}
            assignedSchoolNames={[detail.name]}
            schoolScope={{ id: detail.id, name: detail.name }}
            otherTeachers={allTeachers
              .filter(t => t.id !== swapTeacherTarget.id)
              .map(t => ({
                id: t.id,
                full_name: t.full_name || t.email || 'Teacher',
                email: t.email || '',
                is_active: t.is_active,
              }))}
            onClose={() => setSwapTeacherTarget(null)}
            onComplete={(result) => {
              setSwapTeacherTarget(null);
              const summary = result.replacementName
                ? `Handed ${result.classesMoved} class(es) at ${detail.name} to ${result.replacementName}.`
                : `Detached ${result.classesMoved} class(es) at ${detail.name}.`;
              if (result.credentials) {
                toast.success(`${summary} New login: ${result.credentials.email} / ${result.credentials.tempPassword}`, { duration: 12000 });
              } else {
                toast.success(summary);
              }
              // Refresh assigned teachers (correct key: teacher_schools!) and full teacher list
              fetch(`/api/schools/${detail.id}`, { cache: 'no-store' })
                .then(r => r.json())
                .then(j => setAssignedTeachers(j.data?.teacher_schools ?? []));
              fetch('/api/portal-users?role=teacher', { cache: 'no-store' })
                .then(r => r.json())
                .then(j => setAllTeachers((j.data ?? []).filter((u: any) => u.is_active !== false)));
            }}
          />
        )}

      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   SCHOOL SELF VIEW — shown when a school-role user visits /schools
════════════════════════════════════════════════════════════ */
function SchoolSelfView() {
  const { profile } = useAuth();
  const [stats, setStats] = useState({ students: 0, teachers: 0, avgScore: 0, submissions: 0 });
  const [recentStudents, setRecentStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!profile?.school_id) { setLoading(false); return; }
    load();
  }, [profile?.school_id]); // eslint-disable-line

  async function load() {
    setLoading(true);
    const supabase = createClient();
    const sid = profile?.school_id || '';
    const sname = profile?.school_name;

    const [studentsRes, teachersRes, recentRes] = await Promise.allSettled([
      supabase.from('portal_users').select('id', { count: 'exact', head: true }).eq('school_id', sid).eq('role', 'student').eq('is_active', true),
      supabase.from('teacher_schools').select('id', { count: 'exact', head: true }).eq('school_id', sid),
      supabase.from('students')
        .select('id, full_name, status, grade_level, created_at')
        .eq('school_id', sid)
        .order('created_at', { ascending: false })
        .limit(6),
    ]);

    // 2-step grades: avoid portal_users!inner FK ambiguity — live session only
    const { resolveAssignmentTermId, filterByAssignmentSession } = await import('@/lib/assignments/session');
    const liveTermId = await resolveAssignmentTermId(supabase as any, {});
    const { data: rawGrades } = await supabase
      .from('assignment_submissions')
      .select('grade, portal_user_id, user_id, assignments(term_id)')
      .not('grade', 'is', null)
      .limit(800);

    let grades: any[] = filterByAssignmentSession((rawGrades ?? []) as any[], liveTermId);
    if (grades.length > 0) {
      const uids = [...new Set(grades.map((g: any) => g.portal_user_id ?? g.user_id).filter(Boolean))];
      if (uids.length > 0) {
        const { data: uData } = await supabase
          .from('portal_users').select('id, school_id, school_name').in('id', uids);
        const umap: Record<string, any> = {};
        (uData ?? []).forEach((u: any) => { umap[u.id] = u; });
        grades = grades.filter((g: any) => {
          const u = umap[g.portal_user_id ?? g.user_id];
          return u?.school_id === sid || (sname && u?.school_name === sname);
        });
      } else {
        grades = [];
      }
    }

    const studentCount = studentsRes.status === 'fulfilled' ? (studentsRes.value.count ?? 0) : 0;
    const teacherCount = teachersRes.status === 'fulfilled' ? (teachersRes.value.count ?? 0) : 0;
    const avgScore = grades.length
      ? Math.round(grades.reduce((a: number, g: any) => a + Number(g.grade), 0) / grades.length)
      : 0;
    const recent = recentRes.status === 'fulfilled' ? (recentRes.value.data ?? []) : [];

    setStats({ students: studentCount, teachers: teacherCount, avgScore, submissions: grades.length });
    setRecentStudents(recent);
    setLoading(false);
  }

  if (loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const quickActions = [
    { name: 'My Students', href: '/dashboard/students', icon: UserGroupIcon, desc: 'View & manage student roster' },
    { name: 'Grades & Reports', href: '/dashboard/grades', icon: ChartBarIcon, desc: 'View student grades' },
    { name: 'Student Reports', href: '/dashboard/results', icon: DocumentTextIcon, desc: 'Progress report cards' },
    { name: 'Timetable', href: '/dashboard/timetable', icon: CalendarDaysIcon, desc: 'View class schedule' },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Header */}
        <div className="bg-background border border-border rounded-xl p-6 sm:p-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 -translate-y-12 translate-x-12 w-64 h-64 bg-card opacity-5 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 translate-y-12 -translate-x-12 w-48 h-48 bg-primary opacity-20 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10">
            <span className="inline-block px-3 py-1 bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider rounded-full mb-3">
              School Portal
            </span>
            <h1 className="text-3xl font-extrabold text-foreground">{profile?.school_name ?? 'My School'}</h1>
            <p className="text-primary text-sm mt-2">
              {now ? now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : ''}
            </p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Registered Students', value: stats.students, icon: UserGroupIcon, gradient: 'from-primary to-primary from-primary to-primary' },
            { label: 'Assigned Teachers', value: stats.teachers, icon: AcademicCapIcon, gradient: 'from-primary to-primary' },
            { label: 'Avg Performance', value: `${stats.avgScore}%`, icon: ChartBarIcon, gradient: 'from-primary to-primary from-primary to-primary' },
            { label: 'Graded Submissions', value: stats.submissions, icon: ClipboardDocumentListIcon, gradient: 'from-primary to-primary from-primary to-primary' },
          ].map(({ label, value, icon: Icon, gradient }) => (
            <div key={label} className="bg-card shadow-sm border border-border rounded-xl p-6 hover:bg-white/8 hover:border-border transition-all">
              <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center mb-4 shadow-lg`}>
                <Icon className="h-5 w-5 text-foreground" />
              </div>
              <p className="text-3xl font-extrabold text-foreground">{value}</p>
              <p className="text-muted-foreground text-sm mt-1">{label}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-6">

            {/* Quick Actions */}
            <div className="bg-card shadow-sm border border-border rounded-xl p-6">
              <h2 className="text-lg font-bold text-foreground mb-5">Quick Actions</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {quickActions.map(({ name, href, icon: Icon, desc }) => (
                  <Link key={name} href={href}
                    className="group flex items-start gap-4 p-4 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 transition-all">
                    <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/20 flex items-center justify-center flex-shrink-0 group-hover:bg-primary/25 transition-colors">
                      <Icon className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-foreground text-sm">{name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            {/* Recent Student Registrations */}
            <div className="bg-card shadow-sm border border-border rounded-xl p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-foreground">Recent Student Registrations</h2>
                <button onClick={load} className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title="Refresh">
                  <ArrowPathIcon className="w-4 h-4" />
                </button>
              </div>
              {recentStudents.length === 0 ? (
                <div className="text-center py-8">
                  <UserGroupIcon className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground text-sm">No students registered yet</p>
                  <Link href="/dashboard/classes" className="inline-flex items-center gap-1.5 mt-3 text-xs text-primary hover:text-primary transition-colors">
                    <PlusIcon className="w-3.5 h-3.5" /> Add learners in their class
                  </Link>
                </div>
              ) : (
                <div className="space-y-1">
                  {recentStudents.map((s, i) => (
                    <div key={s.id} className={`flex items-center gap-3 py-3 ${i < recentStudents.length - 1 ? 'border-b border-border' : ''}`}>
                      <div className="w-9 h-9 rounded-xl bg-primary/20 flex items-center justify-center flex-shrink-0">
                        <span className="text-primary text-xs font-black">{(s.full_name ?? '?')[0].toUpperCase()}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-foreground text-sm truncate">{s.full_name}</p>
                        <p className="text-xs text-muted-foreground">{s.grade_level ?? 'No grade level'}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold border flex-shrink-0 ${s.status === 'approved' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' :
                        s.status === 'pending' ? 'bg-amber-500/20  text-amber-600 dark:text-amber-400  border-amber-500/30' :
                          'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30'
                        }`}>{s.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* Sidebar */}
          <div className="space-y-5">
            <div className="bg-gradient-to-br from-primary/20 from-primary to-primary/20 border border-primary/20 rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary from-primary to-primary flex items-center justify-center text-xl font-black text-foreground">
                  {(profile?.school_name ?? 'S')[0].toUpperCase()}
                </div>
                <div>
                  <p className="font-bold text-foreground truncate">{profile?.school_name ?? 'My School'}</p>
                  <p className="text-xs text-muted-foreground truncate">{profile?.email}</p>
                </div>
              </div>
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border bg-primary/20 text-primary border-primary/30">
                School Partner
              </span>
              <div className="mt-4 pt-4 border-t border-border space-y-2">
                <Link href="/dashboard/settings"
                  className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors">
                  <ShieldCheckIcon className="w-4 h-4" /> Account Settings
                </Link>
              </div>
            </div>

            <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl">
              <h3 className="font-bold text-foreground text-sm mb-4">Navigate To</h3>
              <div className="space-y-1">
                {[
                  { label: 'School Overview', href: '/dashboard/school-overview', icon: BuildingOfficeIcon },
                  { label: 'My Students', href: '/dashboard/students', icon: UserGroupIcon },
                  { label: 'Grades & Reports', href: '/dashboard/grades', icon: TrophyIcon },
                  { label: 'Messages', href: '/dashboard/inbox', icon: EnvelopeIcon },
                ].map(({ label, href, icon: Icon }) => (
                  <Link key={label} href={href}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted-foreground hover:bg-card shadow-sm hover:text-foreground transition-all group">
                    <Icon className="w-4 h-4 group-hover:text-primary transition-colors" />
                    {label}
                    <ArrowRightIcon className="w-3.5 h-3.5 ml-auto opacity-0 group-hover:opacity-60 transition-opacity" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
