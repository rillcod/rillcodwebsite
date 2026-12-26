// @refresh reset
'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { UserGroupIcon, CheckCircleIcon, ClockIcon, AcademicCapIcon, ChevronDownIcon, ArrowPathIcon, UserIcon, StarIcon, BookOpenIcon, ClipboardDocumentListIcon, XMarkIcon, SparklesIcon } from '@/lib/icons';
import { AddStudentModal } from '@/features/students/components/AddStudentModal';
import { SINGLE_GRADES } from '@/lib/classes/naming';
import { fetchCardConfig, buildSingleCardHtml, openPrintWindow, holderCode, type CardHolder } from '@/lib/cards/printCard';
import { compareClassNames } from '@/lib/cards/exportRoster';
import { ClassListMaker } from '@/components/classes/ClassListMaker';
import { PeopleTools, PLAIN_BUTTON, MAIN_BUTTON } from '@/components/people/PeopleList';
import { matchesPerson } from '@/lib/people/search';
import { cardPreviewPage } from '@/lib/cards/preview-page';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { resultWord, type ListStudent } from '@/lib/classes/class-list';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { isSpecialEnrollment } from '@/lib/registration/enrollment-types';
import { getSessionBoundary, isStudentInCurrentSession } from '@/lib/academic/session-scope';
import { ResultTermPicker, type ResultTerm } from '@/components/reports/ResultTermPicker';
import { fetchTermStudents, reportFlags, type TermStudent } from '@/lib/reports/term-students';

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground';
const BOX = 'mobile-native-dialog fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4';
const BOX_CARD = 'w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xl';

