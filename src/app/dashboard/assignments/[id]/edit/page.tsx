// @refresh reset
'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Choices, Field, FormPart, boxLook } from '@/components/forms/FormKit';
import { QuestionsEditor, questionsToSave, type AssignmentQuestion as Question } from '@/components/assignments/QuestionsEditor';
import { ASSIGNMENT_KINDS } from '@/lib/assignments/kinds';
import { formatDatetimeLocal } from '@/lib/assignments/predictive-entry';

interface AssignmentClassOption {
    id: string;
    name: string;
    school_id: string;
    program_id: string | null;
    academic_offering_id: string | null;
    offering_period_id: string | null;
    status: string | null;
}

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

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.title.trim() || !form.course_id) {
            setError('Give it a name and choose the course.');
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
                questions: questionsToSave(questions),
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
        if (!confirm(`Delete "${form.title}"? It cannot be brought back. Work that already has marks is kept.`)) return;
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
            setError('Choose the class, or choose practice only.');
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

    if (authLoading || loading) return <div aria-busy="true" className="mx-auto max-w-2xl space-y-4 p-6">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />)}</div>;
    if (!isStaff) return <p className="p-8 text-center text-muted-foreground">Only teachers and the office change work.</p>;

    const plain = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';
    const oldKind = !ASSIGNMENT_KINDS.some((k) => k.value === form.assignment_type);

    return (
        <div className="min-h-screen bg-background px-4 py-6 text-foreground mobile-page-root">
            <div className="mx-auto max-w-2xl">
                <Link href={`/dashboard/assignments/${id}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to the work</Link>
                <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Change this work</h1>

                {/* Joining it to a class repairs its place only. It never changes a learner submission, score, feedback, or moderation decision. */}
                {!originalClassId && assignmentMetadata.result_eligible !== false && (
                    <section className="mt-5 space-y-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5">
                        <h2 className="text-base font-bold">This work has no class yet</h2>
                        <Choices label="How should it be used?" name="use" columns={1} value={assessmentScope} onChange={(v) => { setAssessmentScope(v as typeof assessmentScope); if (v === 'practice') setSelectedClassId(''); }}
                            options={[{ value: 'class_result', label: 'It counts in the result of a class' }, { value: 'practice', label: 'Keep as practice only' }]} />
                        {assessmentScope === 'class_result' && (
                            <Field label="Class">
                                <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className={boxLook()}>
                                    <option value="">Choose</option>
                                    {availableClasses
                                        .filter((c) => (!assignmentSchoolId || c.school_id === assignmentSchoolId) && (!selectedProgramId || !c.program_id || c.program_id === selectedProgramId))
                                        .map((c) => <option key={c.id} value={c.id} disabled={!c.academic_offering_id || !c.offering_period_id}>{c.name}{c.academic_offering_id && c.offering_period_id ? '' : ' (setup not finished)'}</option>)}
                                </select>
                            </Field>
                        )}
                        <button type="button" onClick={handleResolveResultUse} disabled={saving} className={plain}>{saving ? 'Saving…' : 'Save this choice'}</button>
                    </section>
                )}

                <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-7 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
                    <FormPart title="The work">
                        <Field label="Name of the work" problem={form.title.trim() ? undefined : 'Give it a name.'}>
                            <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={boxLook(!form.title.trim())} />
                        </Field>
                        <Field label="Kind of work">
                            <select value={form.assignment_type} onChange={(e) => setForm((f) => ({ ...f, assignment_type: e.target.value }))} className={boxLook()}>
                                {oldKind && <option value={form.assignment_type}>{form.assignment_type}</option>}
                                {ASSIGNMENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                            </select>
                        </Field>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Programme">
                                <select value={selectedProgramId} onChange={(e) => {
                                    const pid = e.target.value;
                                    setSelectedProgramId(pid);
                                    if (courses.find((c: any) => c.id === form.course_id)?.program_id !== pid) setForm((f) => ({ ...f, course_id: '' }));
                                }} className={boxLook()}>
                                    <option value="">Choose</option>
                                    {programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                </select>
                            </Field>
                            <Field label="Course" problem={form.course_id ? undefined : 'Choose the course.'}>
                                <select value={form.course_id} onChange={(e) => setForm((f) => ({ ...f, course_id: e.target.value }))} disabled={!selectedProgramId} className={boxLook(!form.course_id)}>
                                    <option value="">Choose</option>
                                    {courses.filter((c: any) => c.program_id === selectedProgramId).map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
                                </select>
                            </Field>
                        </div>
                        <Field label="What learners should do">
                            <textarea rows={5} value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} className={boxLook()} />
                        </Field>
                        <Field label="A short line about it" optional>
                            <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={boxLook()} />
                        </Field>
                        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                            <Field label="Hand in by">
                                <input type="datetime-local" value={form.due_date} onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))} className={boxLook()} />
                            </Field>
                            <Field label="Marks">
                                <input type="number" inputMode="numeric" min={1} max={1000} value={form.max_points} onChange={(e) => setForm((f) => ({ ...f, max_points: e.target.value }))} className={boxLook()} />
                            </Field>
                        </div>
                        {lessonPlanId ? (
                            <p className="rounded-xl bg-muted/40 p-4 text-sm">
                                {form.is_active ? 'Learners can see it. It went out with its week.' : 'Learners cannot see it yet. It goes out with its week.'}{' '}
                                <Link href={`/dashboard/lesson-plans/${lessonPlanId}`} className="font-semibold text-primary underline underline-offset-2">Open the class plan</Link>
                            </p>
                        ) : (
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
                                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="h-6 w-6 shrink-0 accent-primary" />
                                Learners can see it
                            </label>
                        )}
                    </FormPart>

                    <FormPart title={questions.length ? `Questions (${questions.length})` : 'Questions, if you want them'}>
                        <QuestionsEditor questions={questions} onChange={setQuestions} />
                    </FormPart>

                    {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">{error}</p>}
                    <div className="space-y-2">
                        <button type="submit" disabled={saving} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60">
                            {saving && <Loader2 className="h-5 w-5 animate-spin" />} {saving ? 'Saving…' : 'Save the changes'}
                        </button>
                        <button type="button" onClick={handleDelete} disabled={deleting} className="min-h-11 w-full text-sm font-semibold text-rose-700 underline underline-offset-2 disabled:opacity-50 dark:text-rose-400">{deleting ? 'Deleting…' : 'Delete this work'}</button>
                    </div>
                </form>
            </div>
        </div>
    );
}
