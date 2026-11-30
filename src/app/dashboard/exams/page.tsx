// @refresh reset
'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/auth-context';
import Link from 'next/link';
import {
  AcademicCapIcon, PlusIcon, PencilIcon, TrashIcon, EyeIcon,
  ClockIcon, CheckCircleIcon, MagnifyingGlassIcon, ArrowPathIcon,
  DocumentTextIcon, ChartBarIcon, LockClosedIcon,
  LockOpenIcon, InformationCircleIcon, DocumentCheckIcon,
  CommandLineIcon, ClipboardDocumentListIcon, RocketLaunchIcon, DocumentDuplicateIcon,
} from '@/lib/icons';
import { toast } from 'sonner';
import { CopyExamModal, type CopyExamTarget } from '@/components/exams/CopyExamModal';

interface Exam {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  duration_minutes: number | null;
  total_points: number;
  passing_score: number;
  max_attempts: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  class_id: string | null;
  metadata: Record<string, unknown> | null;
  courses?: { id: string; title: string };
  _questionCount?: number;
  _attemptCount?: number;
}

function resultUse(exam: Exam): 'class_result' | 'practice' | 'unresolved' {
  if (exam.metadata?.assessment_scope === 'practice' || exam.metadata?.result_eligible === false) return 'practice';
  if (exam.metadata?.assessment_scope === 'class_result' || exam.class_id) return 'class_result';
  return 'unresolved';
}

function ResultUseBadge({ exam }: { exam: Exam }) {
  const use = resultUse(exam);
  const styles = use === 'class_result'
    ? 'bg-primary/10 text-primary border-primary/20'
    : use === 'practice'
      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20'
      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${styles}`}>
      {use === 'class_result' ? 'Class result' : use === 'practice' ? 'Practice only' : 'Resolve result use'}
    </span>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${active ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-400 dark:border-emerald-500/30' : 'bg-slate-200 text-slate-900 border-slate-300 dark:bg-zinc-500/20 dark:text-zinc-200 dark:border-zinc-500/30'}`}>
      {active ? <LockOpenIcon className="w-3 h-3" /> : <LockClosedIcon className="w-3 h-3" />}
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

