// @refresh reset
'use client';

import { allRows } from '@/lib/supabase/fetch-all-rows';
import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import {
  ArrowLeftIcon, AcademicCapIcon, CheckIcon,
  ExclamationTriangleIcon, ArrowPathIcon, UserIcon,
  BuildingOfficeIcon, UserGroupIcon, MagnifyingGlassIcon, XMarkIcon,
} from '@/lib/icons';
import { GradeBandPicker } from '@/components/classes/GradeBandPicker';
import { composeClassName, canonicalGrade, type BandGranularity } from '@/lib/classes/naming';
import { ClassPathwayPicker } from '@/components/classes/ClassPathwayPicker';
import { SmartCourseSelect } from '@/components/courses/SmartCourseSelect';
import { liveAcademicSession } from '@/lib/reports/academic-period';
import { areSisterSchools } from '@/lib/schools/sister-school';
import { MOBILE_PAGE_ROOT } from '@/components/mobile/mobile-styles';

const INPUT = 'w-full px-4 py-2.5 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors';
const LABEL = 'block text-xs font-bold text-muted-foreground mb-1.5';

type AcademicTermOption = {
  id: string;
  academic_year: string;
  term_number: number;
  term_label: string;
  start_date: string | null;
  end_date: string | null;
  is_current: boolean;
};