// ─── Link Parent Modal (inline on students page) ──────────────
function LinkParentModal({ student, onClose, onSaved }: {
  student: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const hasParent = !!student.parent_email;
  const [form, setForm] = useState({
    email: student.parent_email ?? '',
    full_name: student.parent_name ?? '',
    phone: student.parent_phone ?? '',
    relationship: student.parent_relationship ?? 'Guardian',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.email || !form.full_name) { setError('Email and full name are required'); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch('/api/parents/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email,
          full_name: form.full_name,
          phone: form.phone || null,
          student_id: student.id,
          relationship: form.relationship,
        }),
      });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error); }
      onSaved();
    } catch (err: any) {
      setError(err.message ?? 'Failed to save');
      setSaving(false);
    }
  };

  const handleUnlink = async () => {
    if (!confirm(`Remove parent link from ${student.full_name}?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/parents/manage?student_id=${student.id}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error); }
      onSaved();
    } catch (err: any) {
      setError(err.message ?? 'Failed');
      setSaving(false);
    }
  };

  return (
    <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-300">
      <div role="dialog" aria-modal="true" className="w-full max-w-md bg-card border border-border shadow-2xl rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-border bg-muted/20">
          <div>
            <h2 className="text-sm font-black uppercase tracking-widest text-foreground flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              {hasParent ? 'Edit Parent Link' : 'Link Parent Profile'}
            </h2>
            <p className="text-[10px] text-muted-foreground font-semibold mt-1 uppercase tracking-wider">Student: {student.full_name}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center transition-colors">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <p className="text-xs text-rose-700 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl font-medium">
              ⚠️ {error}
            </p>
          )}
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Parent Email *</label>
            <input type="email" required value={form.email}
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              placeholder="parent@example.com"
              className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors font-medium" />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Full Name *</label>
            <input required value={form.full_name}
              onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))}
              placeholder="Parent's full name"
              className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors font-medium" />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Phone</label>
            <input type="tel" value={form.phone}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
              placeholder="+234 …"
              className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors font-medium" />
          </div>
          <div className="relative">
            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5">Relationship</label>
            <select value={form.relationship} onChange={e => setForm(f => ({ ...f, relationship: e.target.value }))}
              className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-primary transition-colors font-medium appearance-none cursor-pointer">
              {['Guardian', 'Father', 'Mother', 'Sibling', 'Uncle', 'Aunt', 'Other'].map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <div className="absolute right-4 bottom-3.5 pointer-events-none text-muted-foreground/60">
              <ChevronDownIcon className="w-4 h-4" />
            </div>
          </div>
          <div className="flex gap-3 pt-3 border-t border-border mt-4">
            {hasParent && (
              <button type="button" onClick={handleUnlink} disabled={saving}
                className="px-4 py-2.5 border border-rose-300 dark:border-rose-500/30 bg-rose-100 dark:bg-rose-500/10 text-[10px] font-black uppercase tracking-widest text-rose-900 dark:text-rose-400 hover:bg-rose-200 dark:hover:bg-rose-500/20 rounded-xl transition-all disabled:opacity-50">
                Unlink
              </button>
            )}
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 bg-muted hover:bg-muted/80 text-[10px] font-black uppercase tracking-widest text-foreground rounded-xl transition-all">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary/95 disabled:opacity-50 text-primary-foreground text-[10px] font-black uppercase tracking-widest rounded-xl transition-all shadow-lg shadow-primary/10">
              {saving ? 'Saving…' : hasParent ? 'Update' : 'Link Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Canonical grade vocabulary — the single dropdown source of truth (Nursery 1-3, Basic 1-6,
// JSS 1-3, SS 1-3). Shared with the report builder, roster and class naming.
const GRADE_LEVELS_LIST = SINGLE_GRADES;

// Natural Nigerian school grade order for sorting (canonical + legacy no-space variants)
const GRADE_ORDER: Record<string, number> = {};
[...GRADE_LEVELS_LIST, 'JSS1','JSS2','JSS3','SS1','SS2','SS3'].forEach((g, i) => { GRADE_ORDER[g] = i; });
function sortByGrade(a: string, b: string) {
  const oa = GRADE_ORDER[a] ?? 99;
  const ob = GRADE_ORDER[b] ?? 99;
  return oa !== ob ? oa - ob : a.localeCompare(b);
}

// ─── Edit Enrolled Student Modal ──────────────────────────────
function EditEnrolledModal({ student, schools, onClose, onSaved }: {
  student: any;
  schools: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    full_name: student.full_name || '',
    phone: student.phone || '',
    grade_level: student.grade || student.grade_level || '',
    school_id: student.school_id || '',
    gender: student.gender || '',
    date_of_birth: student.date_of_birth || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.full_name.trim()) { setError('Full name is required'); return; }
    setSaving(true); setError(null);
    try {
      const schoolName = schools.find(s => s.id === form.school_id)?.name ?? null;
      const res = await fetch(`/api/portal-users/${student.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: form.full_name.trim(),
          phone: form.phone.trim() || null,
          grade: form.grade_level || null,
          grade_level: form.grade_level || null,
          school_id: form.school_id || null,
          school_name: schoolName,
          gender: form.gender || null,
          date_of_birth: form.date_of_birth || null,
        }),
      });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error ?? 'Failed to update'); }
      onSaved();
    } catch (err: any) {
      setError(err.message ?? 'Failed to save');
      setSaving(false);
    }
  };

  const fieldCls = 'w-full px-4 py-2.5 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors rounded-xl font-medium';
  const labelCls = 'text-[10px] font-black text-muted-foreground uppercase tracking-widest block mb-1.5';

  return (
    <div className="mobile-native-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-300">
      <div role="dialog" aria-modal="true" className="w-full max-w-md bg-card border border-border shadow-2xl rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-border bg-muted/20">
          <div>
            <h2 className="text-sm font-black uppercase tracking-widest text-foreground flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              Edit Student Details
            </h2>
            <p className="text-[10px] text-muted-foreground font-semibold mt-1 uppercase tracking-wider">{student.full_name} — Enrolled Profile</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center transition-colors">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {error && <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl font-medium">⚠️ {error}</p>}

          <div>
            <label className={labelCls}>Full Name <span className="text-primary">*</span></label>
            <input type="text" required value={form.full_name}
              onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))}
              placeholder="Student's full name" className={fieldCls} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="relative">
              <label className={labelCls}>Grade / Level</label>
              <select value={form.grade_level} onChange={e => setForm(f => ({ ...f, grade_level: e.target.value }))}
                className={`${fieldCls} appearance-none cursor-pointer pr-10`}>
                <option value="">Select…</option>
                {GRADE_LEVELS_LIST.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
              <div className="absolute right-4 bottom-3.5 pointer-events-none text-muted-foreground/60">
                <ChevronDownIcon className="w-4 h-4" />
              </div>
            </div>
          </div>

          <div>
            <label className={labelCls}>Phone</label>
            <input type="tel" value={form.phone}
              onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
              placeholder="+234 …" className={fieldCls} />
          </div>

          {schools.length > 0 && (
            <div className="relative">
              <label className={labelCls}>School</label>
              <select value={form.school_id} onChange={e => setForm(f => ({ ...f, school_id: e.target.value }))}
                className={`${fieldCls} appearance-none cursor-pointer pr-10`}>
                <option value="">— No School —</option>
                {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <div className="absolute right-4 bottom-3.5 pointer-events-none text-muted-foreground/60">
                <ChevronDownIcon className="w-4 h-4" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="relative">
              <label className={labelCls}>Gender</label>
              <select value={form.gender} onChange={e => setForm(f => ({ ...f, gender: e.target.value }))}
                className={`${fieldCls} appearance-none cursor-pointer pr-10`}>
                <option value="">Select…</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
              <div className="absolute right-4 bottom-3.5 pointer-events-none text-muted-foreground/60">
                <ChevronDownIcon className="w-4 h-4" />
              </div>
            </div>
            <div>
              <label className={labelCls}>Date of Birth</label>
              <input type="date" value={form.date_of_birth}
                onChange={e => setForm(f => ({ ...f, date_of_birth: e.target.value }))}
                className={fieldCls} />
            </div>
          </div>

          <div className="flex gap-3 pt-3 border-t border-border mt-4">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 bg-muted hover:bg-muted/80 text-[10px] font-black uppercase tracking-widest text-foreground rounded-xl transition-all">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary/95 disabled:opacity-50 text-primary-foreground text-[10px] font-black uppercase tracking-widest rounded-xl transition-all shadow-lg shadow-primary/10">
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────
export default function StudentsPage() {
  const { profile, loading: authLoading } = useAuth();
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(useSearchParams().get('search') ?? '');
  const [page, setPage] = useState(1);
  const [currentSessionOnly, setCurrentSessionOnly] = useState(true);
  /** When set, the list is "everyone who had a result in this term", in the class they were in then. */
  const [resultTerm, setResultTerm] = useState<ResultTerm | null>(null);
  const [resultKind, setResultKind] = useState<'all' | 'published' | 'draft'>('all');
  const [termStudents, setTermStudents] = useState<TermStudent[]>([]);
  const [termBusy, setTermBusy] = useState(false);
  const [termError, setTermError] = useState<string | null>(null);
  const [termTick, setTermTick] = useState(0);
  useEffect(() => {
    setTermStudents([]);
    setTermError(null);
    if (!resultTerm) { setTermBusy(false); return; }
    const controller = new AbortController();
    setTermBusy(true);
    fetchTermStudents(resultTerm, { signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted) setTermStudents(rows.filter((s) => s.reports.length > 0)); })
      .catch((cause) => { if (!controller.signal.aborted) setTermError(cause?.message || 'Results for this term could not be loaded.'); })
      .finally(() => { if (!controller.signal.aborted) setTermBusy(false); });
    return () => controller.abort();
  }, [resultTerm, termTick]);
  const chooseResultTerm = (next: ResultTerm | null) => {
    setResultTerm(next);
    setResultKind('all');
    // Class and grade names differ from term to term, so old choices would hide everyone.
    setFilterClassReg('');
    setFilterGradeReg('');
    setFilterSchoolReg('');
    setSelectedForEnrol(new Set());
  };
  const sessionBoundary = getSessionBoundary();
  const [filter, setFilter] = useState('all');
  const [acting, setActing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [activating, setActivating] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{ email: string; tempPassword: string; name: string } | null>(null);
  const [activatePending, setActivatePending] = useState<{ id: string; name: string; school_id: string | null } | null>(null);
  const [activateClassId, setActivateClassId] = useState('');
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editEnrolledStudent, setEditEnrolledStudent] = useState<any | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [linkParentTarget, setLinkParentTarget] = useState<any | null>(null); // student for inline link-parent form
  const [resetPwTarget, setResetPwTarget] = useState<{ id: string; name: string } | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resettingPw, setResettingPw] = useState(false);
  const [resetPwMsg, setResetPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Enrolled portal students (portal_users role=student)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'applications' | 'enrolled' | 'special'>('all');
  const [portalStudents, setPortalStudents] = useState<any[]>([]);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [classMap, setClassMap] = useState<Record<string, string>>({}); // class_id → name
  const [schoolList, setSchoolList] = useState<{ id: string; name: string }[]>([]);

  // Fee filter for enrolled students
  const [feeFilter, setFeeFilter] = useState<'all' | 'paid' | 'pending' | 'overdue' | 'none'>('all');

  // Fee status map: portal_user_id → { status, amount, currency, dueDate }
  type FeeEntry = { status: string; amount: number; currency: string; dueDate: string | null };
  const [feeMap, setFeeMap] = useState<Record<string, FeeEntry>>({});
  const [assigningSchool, setAssigningSchool] = useState<string | null>(null); // portal student id being assigned

  // Registry print filters
  const [filterSchoolReg, setFilterSchoolReg] = useState('');
  const [filterClassReg, setFilterClassReg] = useState('');
  const [filterGradeReg, setFilterGradeReg] = useState('');
  const [filterGender, setFilterGender] = useState('');

  // Bulk enrol
  const [selectedForEnrol, setSelectedForEnrol] = useState<Set<string>>(new Set());
  const [showBulkEnrolModal, setShowBulkEnrolModal] = useState(false);
  const [bulkEnrolError, setBulkEnrolError] = useState<string | null>(null);

  // Bulk unenrol
  const [bulkUnenrolling, setBulkUnenrolling] = useState(false);
  const [classList, setClassList] = useState<any[]>([]);
  const [assigningClass, setAssigningClass] = useState<string | null>(null);
  const [bulkEnrolClassId, setBulkEnrolClassId] = useState('');
  const [bulkEnrolling, setBulkEnrolling] = useState(false);


  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher' || profile?.role === 'school';

  // ── Fetch ──────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!profile || !isStaff) return;
    setLoading(true); setError(null);
    try {
      // Use API route — bypasses RLS, includes teacher_schools for multi-school access
      const res = await fetch('/api/students', { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error ?? 'Failed to load students');
      }
      const json = await res.json();
      setStudents(json.data ?? []);
    } catch (e: any) {
      setError(e.message ?? 'Failed to load students');
    } finally {
      setLoading(false);
    }
  }, [profile, isStaff]);

  const loadPortalStudents = useCallback(async () => {
    if (!profile || !isStaff) return;
    setPortalLoading(true);
    setPortalError(null);
    try {
      const [stuRes, clsRes, schRes, invRes] = await Promise.all([
        fetch('/api/portal-users?role=student&scoped=true&with_reports=1', { cache: 'no-store' }),
        fetch('/api/classes', { cache: 'no-store' }),
        fetch('/api/schools', { cache: 'no-store' }),
        fetch('/api/invoices?limit=500', { cache: 'no-store' }),
      ]);

      const stuJson = await stuRes.json().catch(() => ({}));
      if (!stuRes.ok) throw new Error('Enrolled student accounts could not be loaded.');
      setPortalStudents(stuJson.data ?? []);
      const unavailable: string[] = [];

      if (clsRes.ok) {
        const clsJson = await clsRes.json().catch(() => ({ data: [] }));
        const rows = clsJson.data ?? [];
        setClassList(rows);
        const map: Record<string, string> = {};
        rows.forEach((c: any) => { map[c.id] = c.name; });
        setClassMap(map);
      } else {
        unavailable.push('class names');
      }

      if (schRes.ok) {
        const schJson = await schRes.json().catch(() => ({ data: [] }));
        setSchoolList(schJson.data ?? []);
      } else {
        unavailable.push('school options');
      }

      // Build fee status map keyed by portal_user_id (latest non-cancelled invoice wins)
      if (invRes.ok) {
        const invJson = await invRes.json().catch(() => ({ data: [] }));
        const invoices: any[] = invJson.data ?? [];
        const map2: Record<string, FeeEntry> = {};
        const priority = ['overdue', 'sent', 'pending', 'paid', 'cancelled'];
        invoices
          .filter((inv: any) => inv.portal_user_id && inv.status !== 'cancelled')
          .forEach((inv: any) => {
            const uid = inv.portal_user_id;
            const existing = map2[uid];
            const rank = (s: string) => priority.indexOf(s.toLowerCase());
            if (!existing || rank(inv.status) < rank(existing.status)) {
              map2[uid] = {
                status: inv.status,
                amount: Number(inv.amount ?? 0),
                currency: inv.currency ?? 'NGN',
                dueDate: inv.due_date ?? null,
              };
            }
          });
        setFeeMap(map2);
      } else {
        unavailable.push('fee status');
      }

      if (unavailable.length > 0) {
        setPortalError(`Student accounts loaded, but ${unavailable.join(', ')} could not be refreshed.`);
      }
    } catch (loadError: unknown) {
      setPortalError(
        loadError instanceof Error ? loadError.message : 'Enrolled student accounts could not be loaded.'
      );
    } finally {
      setPortalLoading(false);
    }
  }, [profile, isStaff]);

  // ── Assign portal student to a school ──────────────────────
  const assignStudentSchool = async (studentId: string, schoolId: string) => {
    setAssigningSchool(studentId);
    try {
      const res = await fetch('/api/portal-users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [studentId], update: { school_id: schoolId || null } }),
      });
      if (!res.ok) {
        const j = await res.json();
        alert(j.error || 'Failed to assign school');
        return;
      }
      const school = schoolList.find(s => s.id === schoolId);
      setPortalStudents(prev => prev.map(s =>
        s.id === studentId ? { ...s, school_id: schoolId || null, school_name: school?.name ?? s.school_name } : s
      ));
    } catch (e: any) {
      alert(e.message ?? 'Failed to assign school');
    } finally {
      setAssigningSchool(null);
    }
  };

  // ── Assign or move portal student to a class inline ────────
  const assignStudentClass = async (studentId: string, targetClassId: string, currentClassId?: string | null) => {
    if (targetClassId === (currentClassId ?? '')) return;
    setAssigningClass(studentId);
    try {
      if (!targetClassId) {
        if (!currentClassId || !confirm('Take this learner out of the class? Their login and records stay.')) return;
        const res = await fetch(`/api/classes/${currentClassId}/enroll`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          alert(j.error || 'Failed to remove from class');
          return;
        }
        setPortalStudents(prev => prev.map(p => p.id === studentId ? { ...p, class_id: null, section_class: null } : p));
      } else {
        const res = await fetch(`/api/classes/${targetClassId}/enroll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) {
          alert(j.error || 'Failed to assign class');
          return;
        }
        const clsName = classMap[targetClassId] ?? classList.find((c: any) => c.id === targetClassId)?.name ?? null;
        setPortalStudents(prev => prev.map(p => p.id === studentId ? { ...p, class_id: targetClassId, section_class: clsName ?? p.section_class } : p));
      }
    } catch (e: any) {
      alert(e.message ?? 'Failed to update class placement');
    } finally {
      setAssigningClass(null);
    }
  };

  // ── Bulk enrol ─────────────────────────────────────────────
  const openBulkEnrol = async () => {
    setBulkEnrolClassId('');
    setBulkEnrolError(null);
    setShowBulkEnrolModal(true);
    if (classList.length > 0) return;
    try {
      const response = await fetch('/api/classes', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error();
      setClassList(payload.data ?? []);
    } catch {
      setBulkEnrolError('Classes could not be loaded. Close this and try again.');
    }
  };

  const executeBulkEnrol = async () => {
    if (!bulkEnrolClassId || selectedForEnrol.size === 0) return;
    setBulkEnrolling(true);
    try {
      const res = await fetch(`/api/classes/${bulkEnrolClassId}/enroll`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentIds: [...selectedForEnrol] }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to enrol');
      setShowBulkEnrolModal(false);
      setSelectedForEnrol(new Set());
      setBulkEnrolClassId('');
      await loadPortalStudents();
      const parts: string[] = [`Enrolled ${json.enrolled ?? 0} student${(json.enrolled ?? 0) !== 1 ? 's' : ''}.`];
      if (json.rejectedSchoolBoundary?.length > 0) {
        parts.push(`⚠️ ${json.rejectedSchoolBoundary.length} skipped (wrong school): ${json.rejectedSchoolBoundary.join(', ')}.`);
      }
      alert(parts.join('\n'));
    } catch (e: any) {
      alert(e.message ?? 'Failed to enrol students');
    } finally {
      setBulkEnrolling(false);
    }
  };

  // ── Bulk unenrol ─────────────────────────────────────────────
  const executeBulkUnenrol = async () => {
    if (selectedForEnrol.size === 0 || !confirm(`Take ${selectedWithClassCount} learner${selectedWithClassCount === 1 ? '' : 's'} out of their class? Their logins and records stay.`)) return;
    setBulkUnenrolling(true);
    try {
      // Group selected students by class_id so we can call DELETE per class
      const byClass = new Map<string, string[]>();
      for (const s of portalStudents) {
        if (selectedForEnrol.has(s.id) && s.class_id) {
          if (!byClass.has(s.class_id)) byClass.set(s.class_id, []);
          byClass.get(s.class_id)!.push(s.id);
        }
      }
      if (byClass.size === 0) {
        // All selected students have no class — nothing to do
        alert('None of the selected students are currently assigned to a class.');
        return;
      }
      const results = await Promise.allSettled(
        [...byClass.entries()].map(([classId, ids]) =>
          fetch(`/api/classes/${classId}/enroll`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ studentIds: ids }),
          }).then(async r => { if (!r.ok) { const j = await r.json(); throw new Error(j.error ?? 'Failed'); } })
        )
      );
      const failed = results.filter(r => r.status === 'rejected').length;
      const succeeded = results.length - failed;
      setSelectedForEnrol(new Set());
      await loadPortalStudents();
      if (failed > 0) alert(`${succeeded} class group(s) unenrolled successfully. ${failed} failed — check network or permissions.`);
    } catch (e: any) {
      alert(e.message ?? 'Failed to unenrol students');
    } finally {
      setBulkUnenrolling(false);
    }
  };

  useEffect(() => { setPage(1); }, [search, currentSessionOnly, resultTerm, resultKind, sourceFilter, filter, feeFilter, filterSchoolReg, filterClassReg, filterGradeReg, filterGender]);

  useEffect(() => {
    if (authLoading || !profile) return;
    load();
    loadPortalStudents();
  }, [profile?.id, isStaff, authLoading, load]); // eslint-disable-line

  // ── Approve ────────────────────────────────────────────────
  const approve = async (id: string) => {
    setActing(id);
    setError(null);
    try {
      const res = await fetch('/api/approvals/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'approved' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('The student could not be approved.');
      setStudents(prev => prev.map(s => s.id === id
        ? { ...s, status: 'approved', approved_at: new Date().toISOString(), user_id: 'pending_refresh' }
        : s));
      if (json.credentials) {
        setCredentials({ email: json.credentials.email, tempPassword: json.credentials.password, name: json.credentials.name || 'Student' });
        load(); // Refresh list to get accurate user_id
      }
    } catch (approvalError: unknown) {
      setError(
        approvalError instanceof Error ? approvalError.message : 'The student could not be approved.'
      );
    } finally {
      setActing(null);
    }
  };

  // ── Reject ─────────────────────────────────────────────────
  const reject = async (id: string) => {
    setActing(id);
    setError(null);
    try {
      const res = await fetch('/api/approvals/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'rejected' }),
      });
      await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('The registration could not be rejected.');
      setStudents(prev => prev.map(s => s.id === id ? { ...s, status: 'rejected' } : s));
    } catch (rejectionError: unknown) {
      setError(
        rejectionError instanceof Error ? rejectionError.message : 'The registration could not be rejected.'
      );
    } finally {
      setActing(null);
    }
  };

  // ── Activate portal account ─────────────────────────────────
  const openActivatePicker = async (student: any) => {
    // Lazily load classes if not already loaded
    if (classList.length === 0) {
      try {
        const response = await fetch('/api/classes', { cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error('Class options could not be loaded.');
        setClassList(payload.data ?? []);
      } catch {
        setPortalError('Class options could not be loaded. You can still activate the account without a class and assign it later.');
      }
    }
    setActivateClassId('');
    setActivatePending({ id: student.id, name: student.full_name, school_id: student.school_id ?? null });
  };

  const activatePortalAccount = async (studentId: string, studentName: string, classId?: string) => {
    setActivating(studentId);
    setActivatePending(null);
    try {
      const res = await fetch('/api/students/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, classId: classId || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Activation failed');
      if (json.alreadyActivated) {
        alert(`${studentName} already has a portal account (${json.email}).`);
      } else {
        setCredentials({ email: json.email, tempPassword: json.tempPassword, name: studentName });
        setStudents(prev => prev.map(s => s.id === studentId
          ? { ...s, user_id: json.portalUserId, status: 'approved' } : s));
      }
    } catch (e: any) {
      alert(e.message ?? 'Failed to activate portal account');
    } finally {
      setActivating(null);
    }
  };

  // ── DELETE (pre-portal / application student) ─────────────
  const handleDeleteStudent = async (id: string) => {
    if (!confirm('Are you sure you want to delete this student record?')) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/students/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await res.text());
      setStudents(prev => prev.filter(s => s.id !== id));
    } catch (e: any) {
      alert(e.message ?? 'Failed to delete student');
    } finally {
      setDeleting(null);
    }
  };

  // ── DELETE (enrolled portal student) ──────────────────────
  const handleDeleteEnrolledStudent = async (id: string, name: string, confirmDestroy = false) => {
    if (!confirmDestroy && !confirm(`Delete ${name}'s portal account? This permanently removes their login, progress and all records.`)) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/portal-users/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmDestroy }),
      });
      if (res.status === 409) {
        // Account holds a paid ID card and/or published reports — surface exactly what would be
        // lost (incl. report term + year) and require an explicit second confirmation.
        const j = await res.json().catch(() => ({}));
        setDeleting(null);
        if (confirm(`⚠ ${j.error}\n\nAre you SURE you want to permanently delete ${name}? This cannot be undone and the ID card was already paid for.`)) {
          await handleDeleteEnrolledStudent(id, name, true);
        }
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to delete student');
      }
      setStudents(prev => prev.filter(s => s.id !== id));
    } catch (e: any) {
      alert(e.message ?? 'Failed to delete student');
    } finally {
      setDeleting(null);
    }
  };

  const handleResetStudentPw = async () => {
    if (!resetPwTarget || resetPwValue.length < 8) return;
    setResettingPw(true); setResetPwMsg(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: resetPwTarget.id, newPassword: resetPwValue }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Failed');
      setResetPwMsg({ ok: true, text: `Password updated for ${resetPwTarget.name}` });
      setResetPwValue('');
      setTimeout(() => { setResetPwTarget(null); setResetPwMsg(null); }, 2500);
    } catch (err: any) {
      setResetPwMsg({ ok: false, text: err.message });
    } finally { setResettingPw(false); }
  };

  const startEdit = (s: any) => {
    setEditingStudent(s);
    setShowAdd(true);
  };

  /** The learners on the screen, for the shared list window. */
  const [listOpen, setListOpen] = useState(false);
  const listPeople = (): ListStudent[] => {
    const classById = new Map(classList.map((c: any) => [c.id, c]));
    return filtered.map((s: any) => {
      const enrolled = s._source === 'enrolled';
      const account = enrolled ? s.id : s.user_id;
      return {
        id: s.id, full_name: s.full_name || 'Student', email: s.email || s.student_email || null, grade: s.grade_level || s.grade || null, gender: s.gender ?? null,
        date_of_birth: s.date_of_birth ?? null, parent_name: s.parent_name ?? null, parent_phone: s.parent_phone ?? null, parent_email: s.parent_email ?? null,
        school_name: s.school_name ?? null, class_name: classNameOf(s) || null, programme: classById.get(s.class_id)?.programs?.name ?? null,
        // An application has no account yet, so it has no card code.
        rc: account ? formatAccessCardCodeDisplay(accessCardCodeForStudent(account)) : null,
        status: enrolled ? 'Enrolled' : 'Application',
        ...(resultTerm ? { result: resultWord(s.has_published_report, s.has_draft_report) } : {}),
      };
    });
  };

  const handlePrintLoginSlip = async (s: any) => {
    const portalId = s._source === 'enrolled' ? s.id : (s.user_id || s.id);
    const [cfg, cardRes] = await Promise.all([
      fetchCardConfig('student'),
      fetch(`/api/cards?holder_id=${portalId}&holder_type=student`, { cache: 'no-store' })
        .then(r => r.ok ? r.json() : null).catch(() => null),
    ]);
    const dbCard = cardRes?.data?.[0] ?? null;
    const holder: CardHolder = {
      id: portalId,
      full_name: s.full_name || s.name || 'N/A',
      email: s.email || s.student_email || null,
      school_name: s.school_name || null,
      grade: s.grade_level || s.grade || null,
      section_class: s.section_class || (s.class_id && classMap[s.class_id]) || null,
      card_number: dbCard?.card_number || holderCode(portalId),
      expires_at: dbCard?.expires_at || null,
      verification_code: dbCard?.verification_code || null,
      avatar_url: s.avatar_url || null,
    };
    openPrintWindow(await buildSingleCardHtml(holder, cfg, window.location.origin));
  };

  // ── Unified combined list ───────────────────────────────────
  // Exclude applications that already have a linked portal account (user_id set)
  // — those students already appear in the enrolled (portalStudents) list.
  const enrolledPortalIds = new Set(portalStudents.map((s: any) => s.id));
  const normalizedApplications = students
    .filter((s: any) => !s.user_id || !enrolledPortalIds.has(s.user_id))
    .map(s => ({ ...s, _source: 'application' as const }));
  const portalById = new Map(portalStudents.map((s: any) => [s.id, s]));
  // Only what is shown changes; class_id stays today's because enrol and unenrol use it.
  const enrolledBase: any[] = !resultTerm ? portalStudents : termStudents
    .filter((s) => resultKind === 'all' || reportFlags(s.reports)[resultKind === 'draft' ? 'drafts' : 'published'] > 0)
    .map((s) => {
      const flags = reportFlags(s.reports);
      return {
        ...s,
        ...(portalById.get(s.id) ?? {}),
        section_class: s.placement.class_name || null,
        grade: s.placement.grade || s.grade,
        school_name: s.placement.school_name || s.school_name,
        has_published_report: flags.published > 0,
        has_draft_report: flags.drafts > 0,
        _term: { ...flags, moved_to: s.moved_to },
      };
    });
  const classNameOf = (s: any): string => s._term
    ? s.section_class || ''
    : s.section_class || (s.class_id && classMap[s.class_id]) || '';
  const normalizedEnrolled = enrolledBase.map(s => ({
    ...s, _source: 'enrolled' as const,
    status: s.is_active ? 'active' : 'inactive',
    // portal_users.grade is canonical; expose as grade_level for shared filters/UI.
    grade_level: s.grade || s.grade_level || null,
  }));
  const combined = resultTerm ? normalizedEnrolled as any[] : [...normalizedApplications, ...normalizedEnrolled];

  /** One word for a learner's fee: paid, pending, overdue or none. */
  const feeOf = (id: string): string => {
    const fee = feeMap[id];
    if (!fee) return 'none';
    const status = fee.status.toLowerCase();
    if (status === 'overdue' || (status === 'sent' && fee.dueDate && new Date(fee.dueDate) < new Date())) return 'overdue';
    return status === 'paid' ? 'paid' : 'pending';
  };

  const filtered = combined.filter(s => {
    const q = search.toLowerCase();
    if (currentSessionOnly && !resultTerm && q.length < 2 && !isStudentInCurrentSession(s as any, sessionBoundary)) {
      return false;
    }
    const code = s._source === 'enrolled' ? s.id : s.user_id;
    const ms = !q.trim() || matchesPerson([s.full_name, s.parent_name, s.parent_email, s.parent_phone, s.student_email, s.email, s.phone, s.school_name, s.city, classNameOf(s), code && accessCardCodeForStudent(code)], q);
    const matchSource = sourceFilter === 'all' ||
      (sourceFilter === 'enrolled' && s._source === 'enrolled') ||
      (sourceFilter === 'applications' && s._source === 'application') ||
      (sourceFilter === 'special' && isSpecialEnrollment(s.enrollment_type));
    const matchStatus = filter === 'all' || s.status === filter;
    const matchSchoolReg = !filterSchoolReg || (s.school_name ?? '') === filterSchoolReg;
    const studentClass = classNameOf(s);
    const hasAssignedClass = Boolean(s.class_id || s.section_class);
    const matchClassReg = !filterClassReg ||
      (filterClassReg === '__unassigned__' ? (s._source === 'enrolled' && !hasAssignedClass) :
       filterClassReg === '__assigned__' ? (s._source === 'enrolled' && hasAssignedClass) :
       studentClass === filterClassReg);
    const matchGradeReg = !filterGradeReg || (s.grade_level ?? '') === filterGradeReg;
    const matchGender = !filterGender || (s.gender ?? '').toLowerCase() === filterGender;
    const matchFee = feeFilter === 'all' || (s._source === 'enrolled' && feeOf(s.id) === feeFilter);
    return ms && matchSource && matchStatus && matchSchoolReg && matchClassReg && matchGradeReg && matchFee && matchGender;
  });

  const { visibleRecords, pageCount, currentPage } = cardPreviewPage(filtered, page);

  // Distinct values for registry filter dropdowns (classes smartly scope to selected school)
  const distinctSchoolsReg = [...new Set(combined.map(s => s.school_name).filter(Boolean))].sort() as string[];
  const schoolScopedCombined = filterSchoolReg ? combined.filter(s => (s.school_name ?? '') === filterSchoolReg) : combined;
  const distinctClassesReg = [...new Set([
    ...schoolScopedCombined.map(s => s.section_class).filter(Boolean),
    ...schoolScopedCombined.filter(s => !s._term && s.class_id && classMap[s.class_id]).map(s => classMap[s.class_id]),
  ])].sort(compareClassNames) as string[];
  const distinctGradesReg = [...new Set(combined.map(s => s.grade_level).filter(Boolean))].sort(sortByGrade) as string[];
  const scopedEnrolled = currentSessionOnly && !resultTerm
    ? normalizedEnrolled.filter(s => isStudentInCurrentSession(s as any, sessionBoundary))
    : normalizedEnrolled;
  const scopedApplications = resultTerm ? [] : currentSessionOnly
    ? normalizedApplications.filter(s => isStudentInCurrentSession(s as any, sessionBoundary))
    : normalizedApplications;
  const scopedCombined = [...scopedApplications, ...scopedEnrolled];

  const unassignedEnrolledCount = scopedEnrolled.filter(s => !s.class_id && !s.section_class).length;
  const assignedEnrolledCount = scopedEnrolled.filter(s => Boolean(s.class_id || s.section_class)).length;
  const visibleEnrolledIds = filtered.filter((s: any) => s._source === 'enrolled').map((s: any) => s.id as string);
  const allVisibleEnrolledSelected = visibleEnrolledIds.length > 0 && visibleEnrolledIds.every(id => selectedForEnrol.has(id));
  const selectedWithClassCount = portalStudents.filter(s => selectedForEnrol.has(s.id) && s.class_id).length;

  const pending = scopedApplications.filter(s => s.status === 'pending').length;

  const canManage = profile?.role === 'admin' || profile?.role === 'teacher';
  // ── Calculate age ──────────────────────────────────────────
  const calcAge = (dob?: string) => {
    if (!dob) return null;
    const diff = Date.now() - new Date(dob).getTime();
    return Math.floor(diff / (365.25 * 24 * 3600 * 1000));
  };

  // ─── Loading ───────────────────────────────────────────────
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

  if (profile?.role === 'student') return <StudentSelfView />;

  if (!isStaff) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="text-center">
        <UserGroupIcon className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
        <p className="text-muted-foreground">You don&apos;t have access to this page.</p>
      </div>
    </div>
  );

  return (
    <>
      {listOpen && (
        <ClassListMaker
          people={listPeople()}
          start={{ title: [filterSchoolReg, filterClassReg].filter(Boolean).join(' - ') || 'Student list', columns: ['name', 'grade', 'gender', 'class', 'school', 'programme'], group: 'none' }}
          session={resultTerm ? `${resultTerm.term} ${resultTerm.period}` : sessionBoundary.periodLabel}
          onClose={() => setListOpen(false)}
        />
      )}
      {showBulkEnrolModal && (() => {
        const picked = portalStudents.filter((s) => selectedForEnrol.has(s.id));
        const ids = new Set(picked.map((s) => s.school_id).filter(Boolean));
        const names = new Set(picked.map((s) => s.school_name).filter(Boolean));
        const offered = classList.filter((c: any) => (!ids.size && !names.size) || ids.has(c.school_id) || names.has(c.schools?.name));
        const schools = [...new Set(offered.map((c: any) => c.schools?.name ?? 'No school'))].sort() as string[];
        return (
          <div className={BOX}>
            <div role="dialog" aria-modal="true" aria-label="Put in a class" className={BOX_CARD}>
              <h2 className="text-lg font-bold text-foreground">Put {picked.length} learner{picked.length === 1 ? '' : 's'} in a class</h2>
              {bulkEnrolError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{bulkEnrolError}</p>}
              <label className="block space-y-1 text-sm font-semibold text-foreground">Class
                <select value={bulkEnrolClassId} onChange={(e) => setBulkEnrolClassId(e.target.value)} className={FIELD}>
                  <option value="">Choose a class</option>
                  {schools.map((school) => (
                    <optgroup key={school} label={school}>
                      {offered.filter((c: any) => (c.schools?.name ?? 'No school') === school).map((c: any) => {
                        const full = c.max_students > 0 && (c.current_students ?? 0) >= c.max_students;
                        return <option key={c.id} value={c.id} disabled={full}>{c.name} ({c.current_students ?? 0}{full ? ', full' : ''})</option>;
                      })}
                    </optgroup>
                  ))}
                </select>
              </label>
              <p className="text-sm text-muted-foreground">Anyone already in another class moves to this one. <Link href="/dashboard/classes" className="font-semibold text-primary hover:underline">Make a new class</Link></p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowBulkEnrolModal(false)} className={PLAIN_BUTTON}>Cancel</button>
                <button type="button" onClick={executeBulkEnrol} disabled={!bulkEnrolClassId || bulkEnrolling} className={MAIN_BUTTON}>{bulkEnrolling ? 'Saving…' : 'Put in class'}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Reset Password Modal ── */}
      {resetPwTarget && (
        <div className={BOX}>
          <div role="dialog" aria-modal="true" aria-label="New password" className={BOX_CARD}>
            <h2 className="text-lg font-bold text-foreground">New password for {resetPwTarget.name}</h2>
            <input type="text" autoComplete="off" aria-label="New password" placeholder="At least 8 letters or numbers" value={resetPwValue} onChange={(e) => setResetPwValue(e.target.value)} className={FIELD} />
            {resetPwMsg && <p role="status" className={`text-sm font-semibold ${resetPwMsg.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{resetPwMsg.text}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setResetPwTarget(null); setResetPwMsg(null); }} className={PLAIN_BUTTON}>Cancel</button>
              <button type="button" onClick={handleResetStudentPw} disabled={resettingPw || resetPwValue.length < 8} className={MAIN_BUTTON}>{resettingPw ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Credentials Modal ── */}
      {credentials && (
        <div className={BOX}>
          <div role="dialog" aria-modal="true" aria-label="New login" className={BOX_CARD}>
            <h2 className="text-lg font-bold text-foreground">Login for {credentials.name}</h2>
            <p className="break-all text-sm text-foreground">Email: <strong>{credentials.email}</strong><br />Password: <strong>{credentials.tempPassword}</strong></p>
            <p className="text-sm text-muted-foreground">Copy it now. They choose their own password when they first log in.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { void navigator.clipboard.writeText(`Email: ${credentials.email}\nPassword: ${credentials.tempPassword}`).then(() => toast.success('Copied'), () => toast.error('Could not copy')); }} className={PLAIN_BUTTON}>Copy</button>
              <button type="button" onClick={() => { setCredentials(null); load(); }} className={MAIN_BUTTON}>Done</button>
            </div>
          </div>
        </div>
      )}

      <div className="min-h-screen space-y-4 bg-background text-foreground mobile-page-root">
        <PeopleTabs />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Students</h1>
            <p className="text-sm text-muted-foreground">Tap a name to see everything and act on it.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && <Link href="/dashboard/students/bulk-register" className={PLAIN_BUTTON}>Add many</Link>}
            <button type="button" onClick={() => { setEditingStudent(null); setShowAdd(true); }} className={MAIN_BUTTON}>Add a student</button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-foreground">{error}</p>}
        {portalError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
            <span>{portalError} Existing student records remain visible and unchanged.</span>
            <button type="button" onClick={() => void loadPortalStudents()} disabled={portalLoading} className={PLAIN_BUTTON}>{portalLoading ? 'Trying…' : 'Try again'}</button>
          </div>
        )}

        <PeopleTools
          search={search} onSearch={setSearch}
          labels={{ enrolled: 'In the school', pending: 'Waiting for approval', applications: 'Applications', special: 'Special or summer' }}
          kinds={{ enrolled: scopedEnrolled.length, pending, applications: scopedApplications.length, special: scopedCombined.filter((s: any) => isSpecialEnrollment(s.enrollment_type)).length }}
          kind={filter === 'pending' && sourceFilter === 'applications' ? 'pending' : sourceFilter} total={scopedCombined.length}
          onKind={(kind) => { setSourceFilter((kind === 'pending' ? 'applications' : kind) as typeof sourceFilter); setFilter(kind === 'pending' ? 'pending' : 'all'); }}
          filters={[
            { key: 'school', label: 'School', value: filterSchoolReg || 'all', choices: distinctSchoolsReg.map((v) => ({ value: v, label: v })), onChange: (v) => { setFilterSchoolReg(v === 'all' ? '' : v); setFilterClassReg(''); } },
            { key: 'grade', label: 'Grade', value: filterGradeReg || 'all', choices: distinctGradesReg.map((v) => ({ value: v, label: v })), onChange: (v) => setFilterGradeReg(v === 'all' ? '' : v) },
            { key: 'class', label: 'Class', value: filterClassReg || 'all', choices: [{ value: '__unassigned__', label: `No class (${unassignedEnrolledCount})` }, { value: '__assigned__', label: `In a class (${assignedEnrolledCount})` }, ...distinctClassesReg.map((v) => ({ value: v, label: v }))], onChange: (v) => setFilterClassReg(v === 'all' ? '' : v) },
            { key: 'gender', label: 'Boys or girls', value: filterGender || 'all', choices: [{ value: 'male', label: 'Boys' }, { value: 'female', label: 'Girls' }], onChange: (v) => setFilterGender(v === 'all' ? '' : v) },
            { key: 'status', label: 'Status', value: filter, choices: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Switched off' }, { value: 'pending', label: 'Waiting for approval' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Turned down' }], onChange: setFilter },
            { key: 'fee', label: 'Fees', value: feeFilter, choices: [{ value: 'paid', label: 'Paid' }, { value: 'pending', label: 'Not yet paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'none', label: 'No invoice' }], onChange: (v) => setFeeFilter(v as typeof feeFilter) },
          ]}
          onClear={() => { setSearch(''); setSourceFilter('all'); setFilter('all'); setFilterGender(''); setFilterSchoolReg(''); setFilterGradeReg(''); setFilterClassReg(''); setFeeFilter('all'); }}
          onPrint={() => setListOpen(true)} printing="Print a list" count={filtered.length}
          onRefresh={() => { void load(); void loadPortalStudents(); }} busy={loading || portalLoading}
          more={(
            <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3">
              <ResultTermPicker value={resultTerm} onChange={chooseResultTerm} busy={termBusy} emptyLabel="Today's classes" className={FIELD} />
              {resultTerm ? (
                <select aria-label="Published or draft results" value={resultKind} onChange={(e) => setResultKind(e.target.value as typeof resultKind)} className={FIELD}>
                  <option value="all">Published and draft</option>
                  <option value="published">Has a published result</option>
                  <option value="draft">Has a draft</option>
                </select>
              ) : (
                <select aria-label="Which school year" value={currentSessionOnly ? 'now' : 'all'} onChange={(e) => setCurrentSessionOnly(e.target.value === 'now')} className={FIELD}>
                  <option value="now">This school year, {sessionBoundary.periodLabel}</option>
                  <option value="all">Every school year</option>
                </select>
              )}
              {resultTerm && !termError && <p role="status" className="self-center text-sm text-muted-foreground">{termBusy ? 'Loading that term…' : `${termStudents.length} learners, in the class they were in then.`}</p>}
              {termError && <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-foreground">{termError}<button type="button" onClick={() => setTermTick((n) => n + 1)} className={PLAIN_BUTTON}>Try again</button></p>}
            </div>
          )}
        />

        <section aria-label="Students" className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-border bg-muted/40 px-3 text-sm font-semibold text-foreground sm:px-4">
            {visibleEnrolledIds.length > 0 && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" className="h-5 w-5 accent-primary" checked={allVisibleEnrolledSelected} onChange={() => setSelectedForEnrol((prev) => { const next = new Set(prev); visibleEnrolledIds.forEach((id) => { if (allVisibleEnrolledSelected) next.delete(id); else next.add(id); }); return next; })} />
                Pick all {visibleEnrolledIds.length}
              </label>
            )}
            <span className="ml-auto font-normal text-muted-foreground">{filtered.length} of {combined.length}</span>
          </div>
          {!filtered.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{loading || portalLoading || termBusy ? 'Loading…' : 'Nobody matches. Try fewer letters, or clear the filters.'}</p> : (
            <ul className="divide-y divide-border">
              {visibleRecords.map((s: any) => {
                const enrolled = s._source === 'enrolled';
                const account = enrolled ? s.id : s.user_id;
                const open = expanded === s.id;
                const fee = enrolled ? feeOf(s.id) : 'none';
                const state = enrolled ? (s.is_active ? '' : 'Switched off') : s.status === 'pending' ? 'Waiting for approval' : s.status === 'rejected' ? 'Turned down' : s.user_id ? 'Approved' : 'Approved, no login yet';
                const result = s._term?.drafts > 0 ? 'Draft result' : s.has_published_report ? 'Result out' : '';
                return (
                  <li key={`${s._source}-${s.id}`} className="px-3 py-2.5 sm:px-4">
                    <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
                      {enrolled
                        ? <input type="checkbox" className="mt-2 h-5 w-5 shrink-0 accent-primary" aria-label={`Pick ${s.full_name}`} checked={selectedForEnrol.has(s.id)} onChange={() => setSelectedForEnrol((prev) => { const next = new Set(prev); if (next.has(s.id)) next.delete(s.id); else next.add(s.id); return next; })} />
                        : <span className="w-5 shrink-0" />}
                      <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : s.id)} className="min-h-11 min-w-0 flex-1 text-left">
                        <span className="block break-words text-base font-bold text-foreground">{s.full_name || 'No name'}</span>
                        <span className="block break-words text-sm text-muted-foreground">{[classNameOf(s) || (enrolled ? '' : s.grade_level), s.school_name].filter(Boolean).join(' · ') || 'No school'}</span>
                        <span className="flex flex-wrap gap-x-3 text-sm font-semibold text-muted-foreground">
                          {state && <span className="text-amber-800 dark:text-amber-300">{state}</span>}
                          {enrolled && !classNameOf(s) && <span className="text-amber-800 dark:text-amber-300">No class</span>}
                          {fee !== 'none' && <span className={fee === 'overdue' ? 'text-rose-700 dark:text-rose-300' : ''}>{fee === 'paid' ? 'Fee paid' : fee === 'overdue' ? 'Fee overdue' : 'Fee not yet paid'}</span>}
                          {result && <span>{result}</span>}
                          {s._term?.moved_to && <span>Now in {s._term.moved_to}</span>}
                          {isSpecialEnrollment(s.enrollment_type) && <span>Special programme</span>}
                        </span>
                      </button>
                      {!enrolled && s.status === 'pending' && canManage && (
                        <span className="flex w-full shrink-0 gap-2 pl-8 sm:w-auto sm:pl-0">
                          <button type="button" onClick={() => approve(s.id)} disabled={acting === s.id} className={MAIN_BUTTON}>{acting === s.id ? 'Saving…' : 'Approve'}</button>
                          <button type="button" onClick={() => reject(s.id)} disabled={acting === s.id} className={PLAIN_BUTTON}>Turn down</button>
                        </span>
                      )}
                    </div>

                    {open && (
                      <div className="mt-3 space-y-4 rounded-xl border border-border bg-background p-3 text-sm sm:ml-8 sm:p-4">
                        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                          {([
                            ['Card code', account ? formatAccessCardCodeDisplay(accessCardCodeForStudent(account)) : null],
                            ['Email', s.email || s.student_email], ['Grade', s.grade_level || s.grade], ['Gender', s.gender],
                            ['Age', calcAge(s.date_of_birth) ? `${calcAge(s.date_of_birth)} years` : null],
                            ['Parent', [s.parent_name, s.parent_relationship].filter(Boolean).join(', ')], ['Parent phone', s.parent_phone], ['Parent email', s.parent_email],
                            ['Lives in', [s.city, s.state].filter(Boolean).join(', ')],
                            ...(enrolled ? [] : [
                              ['Wants to learn', s.course_interest || s.interests], ['Best time', s.preferred_schedule],
                              ['Applied', s.created_at ? new Date(s.created_at).toLocaleDateString('en-GB') : null], ['Approved', s.approved_at ? new Date(s.approved_at).toLocaleDateString('en-GB') : null],
                              ['Registration fee', s.registration_payment_at ? `Paid ${new Date(s.registration_payment_at).toLocaleDateString('en-GB')}` : 'Not paid'], ['Payment number', s.registration_paystack_reference],
                            ]),
                          ] as Array<[string, string | null | undefined]>).filter(([, value]) => value).map(([label, value]) => (
                            <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-semibold text-foreground">{value}</dd></div>
                          ))}
                        </dl>

                        {enrolled && profile?.role !== 'school' && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 font-semibold text-foreground">Class now
                              <select value={s.class_id ?? ''} disabled={assigningClass === s.id} onChange={(e) => void assignStudentClass(s.id, e.target.value, s.class_id)} className={`${FIELD} font-normal`}>
                                <option value="">No class</option>
                                {classList.filter((c: any) => c.id === s.class_id || !s.school_id || !c.school_id || c.school_id === s.school_id).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                              </select>
                            </label>
                            <label className="space-y-1 font-semibold text-foreground">School
                              <select value={s.school_id ?? ''} disabled={assigningSchool === s.id} onChange={(e) => assignStudentSchool(s.id, e.target.value)} className={`${FIELD} font-normal`}>
                                <option value="">No school</option>
                                {schoolList.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
                              </select>
                            </label>
                          </div>
                        )}

                        {!enrolled && s.status === 'approved' && !s.user_id && (activatePending?.id === s.id ? (
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="min-w-48 flex-1 space-y-1 font-semibold text-foreground">Class (you can choose later)
                              <select value={activateClassId} onChange={(e) => setActivateClassId(e.target.value)} className={`${FIELD} font-normal`}>
                                <option value="">No class yet</option>
                                {classList.filter((c: any) => !activatePending?.school_id || c.school_id === activatePending?.school_id).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                              </select>
                            </label>
                            <button type="button" onClick={() => activatePortalAccount(s.id, s.full_name, activateClassId || undefined)} disabled={activating === s.id} className={MAIN_BUTTON}>{activating === s.id ? 'Making…' : 'Make login'}</button>
                            <button type="button" onClick={() => setActivatePending(null)} className={PLAIN_BUTTON}>Cancel</button>
                          </div>
                        ) : <button type="button" onClick={() => openActivatePicker(s)} disabled={activating === s.id} className={MAIN_BUTTON}>{activating === s.id ? 'Making…' : 'Make login'}</button>)}

                        <div className="flex flex-wrap gap-2">
                          {(!enrolled || canManage) && <button type="button" onClick={() => enrolled ? setEditEnrolledStudent(s) : startEdit(s)} className={PLAIN_BUTTON}>Edit</button>}
                          {canManage && <button type="button" onClick={() => setLinkParentTarget(s)} className={PLAIN_BUTTON}>{s.parent_email ? 'Edit parent' : 'Add parent'}</button>}
                          {account && <button type="button" onClick={() => void handlePrintLoginSlip(s)} className={PLAIN_BUTTON}>Print card</button>}
                          {enrolled && s.class_id && <Link href={`/dashboard/classes/${s.class_id}?operation=roster`} className={PLAIN_BUTTON}>Open class</Link>}
                          {enrolled && canManage && <button type="button" onClick={() => { setResetPwTarget({ id: s.id, name: s.full_name ?? 'Student' }); setResetPwValue(''); setResetPwMsg(null); }} className={PLAIN_BUTTON}>New password</button>}
                          {!enrolled && <Link href={`/dashboard/students/${s.id}/report`} className={PLAIN_BUTTON}>Report</Link>}
                          {(s.parent_email || (enrolled && s.email)) && <a href={`mailto:${s.parent_email || s.email}`} className={PLAIN_BUTTON}>{s.parent_email ? 'Email parent' : 'Email learner'}</a>}
                          {(!enrolled || canManage) && <button type="button" disabled={deleting === s.id} onClick={() => enrolled ? handleDeleteEnrolledStudent(s.id, s.full_name ?? 'this student') : handleDeleteStudent(s.id)} className={`${PLAIN_BUTTON} text-rose-700 dark:text-rose-300`}>{deleting === s.id ? 'Deleting…' : 'Delete'}</button>}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {pageCount > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-border p-3 text-sm">
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={PLAIN_BUTTON}>Back</button>
              <span className="text-muted-foreground">Page {currentPage} of {pageCount}</span>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className={PLAIN_BUTTON}>Next</button>
            </nav>
          )}
        </section>
        {selectedForEnrol.size > 0 && <div aria-hidden="true" className="h-24" />}
      </div>

      {/* ── Link Parent Modal ────────────────────────────── */}
      {linkParentTarget && (
        <LinkParentModal
          student={linkParentTarget}
          onClose={() => setLinkParentTarget(null)}
          onSaved={() => { setLinkParentTarget(null); load(); }}
        />
      )}

      {selectedForEnrol.size > 0 && (
        <div role="status" className="fixed inset-x-0 bottom-[var(--app-bottom-nav-height)] z-50 flex flex-wrap items-center justify-center gap-2 border-t border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-lg">
          <span className="mr-2">{selectedForEnrol.size} picked</span>
          {canManage && <button type="button" onClick={() => void openBulkEnrol()} className={MAIN_BUTTON}>Put in a class</button>}
          {selectedWithClassCount > 0 && <button type="button" onClick={executeBulkUnenrol} disabled={bulkUnenrolling} className={PLAIN_BUTTON}>{bulkUnenrolling ? 'Saving…' : 'Take out of class'}</button>}
          <button type="button" onClick={() => setSelectedForEnrol(new Set())} className={PLAIN_BUTTON}>Clear</button>
        </div>
      )}

      <AddStudentModal
        isOpen={showAdd}
        onClose={() => { setShowAdd(false); setEditingStudent(null); }}
        onSuccess={() => { setShowAdd(false); setEditingStudent(null); load(); loadPortalStudents(); }}
        initialData={editingStudent}
      />

      {editEnrolledStudent && (
        <EditEnrolledModal
          student={editEnrolledStudent}
          schools={schoolList}
          onClose={() => setEditEnrolledStudent(null)}
          onSaved={() => { setEditEnrolledStudent(null); loadPortalStudents(); }}
        />
      )}

    </>
  );
}

/* ════════════════════════════════════════════════════════════
   STUDENT SELF VIEW — shown when a student-role user visits /students
════════════════════════════════════════════════════════════ */
function StudentSelfView() {
  const { profile } = useAuth();
  const [stats, setStats] = useState({ enrolled: 0, submitted: 0, graded: 0, avgPct: 0, letter: '—' });
  const [recent, setRecent] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!profile?.id) return;
    load();
  }, [profile?.id]); // eslint-disable-line

  async function load() {
    setLoading(true);
    const supabase = createClient();
    const uid = profile?.id || '';
    const { resolveAssignmentTermId, filterByAssignmentSession } = await import('@/lib/assignments/session');
    const liveTermId = await resolveAssignmentTermId(supabase as any, {});
    const [enrRes, subsRowsRes, gradedRes, recentRes] = await Promise.allSettled([
      supabase.from('enrollments').select('id', { count: 'exact', head: true }).eq('user_id', uid),
      supabase.from('assignment_submissions').select('id, assignments(term_id)').eq('portal_user_id', uid),
      supabase.from('assignment_submissions')
        .select('grade, assignments(max_points, term_id)')
        .eq('portal_user_id', uid)
        .not('grade', 'is', null)
        .limit(100),
      supabase.from('assignment_submissions')
        .select('id, grade, status, submitted_at, assignments(title, max_points, term_id)')
        .eq('portal_user_id', uid)
        .order('submitted_at', { ascending: false })
        .limit(20),
    ]);

    const enrolled = enrRes.status === 'fulfilled' ? (enrRes.value.count ?? 0) : 0;
    const scopedSubs =
      subsRowsRes.status === 'fulfilled'
        ? filterByAssignmentSession((subsRowsRes.value.data ?? []) as any[], liveTermId)
        : [];
    const gradedData =
      gradedRes.status === 'fulfilled'
        ? filterByAssignmentSession((gradedRes.value.data ?? []) as any[], liveTermId)
        : [];
    const avgPct = gradedData.length > 0
      ? Math.round(gradedData.reduce((s: number, g: any) => {
        const max = g.assignments?.max_points ?? 100;
        return s + (g.grade / max) * 100;
      }, 0) / gradedData.length)
      : 0;
    const letter = avgPct >= 90 ? 'A' : avgPct >= 80 ? 'B' : avgPct >= 70 ? 'C' : avgPct >= 60 ? 'D' : gradedData.length ? 'F' : '—';
    const recentData =
      recentRes.status === 'fulfilled'
        ? filterByAssignmentSession((recentRes.value.data ?? []) as any[], liveTermId).slice(0, 5)
        : [];

    setStats({ enrolled, submitted: scopedSubs.length, graded: gradedData.length, avgPct, letter });
    setRecent(recentData);
    setLoading(false);
  }

  if (loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const quickActions = [
    { name: 'My Courses', href: '/dashboard/courses', icon: BookOpenIcon, desc: 'View enrolled courses' },
    { name: 'Assignments', href: '/dashboard/assignments', icon: ClipboardDocumentListIcon, desc: 'View & submit work' },
    { name: 'Grades', href: '/dashboard/grades', icon: CheckCircleIcon, desc: 'See your grades' },
    { name: 'My Report Card', href: '/dashboard/results', icon: StarIcon, desc: 'View your report card' },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Header */}
        <div className="bg-background border border-emerald-500/20 rounded-[2.5rem] sm:rounded-[4rem] p-8 sm:p-16 relative overflow-hidden shadow-2xl group">
          <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-emerald-600/10 blur-[120px] -mr-64 -mt-64 pointer-events-none group-hover:bg-emerald-600/20 transition-all duration-1000" />
          <div className="absolute bottom-0 left-0 w-[300px] h-[300px] bg-primary/10 blur-[100px] -ml-32 -mb-32 pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-10">
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="px-5 py-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase tracking-[0.3em] rounded-xl shadow-xl">
                  Student Portal
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">System Active</span>
                </div>
              </div>

              <h1 className="text-4xl sm:text-7xl font-black text-foreground tracking-tighter leading-[0.9]">
                Welcome back,<br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-primary from-primary to-primary">
                  {profile?.full_name?.split(' ')?.[0] || 'Scholar'}
                </span>
              </h1>

              <div className="flex items-center gap-6 pt-2">
                <div className="flex items-center gap-2.5 px-6 py-3 bg-card shadow-sm border border-border rounded-xl text-[11px] font-black uppercase tracking-widest text-muted-foreground shadow-xl" suppressHydrationWarning>
                  <ClockIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  {now ? now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : ''}
                </div>
              </div>
            </div>

            <div className="hidden lg:block relative">
              <div className="w-32 h-32 sm:w-48 sm:h-48 rounded-[2.5rem] bg-gradient-to-br from-primary to-primary from-primary to-primary flex items-center justify-center text-5xl sm:text-7xl font-black text-foreground shadow-3xl rotate-3 hover:rotate-0 transition-transform duration-500">
                {profile?.full_name?.[0].toUpperCase()}
              </div>
              <div className="absolute -bottom-4 -right-4 w-12 h-12 sm:w-16 sm:h-16 bg-card rounded-xl flex items-center justify-center text-foreground shadow-2xl -rotate-12">
                <SparklesIcon className="w-6 h-6 sm:w-8 sm:h-8 text-emerald-600 dark:text-emerald-400" />
              </div>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 print:hidden">
          {[
            { label: 'Enrolled Courses', value: stats.enrolled, icon: BookOpenIcon, color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/20' },
            { label: 'Work Submitted', value: stats.submitted, icon: ClipboardDocumentListIcon, color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/20' },
            { label: 'Graded Tasks', value: stats.graded, icon: CheckCircleIcon, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
            { label: 'Performance', value: stats.graded ? `${stats.letter} (${stats.avgPct}%)` : '—', icon: StarIcon, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20' },
          ].map(({ label, value, icon: Icon, color, bg, border }) => (
            <div key={label} className="bg-background border border-border rounded-xl p-6 sm:p-8 hover:bg-white/[0.03] hover:border-border transition-all group relative overflow-hidden shadow-2xl">
              <div className={`absolute top-0 right-0 w-24 h-24 ${bg} opacity-[0.05] blur-3xl -mr-12 -mt-12 group-hover:scale-150 transition-transform`} />
              <div className={`w-12 h-12 sm:w-16 sm:h-16 rounded-xl ${bg} ${border} border flex items-center justify-center mb-6 shadow-xl group-hover:scale-110 transition-transform`}>
                <Icon className={`h-6 w-6 sm:h-8 sm:w-8 ${color}`} />
              </div>
              <p className="text-3xl sm:text-5xl font-black text-foreground tracking-tighter tabular-nums relative z-10">{value}</p>
              <p className="text-[10px] sm:text-xs text-muted-foreground font-black uppercase tracking-[0.2em] mt-2 relative z-10">{label}</p>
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
                    className="group flex items-start gap-4 p-4 rounded-xl border border-border hover:border-emerald-500/40 hover:bg-emerald-500/5 transition-all">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center flex-shrink-0 group-hover:bg-emerald-500/25 transition-colors">
                      <Icon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="font-semibold text-foreground text-sm">{name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            {/* Recent Activity */}
            <div className="bg-card shadow-sm border border-border rounded-xl p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-foreground">Recent Activity</h2>
                <button onClick={load} className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title="Refresh">
                  <ArrowPathIcon className="w-4 h-4" />
                </button>
              </div>
              {recent.length === 0 ? (
                <div className="text-center py-8">
                  <ClipboardDocumentListIcon className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground text-sm">No recent activity yet</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {recent.map((s: any, i: number) => (
                    <div key={s.id} className={`flex items-start gap-3 py-3 ${i < recent.length - 1 ? 'border-b border-border' : ''}`}>
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${s.status === 'graded' ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-primary/20 text-primary'
                        }`}>
                        {s.status === 'graded'
                          ? <StarIcon className="h-4 w-4" />
                          : <ClipboardDocumentListIcon className="h-4 w-4" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-foreground text-sm">
                          {s.status === 'graded' ? 'Grade received' : 'Assignment submitted'}
                        </p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {s.assignments?.title ?? '—'}
                          {s.grade != null ? ` · ${s.grade}/${s.assignments?.max_points ?? 100}` : ''}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap mt-0.5">
                        {s.submitted_at ? new Date(s.submitted_at).toLocaleDateString() : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-5">
            <div className="bg-gradient-to-br from-primary to-primary/20 from-primary to-primary/20 border border-emerald-500/20 rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary to-primary from-primary to-primary flex items-center justify-center text-xl font-black text-foreground">
                  {(profile?.full_name ?? 'U')[0].toUpperCase()}
                </div>
                <div>
                  <p className="font-bold text-foreground truncate">{profile?.full_name}</p>
                  <p className="text-xs text-muted-foreground truncate">{profile?.email}</p>
                </div>
              </div>
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 capitalize">
                student
              </span>
              <div className="mt-4 pt-4 border-t border-border space-y-2">
                <Link href="/dashboard/progress"
                  className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors">
                  <AcademicCapIcon className="w-4 h-4" /> My Progress
                </Link>
                <Link href="/dashboard/settings"
                  className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors">
                  <UserIcon className="w-4 h-4" /> Account Settings
                </Link>
              </div>
            </div>

            <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl">
              <h3 className="font-bold text-foreground text-sm mb-4">Navigate To</h3>
              <div className="space-y-1">
                {[
                  { label: 'My Courses', href: '/dashboard/courses', icon: BookOpenIcon },
                  { label: 'Lessons', href: '/dashboard/lessons', icon: AcademicCapIcon },
                  { label: 'Progress', href: '/dashboard/progress', icon: ClockIcon },
                  { label: 'Profile', href: '/dashboard/profile', icon: UserIcon },
                ].map(({ label, href, icon: Icon }) => (
                  <Link key={label} href={href}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted-foreground hover:bg-card shadow-sm hover:text-foreground transition-all group">
                    <Icon className="w-4 h-4 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                    {label}
                    <span className="ml-auto opacity-0 group-hover:opacity-60 transition-opacity text-muted-foreground">→</span>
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

// ─── Small helper: label + value pair ──────────────────────