export default function ExamsPage() {
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft'>('all');
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const [copyTarget, setCopyTarget] = useState<CopyExamTarget | null>(null);

  const isAdmin = profile?.role === 'admin';
  const isTeacher = profile?.role === 'teacher';
  const isStudent = profile?.role === 'student';
  const canManage = isAdmin || isTeacher;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (courseFilter) params.set('courseId', courseFilter);
      const res = await fetch(`/api/exams?${params}`);
      if (!res.ok) throw new Error('Failed to load');
      const json = await res.json();
      setExams(json.data ?? []);
    } catch {
      toast.error('Failed to load exams');
    } finally {
      setLoading(false);
    }
  }, [courseFilter]);

  useEffect(() => {
    if (!authLoading && !profileLoading && profile) {
      load();
      // Load courses for filter
      fetch('/api/courses').then(r => r.json()).then(j => setCourses(j.data ?? []));
    }
  }, [authLoading, profileLoading, profile, load]);

  async function toggleActive(exam: Exam) {
    const response = await fetch(`/api/exams/${exam.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !exam.is_active }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(payload.error || 'Exam status could not be changed');
      return;
    }
    setExams(prev => prev.map(e => e.id === exam.id ? { ...e, is_active: !e.is_active } : e));
    toast.success(`Exam ${exam.is_active ? 'deactivated' : 'activated'}`);
  }

  async function deleteExam(id: string) {
    if (!confirm('Delete this exam? This cannot be undone.')) return;
    const res = await fetch(`/api/exams/${id}`, { method: 'DELETE' });
    if (res.ok) { toast.success('Exam deleted'); load(); }
    else {
      const payload = await res.json().catch(() => ({}));
      toast.error(payload.error || 'Failed to delete exam');
    }
  }

  if (authLoading || profileLoading || !profile) {
    return <div className="flex items-center justify-center min-h-[60vh] mobile-page-root"><div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" /></div>;
  }

  const filtered = exams.filter((e) => {
    const matchesSearch =
      !search ||
      e.title.toLowerCase().includes(search.toLowerCase()) ||
      e.courses?.title?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' ? e.is_active : !e.is_active);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto mobile-page-root">
      {/* Assessment & Exam Hub Tab Bar */}
      <div className="flex flex-wrap items-center gap-1 bg-card border border-border rounded-2xl p-1 w-full sm:w-fit shadow-sm">
        <Link href="/dashboard/assignments"
          className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 text-xs sm:text-sm font-bold transition-all">
          <ClipboardDocumentListIcon className="w-4 h-4" /> Assignments
        </Link>
        <Link href="/dashboard/projects"
          className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 text-xs sm:text-sm font-bold transition-all">
          <RocketLaunchIcon className="w-4 h-4" /> Projects
        </Link>
        <Link href="/dashboard/cbt"
          className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 text-xs sm:text-sm font-bold transition-all">
          <CommandLineIcon className="w-4 h-4" /> CBT Exams
        </Link>
        <span className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-black shadow-xs">
          <DocumentCheckIcon className="w-4 h-4" /> Written Exams
        </span>
        {canManage && (
          <>
            <Link href="/dashboard/grades"
              className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-primary hover:bg-primary/10 text-xs sm:text-sm font-black transition-all">
              <AcademicCapIcon className="w-4 h-4" /> Mark Work &amp; Gradebook
            </Link>
            <Link href="/dashboard/reports/builder"
              className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/10 text-xs sm:text-sm font-black transition-all">
              <ChartBarIcon className="w-4 h-4" /> Result Builder
            </Link>
          </>
        )}
      </div>

      {/* Executive Hero Header */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 sm:p-7 shadow-md">
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-lg shadow-emerald-900/20 shrink-0">
              <AcademicCapIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
            </div>
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-black uppercase tracking-widest text-emerald-800 dark:text-emerald-300">
                Essays · Theory · Structured Papers
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight mt-1">
                Written Exams
              </h1>
              <p className="text-muted-foreground text-xs sm:text-sm mt-0.5">
                {isStudent
                  ? 'Complete assigned written papers and return to unfinished attempts.'
                  : 'Create, print, and grade structured written exams with AI rubrics.'}
              </p>
            </div>
          </div>
          {canManage && (
            <Link href="/dashboard/exams/new"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md">
              <PlusIcon className="w-4 h-4" /> New Written Exam
            </Link>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Exams', value: exams.length, icon: DocumentTextIcon, color: 'text-primary' },
          { label: 'Active', value: exams.filter(e => e.is_active).length, icon: CheckCircleIcon, color: 'text-emerald-700 dark:text-emerald-400' },
          { label: 'Avg Duration', value: exams.length ? `${Math.round(exams.reduce((s, e) => s + (e.duration_minutes || 0), 0) / exams.length)}m` : '—', icon: ClockIcon, color: 'text-amber-700 dark:text-amber-400' },
          { label: 'Avg Pass Score', value: exams.length ? `${Math.round(exams.reduce((s, e) => s + e.passing_score, 0) / exams.length)}%` : '—', icon: ChartBarIcon, color: 'text-primary' },
        ].map(s => (
          <div key={s.label} className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1.5">
              <s.icon className={`w-5 h-5 ${s.color}`} />
              <span className="text-2xl font-black text-foreground tabular-nums">{s.value}</span>
            </div>
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Disambiguation notice */}
      <div className="flex items-start gap-3 bg-primary/8 border border-primary/25 rounded-2xl p-4">
        <InformationCircleIcon className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm">
          <p className="font-black text-foreground">Written Exams vs CBT Exams</p>
          <p className="text-muted-foreground mt-0.5">
            <strong className="text-foreground">Written Exams</strong> are staff-managed for essays, structured theory, and printable papers.
            {' '}<Link href="/dashboard/cbt" className="font-bold text-primary underline underline-offset-2 hover:opacity-80">CBT Exams</Link> are auto-graded computer-based tests with instant scoring and live proctoring.
          </p>
        </div>
      </div>

      {/* Status Pills + Search & Course Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-2xl border border-border bg-card p-1 w-full sm:w-fit shadow-sm">
          {([
            { id: 'all', label: 'All', count: exams.length },
            { id: 'active', label: 'Active', count: exams.filter((e) => e.is_active).length },
            { id: 'draft', label: 'Drafts', count: exams.filter((e) => !e.is_active).length },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black uppercase tracking-wider transition-colors ${
                statusFilter === tab.id
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              }`}
            >
              {tab.label}
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                statusFilter === tab.id ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-foreground'
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row flex-1 gap-2.5">
          <div className="relative flex-1">
            <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Search exams" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search exams or courses…"
              className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary shadow-sm" />
          </div>
          <select aria-label="Filter written exams by course" value={courseFilter} onChange={e => { setCourseFilter(e.target.value); }}
            className="px-4 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary shadow-sm">
            <option value="">All Courses</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <button aria-label="Refresh exams" onClick={load} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-card hover:bg-muted border border-border rounded-xl text-sm font-bold text-foreground transition-all shadow-sm">
            <ArrowPathIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Exam List */}
      {loading ? (
        <div className="flex items-center justify-center py-20"><div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-4 rounded-3xl border border-dashed border-border bg-card gap-3 shadow-sm text-center">
          <AcademicCapIcon className="w-14 h-14 text-muted-foreground/50" />
          <p className="text-foreground font-black text-lg">No written exams found</p>
          <p className="text-muted-foreground text-sm max-w-sm">
            {canManage ? 'Create your first written exam to start building essays, theory questions, and printable papers.' : 'No written exams are currently assigned to you.'}
          </p>
          {canManage && (
            <Link href="/dashboard/exams/new" className="mt-2 inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-sm transition-colors">
              <PlusIcon className="w-4 h-4" /> Create First Exam
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(exam => (
            <div key={exam.id} className="relative overflow-hidden bg-card border border-border rounded-2xl p-5 pl-6 hover:border-primary/35 hover:shadow-md transition-all group shadow-sm">
              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${exam.is_active ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-muted-foreground/30'}`} />
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1.5">
                    <StatusBadge active={exam.is_active} />
                    {canManage && <ResultUseBadge exam={exam} />}
                    {exam.courses && (
                      <span className="text-xs font-bold text-foreground bg-muted px-2.5 py-0.5 rounded-full truncate max-w-[160px]">{exam.courses.title}</span>
                    )}
                  </div>
                  <h3 className="font-black text-foreground text-base leading-snug">{exam.title}</h3>
                  {exam.description && <p className="text-muted-foreground text-xs sm:text-sm mt-1 line-clamp-2">{exam.description}</p>}
                </div>
              </div>

              {/* Metadata grid */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                {[
                  { label: 'Duration', value: exam.duration_minutes ? `${exam.duration_minutes}m` : '—' },
                  { label: 'Pass Score', value: `${exam.passing_score}%` },
                  { label: 'Max Attempts', value: String(exam.max_attempts) },
                ].map(m => (
                  <div key={m.label} className="bg-muted/35 border border-border/70 rounded-xl p-2.5 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{m.label}</p>
                    <p className="font-black text-foreground text-sm mt-0.5 tabular-nums">{m.value}</p>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
                {canManage && <Link href={`/dashboard/exams/${exam.id}`}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-primary/12 hover:bg-primary/20 border border-primary/25 text-primary text-xs font-black rounded-xl transition-all">
                  <EyeIcon className="w-3.5 h-3.5" />
                  Manage
                </Link>}
                {canManage && exam.class_id && (
                  <>
                    <Link href={`/dashboard/classes/${exam.class_id}?operation=assessment`}
                      className="px-3 py-2.5 border border-border bg-background hover:bg-muted text-foreground text-xs font-bold rounded-xl transition-all">
                      Class
                    </Link>
                    <Link href={`/dashboard/reports/builder?class_id=${exam.class_id}${exam.course_id ? `&course_id=${exam.course_id}` : ''}`}
                      className="px-3 py-2.5 border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs font-bold rounded-xl transition-all">
                      Result Builder
                    </Link>
                  </>
                )}
                {isStudent && exam.is_active && (
                  <Link href={`/dashboard/exams/${exam.id}/take`}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl shadow-sm transition-all">
                    <DocumentCheckIcon className="w-4 h-4" /> Start or Resume
                  </Link>
                )}
                {canManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCopyTarget({ id: exam.id, title: exam.title, class_id: exam.class_id })}
                      aria-label={`Copy exam ${exam.title} to another class`}
                      title="Copy to another class or section"
                      className="inline-flex items-center gap-1 px-2.5 py-2 border border-primary/25 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold rounded-xl transition-all"
                    >
                      <DocumentDuplicateIcon className="w-4 h-4" />
                      <span className="hidden sm:inline">Copy</span>
                    </button>
                    <Link href={`/dashboard/exams/${exam.id}/edit`}
                      aria-label={`Edit exam ${exam.title}`}
                      title="Edit exam"
                      className="p-2 border border-border bg-card hover:bg-muted rounded-xl transition-all text-foreground">
                      <PencilIcon className="w-4 h-4" />
                    </Link>
                    <button onClick={() => toggleActive(exam)}
                      aria-label={exam.is_active ? `Deactivate exam ${exam.title}` : `Activate exam ${exam.title}`}
                      title={exam.is_active ? 'Deactivate exam' : 'Activate exam'}
                      className={`p-2 rounded-xl border transition-all ${exam.is_active ? 'bg-amber-100 border-amber-300 text-amber-950 hover:bg-amber-200 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300' : 'bg-emerald-100 border-emerald-300 text-emerald-950 hover:bg-emerald-200 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'}`}>
                      {exam.is_active ? <LockClosedIcon className="w-4 h-4" /> : <LockOpenIcon className="w-4 h-4" />}
                    </button>
                    <button onClick={() => deleteExam(exam.id)}
                      aria-label={`Delete exam ${exam.title}`}
                      title="Delete exam"
                      className="p-2 border border-rose-300 bg-rose-100 hover:bg-rose-200 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300 rounded-xl transition-all">
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <CopyExamModal
        kind="written"
        exam={copyTarget}
        onClose={() => setCopyTarget(null)}
        onCopied={() => { void load(); }}
      />
    </div>
  );
}
