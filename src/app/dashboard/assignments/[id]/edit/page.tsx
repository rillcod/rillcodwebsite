// @refresh reset
'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import {
    ArrowLeftIcon, ClipboardDocumentListIcon, CalendarIcon,
    CheckIcon, ExclamationTriangleIcon, ArrowPathIcon, TrashIcon,
    PlusIcon, ChevronUpIcon, ChevronDownIcon, AcademicCapIcon,
} from '@/lib/icons';
import { formatDatetimeLocal } from '@/lib/assignments/predictive-entry';

interface Question {
    question_text: string;
    question_type: string;
    options: string[];
    correct_answer: string;
    points: number;
}

interface AssignmentClassOption {
    id: string;
    name: string;
    school_id: string;
    program_id: string | null;
    academic_offering_id: string | null;
    offering_period_id: string | null;
    status: string | null;
}

const emptyQuestion = (): Question => ({
    question_text: '',
    question_type: 'multiple_choice',
    options: ['', '', '', ''],
    correct_answer: '',
    points: 5,
});

export default function EditAssignmentPage() {
    const params = useParams();
    const id = params?.id as string;
    const router = useRouter();
    const { profile, loading: authLoading } = useAuth();
    const [programs, setPrograms] = useState<any[]>([]);
    const [courses, setCourses] = useState<any[]>([]);
    const [selectedProgramId, setSelectedProgramId] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [availableClasses, setAvailableClasses] = useState<AssignmentClassOption[]>([]);
    const [originalClassId, setOriginalClassId] = useState('');
    const [selectedClassId, setSelectedClassId] = useState('');
    const [assignmentSchoolId, setAssignmentSchoolId] = useState('');
    const [assignmentMetadata, setAssignmentMetadata] = useState<Record<string, unknown>>({});
    const [lessonPlanId, setLessonPlanId] = useState('');
    const [assessmentScope, setAssessmentScope] = useState<'class_result' | 'practice'>('class_result');

    const [form, setForm] = useState({
        title: '',
        description: '',
        instructions: '',
        course_id: '',
        due_date: '',
        max_points: '100',
        assignment_type: 'homework',
        is_active: true,
    });
    const [questions, setQuestions] = useState<Question[]>([]);

    const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';

    useEffect(() => {
        if (authLoading || !profile || !id) return;
        const db = createClient();
        let classQuery = db
            .from('classes')
            .select('id,name,school_id,program_id,academic_offering_id,offering_period_id,status')
            .order('name');
        if (profile.role === 'teacher') classQuery = classQuery.eq('teacher_id', profile.id);
        Promise.all([
            fetch(`/api/assignments/${id}`, { cache: 'no-store' }).then(async r => {
                const json = await r.json();
                if (!r.ok) throw new Error(json.error || 'Assignment could not be loaded.');
                return json;
            }),
            db.from('courses').select('id, title, program_id, programs(name)').eq('is_active', true).order('title'),
            db.from('programs').select('id, name').eq('is_active', true).order('name'),
            classQuery,
        ]).then(([aJson, cRes, pRes, classRes]) => {
            if (cRes.error) throw cRes.error;
            if (pRes.error) throw pRes.error;
            if (classRes.error) throw classRes.error;
            const a = aJson.data;
            const courseList = cRes.data ?? [];
            if (a) {
                setForm({
                    title: a.title ?? '',
                    description: a.description ?? '',
                    instructions: a.instructions ?? '',
                    course_id: a.course_id ?? '',
                    due_date: a.due_date ? formatDatetimeLocal(new Date(a.due_date)) : '',
                    max_points: String(a.max_points ?? 100),
                    assignment_type: a.assignment_type ?? 'homework',
                    is_active: a.is_active ?? true,
                });
                setQuestions(Array.isArray(a.questions) ? a.questions as any as Question[] : []);
                const metadata = a.metadata && typeof a.metadata === 'object' && !Array.isArray(a.metadata)
                    ? a.metadata as Record<string, unknown>
                    : {};
                setOriginalClassId(a.class_id ?? '');
                setSelectedClassId(a.class_id ?? '');
                setAssignmentSchoolId(a.school_id ?? '');
                setAssignmentMetadata(metadata);
                setLessonPlanId(a.lesson_plan_id ?? '');
                setAssessmentScope(metadata.assessment_scope === 'practice' || metadata.result_eligible === false
                    ? 'practice'
                    : 'class_result');
                // Seed the programme from the assignment's tag, else derive it from the course.
                const derived = a.program_id
                    ?? courseList.find((c: any) => c.id === a.course_id)?.program_id
                    ?? '';
                setSelectedProgramId(derived);
            } else {
                setError(aJson.error || 'Assignment not found.');
            }
            setCourses(courseList);
            setPrograms(pRes.data ?? []);
            setAvailableClasses(((classRes.data ?? []) as AssignmentClassOption[])
                .filter(item => !isClosedClass(item) || item.id === a?.class_id));
            setLoading(false);
        }).catch((cause) => {
            setError(cause instanceof Error ? cause.message : 'Assignment could not be loaded.');
            setLoading(false);
        });
    }, [profile?.id, authLoading, id]);

    const addQuestion = () => setQuestions(q => [...q, emptyQuestion()]);
    const removeQuestion = (i: number) => setQuestions(q => q.filter((_, idx) => idx !== i));
    const updateQuestion = (i: number, patch: Partial<Question>) =>
        setQuestions(q => q.map((item, idx) => idx === i ? { ...item, ...patch } : item));
    const updateOption = (qi: number, oi: number, val: string) =>
        setQuestions(q => q.map((item, idx) => idx === qi ? { ...item, options: item.options.map((o, j) => j === oi ? val : o) } : item));
    const moveQuestion = (i: number, dir: -1 | 1) => {
        setQuestions(prev => {
            const next = [...prev];
            const target = i + dir;
            if (target < 0 || target >= next.length) return prev;
            [next[i], next[target]] = [next[target], next[i]];
            return next;
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.title.trim() || !form.course_id) {
            setError('Title and course are required.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const payload: any = {
                title: form.title.trim(),
                description: form.description.trim() || null,
                instructions: form.instructions.trim() || null,
                course_id: form.course_id,
                program_id: selectedProgramId || null,
                max_points: parseInt(form.max_points) || 100,
                assignment_type: form.assignment_type,
                ...(!lessonPlanId ? { is_active: form.is_active } : {}),
                updated_at: new Date().toISOString(),
                questions: questions.length > 0 ? questions.filter(q => q.question_text.trim()) : null,
            };
            if (form.due_date) payload.due_date = new Date(form.due_date).toISOString();
            else payload.due_date = null;

            const res = await fetch(`/api/assignments/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to update'); }
            router.push(`/dashboard/assignments/${id}`);
        } catch (e: any) {
            setError(e.message ?? 'Failed to update assignment');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!confirm('Delete this assignment draft? Assignments with recorded scores are protected and must be deactivated instead.')) return;
        setDeleting(true);
        try {
            const res = await fetch(`/api/assignments/${id}`, { method: 'DELETE' });
            if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to delete'); }
            router.push('/dashboard/assignments');
        } catch (e: any) {
            setError(e.message ?? 'Failed to delete');
            setDeleting(false);
        }
    };

    const handleResolveResultUse = async () => {
        if (assessmentScope === 'class_result' && !selectedClassId) {
            setError('Choose the class receiving these results, or select Practice only.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const payload: Record<string, unknown> = {
                metadata: {
                    ...assignmentMetadata,
                    assessment_scope: assessmentScope,
                    result_eligible: assessmentScope === 'class_result',
                },
            };
            if (assessmentScope === 'class_result') payload.class_id = selectedClassId;
            const response = await fetch(`/api/assignments/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || 'Could not save result use.');
            router.push(`/dashboard/assignments/${id}`);
        } catch (cause: any) {
            setError(cause.message || 'Could not save result use.');
        } finally {
            setSaving(false);
        }
    };

    if (authLoading || loading) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
        </div>
    );

    if (!isStaff) return (
        <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
            <p className="text-muted-foreground">Staff access required.</p>
        </div>
    );

    return (
        <div className="min-h-screen bg-background text-foreground mobile-page-root">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

                <Link href={`/dashboard/assignments/${id}`}
                    className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
                    <ArrowLeftIcon className="w-4 h-4" /> Back to Assignment
                </Link>

                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <ClipboardDocumentListIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-widest">Edit Assignment</span>
                    </div>
                    <h1 className="text-3xl font-extrabold">Edit Assignment</h1>
                    <p className="text-muted-foreground text-sm mt-1">Update assignment details and settings</p>
                </div>

                {error && (
                    <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
                        <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                        <p className="text-rose-600 dark:text-rose-400 text-sm">{error}</p>
                    </div>
                )}

                <div className={`rounded-2xl border p-5 ${originalClassId || assessmentScope === 'practice' ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-amber-500/30 bg-amber-500/10'}`}>
                    <p className="text-sm font-bold text-foreground">
                        {originalClassId
                            ? assessmentScope === 'practice' ? 'Class practice — excluded from reports' : 'Connected to class results'
                            : assessmentScope === 'practice' ? 'Practice only — no class result link needed' : 'Resolve how this assignment is used'}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Linking repairs academic context only. It never changes a learner submission, score, feedback, or moderation decision.
                    </p>
                    {!originalClassId && (
                        <div className="mt-4 space-y-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <button type="button" onClick={() => setAssessmentScope('class_result')}
                                    className={`rounded-xl border px-4 py-3 text-left text-sm font-bold ${assessmentScope === 'class_result' ? 'border-amber-500/60 bg-amber-500/10' : 'border-border bg-card'}`}>
                                    Use in class results
                                </button>
                                <button type="button" onClick={() => { setAssessmentScope('practice'); setSelectedClassId(''); }}
                                    className={`rounded-xl border px-4 py-3 text-left text-sm font-bold ${assessmentScope === 'practice' ? 'border-sky-500/60 bg-sky-500/10' : 'border-border bg-card'}`}>
                                    Keep as practice only
                                </button>
                            </div>
                            {assessmentScope === 'class_result' && (
                                <select value={selectedClassId} onChange={event => setSelectedClassId(event.target.value)}
                                    className="w-full rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground">
                                    <option value="">Choose the class receiving these results…</option>
                                    {availableClasses
                                        .filter(item => (!assignmentSchoolId || item.school_id === assignmentSchoolId)
                                            && (!selectedProgramId || !item.program_id || item.program_id === selectedProgramId))
                                        .map(item => (
                                            <option key={item.id} value={item.id} disabled={!item.academic_offering_id || !item.offering_period_id}>
                                                {item.name}{item.academic_offering_id && item.offering_period_id ? '' : ' — repair class setup first'}
                                            </option>
                                        ))}
                                </select>
                            )}
                            <button type="button" onClick={handleResolveResultUse} disabled={saving}
                                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
                                {saving ? 'Saving…' : 'Save result use'}
                            </button>
                        </div>
                    )}
                </div>

                <form onSubmit={handleSubmit} className="bg-card shadow-sm border border-border rounded-xl p-6 space-y-5">

                    {/* Title */}
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                            Title <span className="text-rose-600 dark:text-rose-400">*</span>
                        </label>
                        <input type="text" required value={form.title}
                            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                            className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                    </div>

                    {/* Programme + Course */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                                Programme <span className="text-rose-600 dark:text-rose-400">*</span>
                            </label>
                            <select value={selectedProgramId}
                                onChange={e => {
                                    const pid = e.target.value;
                                    setSelectedProgramId(pid);
                                    const currentCourse = courses.find((c: any) => c.id === form.course_id);
                                    if (currentCourse?.program_id !== pid) {
                                        setForm(f => ({ ...f, course_id: '' }));
                                    }
                                }}
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 cursor-pointer">
                                <option value="">Select a programme…</option>
                                {programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                                Course <span className="text-rose-600 dark:text-rose-400">*</span>
                            </label>
                            <select required value={form.course_id}
                                onChange={e => setForm(f => ({ ...f, course_id: e.target.value }))}
                                disabled={!selectedProgramId}
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 cursor-pointer disabled:opacity-40">
                                <option value="">{selectedProgramId ? 'Select a course…' : '— pick a programme first —'}</option>
                                {courses.filter((c: any) => c.program_id === selectedProgramId)
                                    .map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {/* Type */}
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Type</label>
                            <select value={form.assignment_type}
                                onChange={e => setForm(f => ({ ...f, assignment_type: e.target.value }))}
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 cursor-pointer">
                                <option value="homework">Homework</option>
                                <option value="project">Project</option>
                                <option value="quiz">Quiz</option>
                                <option value="exam">Exam</option>
                                <option value="presentation">Presentation</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Max Points</label>
                            <input type="number" min="1" max="1000" value={form.max_points}
                                onChange={e => setForm(f => ({ ...f, max_points: e.target.value }))}
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                            <p className="mt-1 text-[10px] text-muted-foreground">Official report weighting is controlled by the active academic scheme.</p>
                        </div>

                        {/* Due Date */}
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                                <span className="flex items-center gap-1"><CalendarIcon className="w-3.5 h-3.5" /> Due Date</span>
                            </label>
                            <input type="datetime-local" value={form.due_date}
                                onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))}
                                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                        </div>
                    </div>

                    {/* Status */}
                    {lessonPlanId ? (
                        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                            <p className="text-sm font-bold text-foreground">
                                {form.is_active ? 'Released with its teaching week' : 'Held for teaching-week review'}
                            </p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                Save your changes here. Release or hold the complete lesson, slides, cards, homework and project from the class plan.
                            </p>
                            <Link href={`/dashboard/lesson-plans/${lessonPlanId}`}
                                className="mt-3 inline-flex min-h-10 items-center text-sm font-bold text-primary hover:underline">
                                Open class plan
                            </Link>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 cursor-pointer select-none">
                                <div
                                    onClick={() => setForm(f => ({ ...f, is_active: !f.is_active }))}
                                    className={`w-10 h-6 rounded-full transition-colors ${form.is_active ? 'bg-amber-500' : 'bg-muted'} flex items-center px-1`}>
                                    <div className={`w-4 h-4 bg-card rounded-full shadow transition-transform ${form.is_active ? 'translate-x-4' : 'translate-x-0'}`} />
                                </div>
                                <span className="text-sm text-muted-foreground">Active (visible to students)</span>
                            </label>
                        </div>
                    )}

                    {/* Description */}
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Description</label>
                        <textarea rows={3} value={form.description}
                            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                            className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />
                    </div>

                    {/* Instructions */}
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Instructions</label>
                        <textarea rows={4} value={form.instructions}
                            onChange={e => setForm(f => ({ ...f, instructions: e.target.value }))}
                            className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />
                    </div>

                    {/* ── Question Canvas ── */}
                    <div className="space-y-4 pt-4 border-t border-border">
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                                    <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                    Questions ({questions.length})
                                </h2>
                                <p className="text-[10px] text-muted-foreground mt-0.5">Edit questions for this assignment</p>
                            </div>
                            <button type="button" onClick={addQuestion}
                                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-xl transition-colors">
                                <PlusIcon className="w-3.5 h-3.5" /> Add Question
                            </button>
                        </div>

                        {questions.map((q, qi) => (
                            <div key={qi} className="bg-white/3 border border-border rounded-xl overflow-hidden">
                                <div className="flex items-center justify-between px-4 py-2 bg-card shadow-sm border-b border-border">
                                    <span className="text-[10px] font-black text-muted-foreground uppercase tracking-tighter">Q{qi + 1}</span>
                                    <div className="flex items-center gap-1">
                                        <button type="button" onClick={() => moveQuestion(qi, -1)} disabled={qi === 0}
                                            className="p-1 text-muted-foreground hover:text-muted-foreground disabled:opacity-0 transition-colors">
                                            <ChevronUpIcon className="w-3.5 h-3.5" />
                                        </button>
                                        <button type="button" onClick={() => moveQuestion(qi, 1)} disabled={qi === questions.length - 1}
                                            className="p-1 text-muted-foreground hover:text-muted-foreground disabled:opacity-0 transition-colors">
                                            <ChevronDownIcon className="w-3.5 h-3.5" />
                                        </button>
                                        <button type="button" onClick={() => removeQuestion(qi)}
                                            className="p-1 text-rose-600/60 dark:text-rose-400/60 hover:text-rose-600 dark:hover:text-rose-400 transition-colors">
                                            <TrashIcon className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                                <div className="p-4 space-y-4">
                                    <textarea rows={2} value={q.question_text}
                                        onChange={(e) => updateQuestion(qi, { question_text: e.target.value })}
                                        placeholder="Enter question text…"
                                        className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <div>
                                            <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Type</label>
                                            <select value={q.question_type}
                                                onChange={(e) => updateQuestion(qi, { question_type: e.target.value, options: ['', '', '', ''], correct_answer: '' })}
                                                className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground focus:outline-none cursor-pointer">
                                                <option value="multiple_choice">Multiple Choice</option>
                                                <option value="true_false">True / False</option>
                                                <option value="fill_blank">Fill in Blank</option>
                                                <option value="essay">Essay</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Points</label>
                                            <input type="number" min="1" value={q.points}
                                                onChange={(e) => updateQuestion(qi, { points: parseInt(e.target.value) || 1 })}
                                                className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground focus:outline-none" />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Correct Answer</label>
                                            {q.question_type === 'true_false' ? (
                                                <select value={q.correct_answer}
                                                    onChange={(e) => updateQuestion(qi, { correct_answer: e.target.value })}
                                                    className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground focus:outline-none cursor-pointer">
                                                    <option value="">Select…</option>
                                                    <option value="True">True</option>
                                                    <option value="False">False</option>
                                                </select>
                                            ) : (
                                                <input type="text" value={q.correct_answer}
                                                    onChange={(e) => updateQuestion(qi, { correct_answer: e.target.value })}
                                                    placeholder="Correct answer…"
                                                    className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                                            )}
                                        </div>
                                    </div>

                                    {q.question_type === 'multiple_choice' && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {q.options.map((opt, oi) => (
                                                <div key={oi} className="flex items-center gap-2">
                                                    <span className="text-[10px] text-muted-foreground w-4">{String.fromCharCode(65 + oi)}.</span>
                                                    <input type="text" value={opt}
                                                        onChange={(e) => updateOption(qi, oi, e.target.value)}
                                                        placeholder={`Option ${String.fromCharCode(65 + oi)}`}
                                                        className="flex-1 px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                        <button type="button" onClick={handleDelete} disabled={deleting}
                            className="flex items-center gap-2 px-4 py-2.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-sm font-bold rounded-xl transition-all disabled:opacity-50">
                            <TrashIcon className="w-4 h-4" />
                            {deleting ? 'Deleting…' : 'Delete'}
                        </button>
                        <div className="flex-1" />
                        <Link href={`/dashboard/assignments/${id}`}
                            className="px-5 py-2.5 bg-card shadow-sm hover:bg-muted text-muted-foreground text-sm font-bold rounded-xl transition-colors">
                            Cancel
                        </Link>
                        <button type="submit" disabled={saving}
                            className="flex items-center gap-2 px-6 py-2.5 bg-amber-600 hover:bg-amber-500 text-foreground text-sm font-bold rounded-xl transition-all disabled:opacity-50 shadow-lg shadow-amber-900/20">
                            {saving ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckIcon className="w-4 h-4" />}
                            {saving ? 'Saving…' : 'Save Changes'}
                        </button>
                    </div>
                </form>

            </div>
        </div>
    );
}