export default function AddClassPage() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const [programs, setPrograms] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [schools, setSchools] = useState<any[]>([]);
  const [academicTerms, setAcademicTerms] = useState<AcademicTermOption[]>([]);
  const [pathways, setPathways] = useState<any[]>([]);
  const [liveCurrentTermId, setLiveCurrentTermId] = useState<string | null>(null);
  const [availableStudents, setAvailableStudents] = useState<any[]>([]);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPlacement, setStudentPlacement] = useState<'all' | 'unassigned' | 'sister'>('all');
  const [studentGradeFilter, setStudentGradeFilter] = useState('');
  const [lastTickedId, setLastTickedId] = useState<string | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    description: '',
    program_id: '',
    current_course_id: '',
    teacher_id: '',
    school_id: '',
    enrollment_type: 'school',
    academic_offering_id: '',
    max_students: '20',
    start_date: '',
    end_date: '',
    term_id: '',
    schedule: '',
    status: 'scheduled',
  });

  // Grade drives the canonical name — no free-typed class names.
  const [grade, setGrade] = useState('');
  const [granularity, setGranularity] = useState<BandGranularity>('fixed');

  const set = (key: string, val: string) => setForm(f => ({ ...f, [key]: val }));
  const setTerm = (termId: string) => {
    const term = academicTerms.find(t => t.id === termId);
    setForm(f => ({
      ...f,
      term_id: termId,
      start_date: term?.start_date ?? f.start_date,
      end_date: term?.end_date ?? f.end_date,
    }));
  };

  const programmeName = programs.find(p => p.id === form.program_id)?.name ?? null;
  const schoolName = schools.find(s => s.id === form.school_id)?.name ?? null;
  const composed = composeClassName({ schoolName, programme: programmeName, grade, granularity });

  // Load programmes, teachers, schools
  useEffect(() => {
    if (authLoading || !profile) return;
    const p = profile;
    async function loadData() {
      // The course catalogue is not loaded here — SmartCourseSelect asks the server for the
      // courses that actually apply to this school, programme and grade band.
      const [programsRes, teachersRes, schRes, termsRes, pathwaysRes] = await Promise.all([
        fetch('/api/programs?is_active=true', { cache: 'no-store' }).then(r => r.json()),
        p.role === 'admin'
          ? fetch('/api/portal-users?role=teacher', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
        fetch('/api/schools', { cache: 'no-store' }).then(r => r.json()),
        fetch('/api/settings/academic-year', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ terms: [] })),
        fetch('/api/academic-spine/pathways', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ data: { offerings: [] } })),
      ]);
      const loadedSchools = schRes.data ?? [];
      const terms = ((termsRes.terms ?? []) as AcademicTermOption[]);
      const live = liveAcademicSession();
      const currentTerm =
        (termsRes.current_term as AcademicTermOption | undefined)
        ?? terms.find(t => t.academic_year === live.periodLabel && t.term_label === live.termLabel)
        ?? terms.find(t => t.is_current)
        ?? terms[0];
      setPrograms(programsRes.data ?? []);
      setTeachers(teachersRes.data ?? []);
      setSchools(loadedSchools);
      setAcademicTerms(terms);
      setPathways(pathwaysRes.data?.offerings ?? []);
      if (currentTerm) {
        setLiveCurrentTermId(currentTerm.id);
        setForm(f => ({
          ...f,
          term_id: f.term_id || currentTerm.id,
          start_date: f.start_date || currentTerm.start_date || '',
          end_date: f.end_date || currentTerm.end_date || '',
        }));
      }
      if (p.role === 'teacher') {
        setForm(f => ({
          ...f,
          teacher_id: p.id,
          school_id: loadedSchools.length === 1 ? loadedSchools[0].id : f.school_id,
        }));
      }
    }
    loadData();
  }, [profile?.id, authLoading]);

  // Load available students when programme or school changes
  useEffect(() => {
    if (!form.program_id) {
      setAvailableStudents([]);
      setSelectedStudents([]);
      return;
    }
    const db = createClient();
    setLoadingStudents(true);

    async function fetchStudents() {
      try {
        const { data: assignments } = await db
          .from('teacher_schools')
          .select('school_id')
          .eq('teacher_id', profile?.id || '');
        const assignedSchoolIds: string[] = (assignments ?? []).map((a: any) => a.school_id).filter(Boolean);
        if (profile?.school_id && !assignedSchoolIds.includes(profile.school_id)) {
          assignedSchoolIds.push(profile.school_id);
        }

        let poolQuery = db
          .from('portal_users')
          .select('id, full_name, email, school_id, school_name, section_class, grade, class_id, enrollment_type')
          .eq('role', 'student')
          .neq('is_deleted', true);

        const sName = form.school_id ? schools.find(s => s.id === form.school_id)?.name : null;

        if (profile?.role === 'admin') {
          if (form.school_id) {
            const unassigned = 'and(school_id.is.null,school_name.is.null)';
            poolQuery = poolQuery.or(
              sName
                ? `school_id.eq.${form.school_id},school_name.eq.${JSON.stringify(sName)},${unassigned}`
                : `school_id.eq.${form.school_id},${unassigned}`
            );
          }
        } else {
          if (form.school_id) {
            poolQuery = sName
              ? poolQuery.or(`school_id.eq.${form.school_id},school_name.eq.${JSON.stringify(sName)}`)
              : (poolQuery as any).in('school_id', [form.school_id]);
          } else if (assignedSchoolIds.length > 0) {
            const idPart = `school_id.in.(${assignedSchoolIds.join(',')})`;
            const nameParts = schools
              .filter(s => assignedSchoolIds.includes(s.id))
              .map(s => `school_name.eq.${JSON.stringify(s.name)}`)
              .filter(Boolean);
            poolQuery = (poolQuery as any).or(nameParts.length ? `${idPart},${nameParts.join(',')}` : idPart);
          }
          // No school filter — teacher with no school associations sees all students
          // (admin can always further restrict via school_id selection)
        }

        const { data: studs } = await allRows(poolQuery.eq('enrollment_type', form.enrollment_type).order('full_name'));
        const sisterIds = new Set(
          form.school_id && sName
            ? schools.filter((sc: any) => sc.id !== form.school_id && areSisterSchools(sName, sc.name)).map((sc: any) => sc.id)
            : [],
        );
        const sisterNameMap = new Map(schools.map((sc: any) => [sc.id, sc.name as string]));
        setAvailableStudents(
          (studs ?? []).map((u: any) => ({
            ...u,
            sister_school_name: u.school_id && sisterIds.has(u.school_id) ? sisterNameMap.get(u.school_id) ?? u.school_name ?? null : null,
            canonical_grade: canonicalGrade(u.grade || u.section_class) || u.grade || u.section_class || null,
          })),
        );

        // Count pending (students table, no portal account yet)
        let pendingQuery = db.from('students').select('id').is('user_id', null);
        if (form.school_id) {
          pendingQuery = sName
            ? pendingQuery.or(`school_id.eq.${form.school_id},school_name.eq.${JSON.stringify(sName)},created_by.eq.${profile?.id || ''}`)
            : pendingQuery.or(`school_id.eq.${form.school_id},created_by.eq.${profile?.id || ''}`);
        } else if (profile?.role === 'teacher') {
          pendingQuery = assignedSchoolIds.length > 0
            ? pendingQuery.or(`school_id.in.(${assignedSchoolIds.join(',')}),created_by.eq.${profile.id}`)
            : pendingQuery.eq('created_by', profile.id);
        }
        const { data: pData } = await allRows(pendingQuery);
        setPendingCount(pData?.length ?? 0);
      } catch (err) {
        console.error('Error fetching students:', err);
      } finally {
        setLoadingStudents(false);
      }
    }

    fetchStudents();
  }, [form.program_id, form.school_id, form.enrollment_type]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.program_id || !grade || !form.school_id) {
      setError('Programme, grade, and school are required — the class name is composed from them.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: any = {
        // No free-typed name — the server composes "School · Programme · Band".
        auto_name: true,
        grade,
        band_granularity: granularity,
        description: form.description.trim() || null,
        program_id: form.program_id,
        current_course_id: form.current_course_id || null,
        teacher_id: form.teacher_id || (profile?.role === 'teacher' ? profile.id : ''),
        auto_assign_teacher: !form.teacher_id && profile?.role === 'admin',
        enrollment_type: form.enrollment_type,
        academic_offering_id: form.academic_offering_id || null,
        school_id: form.school_id || null,
        max_students: Math.max(parseInt(form.max_students) || 20, selectedStudents.length),
        status: form.status,
        schedule: form.schedule.trim() || null,
        current_students: selectedStudents.length,
      };
      if (form.start_date) payload.start_date = form.start_date;
      if (form.end_date) payload.end_date = form.end_date;
      if (form.term_id) payload.term_id = form.term_id;

      const classRes = await fetch('/api/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const classJson = await classRes.json();
      if (!classRes.ok) throw new Error(classJson.error || 'Failed to create class');
      const newClass = classJson.data;

      if (selectedStudents.length > 0 && newClass?.id) {
        const enrollRes = await fetch(`/api/classes/${newClass.id}/enroll`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentIds: selectedStudents, grade_action: 'promote' }),
        });
        // This single route owns pathway, capacity, programme and term-roster integrity.

        const enrollJson = await enrollRes.json();
        if (!enrollRes.ok) {
          // Class was created — just warn, don't fail
          console.warn('Bulk enroll partially failed:', enrollJson.error);
        } else if (enrollJson.warning) {
          console.warn('Bulk enroll warning:', enrollJson.warning);
        }
      }

      router.push(newClass?.id ? `/dashboard/classes/${newClass.id}?operation=roster` : '/dashboard/classes');
    } catch (e: any) {
      setError(e.message ?? 'Failed to create class');
    } finally {
      setSaving(false);
    }
  };

  const filteredAvailableStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const multiTerms = q.includes(',') || q.includes(';') || q.includes('\n')
      ? q.split(/[\n,;]+/).map((t) => t.trim()).filter((t) => t.length >= 2)
      : [];
    return availableStudents.filter((s) => {
      if (studentPlacement === 'unassigned' && s.class_id) return false;
      if (studentPlacement === 'sister' && !s.sister_school_name) return false;
      if (studentGradeFilter && (s.canonical_grade || '') !== studentGradeFilter) return false;
      if (!q) return true;
      const hay = [s.full_name, s.email, s.canonical_grade, s.section_class, s.sister_school_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (multiTerms.length > 0) return multiTerms.some((term) => hay.includes(term));
      return hay.includes(q);
    });
  }, [availableStudents, studentSearch, studentPlacement, studentGradeFilter]);

  const distinctStudentGrades = useMemo(
    () => Array.from(new Set(availableStudents.map((s) => s.canonical_grade).filter(Boolean) as string[])).sort(),
    [availableStudents],
  );
  const unassignedAvailableCount = useMemo(() => availableStudents.filter((s) => !s.class_id).length, [availableStudents]);
  const sisterAvailableCount = useMemo(() => availableStudents.filter((s) => Boolean(s.sister_school_name)).length, [availableStudents]);

  const toggleStudentTick = (studentId: string, shiftKey = false) => {
    setSelectedStudents((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastTickedId) {
        const ids = filteredAvailableStudents.map((s) => s.id);
        const start = ids.indexOf(lastTickedId);
        const end = ids.indexOf(studentId);
        if (start >= 0 && end >= 0) {
          const [lo, hi] = start < end ? [start, end] : [end, start];
          const shouldSelect = !next.has(studentId);
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(ids[i]);
            else next.delete(ids[i]);
          }
          return [...next];
        }
      }
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return [...next];
    });
    setLastTickedId(studentId);
  };

  if (authLoading) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const isStaff = ['admin', 'teacher'].includes(profile?.role ?? '');
  if (!isStaff) return (
    <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
      <div className="bg-card shadow-sm border border-border rounded-xl p-8 text-center max-w-sm">
        <ExclamationTriangleIcon className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto mb-3" />
        <p className="text-sm font-bold text-foreground mb-1">Access Denied</p>
        <p className="text-xs text-muted-foreground">Staff access is required to create classes.</p>
      </div>
    </div>
  );

  return (
    <div className={`space-y-6 max-w-2xl ${MOBILE_PAGE_ROOT}`}>

      {/* Back link + header */}
      <div>
        <Link
          href="/dashboard/classes"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors mb-4"
        >
          <ArrowLeftIcon className="w-3.5 h-3.5" /> Back to Classes
        </Link>
        <div className="flex items-center gap-2 mb-1">
          <AcademicCapIcon className="w-5 h-5 text-primary" />
          <span className="text-xs font-bold text-primary uppercase tracking-widest">New Class</span>
        </div>
        <h1 className="text-3xl font-extrabold text-foreground">Add Class</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Fill in the details below to create a new class and optionally enrol students.
        </p>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-3 p-4 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm rounded-xl">
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">

        {/* Class Details */}
        <div className="bg-card shadow-sm border border-border rounded-xl p-6 space-y-5">
          <h2 className="text-sm font-bold text-foreground">Class Details</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL}>Programme <span className="text-primary">*</span></label>
              <select
                required
                value={form.program_id}
                onChange={e => setForm(f => ({ ...f, program_id: e.target.value, current_course_id: '' }))}
                className={INPUT}
              >
                <option value="">Select programme...</option>
                {programs.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={LABEL}>Grade <span className="text-primary">*</span></label>
              <GradeBandPicker grade={grade}
                onChange={({ granularity: g, grade: v }) => { setGranularity(g); setGrade(v); }}
                selectClass={INPUT} />
            </div>
          </div>

          {/* The course is worked out from the school's adopted editions, this grade band, and
              what the rest of the school already teaches — not typed, and not guessed. */}
          <div>
            <SmartCourseSelect
              label="Course"
              labelClass={LABEL}
              programId={form.program_id}
              schoolId={form.school_id}
              grade={grade}
              classLabel={composed.name}
              value={form.current_course_id}
              onChange={courseId => set('current_course_id', courseId)}
            />
            <p className="mt-1.5 text-[10px] text-muted-foreground">
              This is the default course in Write, and the source the class plan builds from.
              You can still choose another course from the same programme during result entry.
            </p>
          </div>

          {/* Live view of the class being created — composed automatically, never typed. */}
          <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 to-transparent p-4">
            <div className="flex items-center gap-2 mb-2">
              <AcademicCapIcon className="w-4 h-4 text-primary" />
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">Class preview</span>
            </div>
            <p className="text-lg font-black text-foreground leading-tight">{composed.name || <span className="text-muted-foreground font-normal text-base">Pick a programme and grade…</span>}</p>
            {composed.name && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {composed.tier && <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-primary/15 text-primary border border-primary/20">{composed.tier}</span>}
                {composed.band?.label && <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/20">{composed.band.label}</span>}
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-muted text-muted-foreground border border-border">{schoolName || 'Independent / Online'}</span>
                {(() => {
                  const t = academicTerms.find(term => term.id === form.term_id);
                  return t ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      {t.academic_year} · {t.term_label}
                    </span>
                  ) : null;
                })()}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-2.5">Auto-named <span className="font-mono">School · Programme · Band</span> — no typing, always consistent.</p>
          </div>


          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            <div>
              <label className={LABEL}>Teacher</label>
              {profile?.role === 'teacher' ? (
                <div className={`${INPUT} flex items-center gap-2 text-muted-foreground bg-muted cursor-not-allowed`}>
                  <UserIcon className="w-4 h-4 text-primary flex-shrink-0" />
                  <span className="truncate">{profile.full_name ?? 'You'}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">Locked</span>
                </div>
              ) : (
                <select
                  value={form.teacher_id}
                  onChange={e => set('teacher_id', e.target.value)}
                  className={INPUT}
                >
                  <option value="">{profile?.role === 'admin' ? 'Auto-assign or Select teacher...' : 'Default (me)'}</option>
                  {teachers.map(t => (
                    <option key={t.id} value={t.id}>{t.full_name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label className={LABEL}>School <span className="text-primary">*</span></label>
            {profile?.role === 'teacher' && schools.length === 1 ? (
              <div className={`${INPUT} flex items-center gap-2 text-muted-foreground bg-muted cursor-not-allowed`}>
                <BuildingOfficeIcon className="w-4 h-4 text-primary flex-shrink-0" />
                <span className="truncate">{schools[0].name}</span>
                <span className="ml-auto text-[10px] text-muted-foreground">Locked</span>
              </div>
            ) : (
              <select

                required
                value={form.school_id}
                onChange={e => set('school_id', e.target.value)}
                className={INPUT}
              >
                <option value="">Select school...</option>
                {schools.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}
          </div>
          <ClassPathwayPicker
            enrollmentType={form.enrollment_type}
            offeringId={form.academic_offering_id}
            programmeId={form.program_id}
            schoolId={form.school_id}
            pathways={pathways}
            inputClass={INPUT}
            onChange={({ enrollmentType, offeringId }) => {
              setForm(current => ({ ...current, enrollment_type: enrollmentType, academic_offering_id: offeringId }));
              setSelectedStudents([]);
            }}
          />

        </div>

        {/* Schedule & Settings */}
        <div className="bg-card shadow-sm border border-border rounded-xl p-6 space-y-5">
          <h2 className="text-sm font-bold text-foreground">Schedule & Settings</h2>

          <div>
            <label className={LABEL}>Academic Year / Term</label>
            <select
              value={form.term_id}
              onChange={e => setTerm(e.target.value)}
              className={INPUT}
            >
              <option value="">Select academic year / term</option>
              {academicTerms.map(term => (
                <option key={term.id} value={term.id}>
                  {term.academic_year} · {term.term_label}{term.id === liveCurrentTermId ? ' (Current)' : ''}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-muted-foreground mt-1.5">
              Use this to place the class in the correct term. Attendance, rosters, class plans, and reports follow this term.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={LABEL}>Max Students</label>
              <input
                type="number" min="1" max="200"
                value={form.max_students}
                onChange={e => set('max_students', e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className={LABEL}>Start Date</label>
              <input
                type="date"
                value={form.start_date}
                onChange={e => set('start_date', e.target.value)}
                className={INPUT}
                style={{ colorScheme: 'dark' }}
              />
            </div>
            <div>
              <label className={LABEL}>End Date</label>
              <input
                type="date"
                value={form.end_date}
                onChange={e => set('end_date', e.target.value)}
                className={INPUT}
                style={{ colorScheme: 'dark' }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL}>Schedule</label>
              <input
                type="text"
                value={form.schedule}
                onChange={e => set('schedule', e.target.value)}
                placeholder="e.g. Mon / Wed 4:00 PM"
                className={INPUT}
              />
            </div>
            <div>
              <label className={LABEL}>Status</label>
              <select
                value={form.status}
                onChange={e => set('status', e.target.value)}
                className={INPUT}
              >
                <option value="scheduled">Scheduled</option>
                <option value="active">Active</option>
              </select>
            </div>
          </div>

          <div>
            <label className={LABEL}>Description <span className="text-xs font-normal text-muted-foreground">(optional)</span></label>
            <textarea
              rows={3}
              value={form.description}
              onChange={e => set('description', e.target.value)}
              placeholder="Add notes about this class, objectives, or requirements..."
              className={`${INPUT} resize-none`}
            />
          </div>
        </div>

        {/* Enrol Students */}
        <div className="bg-card shadow-sm border border-border rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Enrol Students</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {!form.program_id
                  ? 'Select a programme above to see available students.'
                  : `${selectedStudents.length} student${selectedStudents.length !== 1 ? 's' : ''} selected`}
              </p>
            </div>
            {pendingCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold border bg-primary/20 text-primary border-primary/30">
                {pendingCount} pending admission
              </span>
            )}
          </div>

          {!form.program_id ? (
            <div className="py-12 border border-dashed border-border flex flex-col items-center justify-center text-center">
              <UserGroupIcon className="w-8 h-8 text-muted-foreground/30 mb-3" />
              <p className="text-xs text-muted-foreground">Choose a programme first</p>
            </div>
          ) : loadingStudents ? (
            <div className="py-12 flex items-center justify-center gap-3">
              <ArrowPathIcon className="w-4 h-4 text-primary animate-spin" />
              <span className="text-xs text-muted-foreground">Loading students...</span>
            </div>
          ) : availableStudents.length === 0 ? (
            <div className="py-12 border border-dashed border-border flex flex-col items-center justify-center text-center">
              <ExclamationTriangleIcon className="w-7 h-7 text-amber-600/40 dark:text-amber-400/40 mb-3" />
              <p className="text-sm font-bold text-foreground mb-1">No students found</p>
              <p className="text-xs text-muted-foreground max-w-xs">
                No verified student accounts match this programme and school combination.
              </p>
            </div>
          ) : (
            <div className="border border-border rounded-xl overflow-hidden">
              {/* Smart Search & Filter Bar */}
              <div className="p-3 bg-card border-b border-border space-y-2">
                <div className="relative">
                  <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    aria-label="Search students to enrol"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search by name, grade, or paste comma-separated names…"
                    className="w-full rounded-xl border border-border bg-background py-2 pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  {studentSearch && (
                    <button
                      type="button"
                      aria-label="Clear student search"
                      onClick={() => setStudentSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <XMarkIcon className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'all' as const, label: `All (${availableStudents.length})` },
                    { id: 'unassigned' as const, label: `Unassigned (${unassignedAvailableCount})` },
                    ...(sisterAvailableCount > 0 ? [{ id: 'sister' as const, label: `Sister Schools (${sisterAvailableCount})` }] : []),
                  ]).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setStudentPlacement(chip.id)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                        studentPlacement === chip.id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                  {distinctStudentGrades.length > 1 && (
                    <select
                      aria-label="Filter students by grade"
                      value={studentGradeFilter}
                      onChange={(e) => setStudentGradeFilter(e.target.value)}
                      className="ml-auto rounded-lg border border-border bg-background px-2 py-0.5 text-[11px] font-bold text-foreground"
                    >
                      <option value="">All Grades</option>
                      {distinctStudentGrades.map((g) => (
                        <option key={`add-gf-${g}`} value={g}>{g}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              {/* Select all bar */}
              <div className="flex items-center justify-between px-4 py-2.5 bg-muted border-b border-border">
                <span className="text-xs text-muted-foreground">
                  {filteredAvailableStudents.length} of {availableStudents.length} shown · {selectedStudents.length} ticked (Shift+Click for range)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (filteredAvailableStudents.length > 0 && filteredAvailableStudents.every((s) => selectedStudents.includes(s.id))) setSelectedStudents((prev) => prev.filter((sid) => !filteredAvailableStudents.some((s) => s.id === sid)));
                    else setSelectedStudents((prev) => Array.from(new Set([...prev, ...filteredAvailableStudents.map((s) => s.id)])));

                  }}
                  className="text-xs font-bold text-primary hover:text-primary transition-colors"
                >
                  {filteredAvailableStudents.length > 0 && filteredAvailableStudents.every((s) => selectedStudents.includes(s.id)) ? `Untick Visible (${filteredAvailableStudents.length})` : `Tick All Visible (${filteredAvailableStudents.length})`}
                </button>
              </div>

              {/* Student list */}
              <div className="max-h-72 overflow-y-auto divide-y divide-border">
                {filteredAvailableStudents.map(student => (
                  <label
                    key={student.id}
                    onClick={e => {
                      if (e.shiftKey) {
                        e.preventDefault();
                        toggleStudentTick(student.id, true);
                      }
                    }}
                    className={`flex items-center gap-3 px-4 py-2.5 hover:bg-primary/5 cursor-pointer transition-colors select-none ${selectedStudents.includes(student.id) ? 'bg-primary/10' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedStudents.includes(student.id)}
                      onChange={e => {
                        if (e.target.checked) setSelectedStudents(prev => [...prev, student.id]);
                        else setSelectedStudents(prev => prev.filter(id => id !== student.id));
                      }}
                      className="w-4 h-4 rounded-xl border-border bg-card text-primary focus:ring-primary focus:ring-offset-0 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate flex flex-wrap items-center gap-1.5">
                        <span>{student.full_name}</span>
                        {student.canonical_grade && (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold text-foreground">{student.canonical_grade}</span>
                        )}
                        {student.sister_school_name && (
                          <span className="rounded-full border border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-black text-indigo-700 dark:text-indigo-300">{student.sister_school_name}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">{student.email}</p>
                    </div>
                    {selectedStudents.includes(student.id) && (
                      <CheckIcon className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    )}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <Link
            href="/dashboard/classes"
            className="w-full sm:w-auto px-5 py-2.5 bg-card shadow-sm border border-border text-sm font-bold text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors text-center"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50 shadow-lg shadow-primary/30"
          >
            {saving
              ? <><ArrowPathIcon className="w-4 h-4 animate-spin" /> Creating class...</>
              : <><CheckIcon className="w-4 h-4" /> {selectedStudents.length > 0 ? `Create Class & Enrol ${selectedStudents.length} Student${selectedStudents.length === 1 ? '' : 's'}` : 'Create Class'}</>}
          </button>
        </div>

      </form>
    </div>
  );
}
