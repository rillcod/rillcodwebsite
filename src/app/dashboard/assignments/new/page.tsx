// @refresh reset
'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import { ArrowLeft, Loader2, Sparkles, Upload } from 'lucide-react';
import { Choices, Field, FormPart, boxLook, goToFirstProblem } from '@/components/forms/FormKit';
import { QuestionsEditor, questionsToSave, type AssignmentQuestion as Question } from '@/components/assignments/QuestionsEditor';
import { ASSIGNMENT_KINDS } from '@/lib/assignments/kinds';
import { SmartCourseSelect } from '@/components/courses/SmartCourseSelect';
import { ACCEPTED_DOCUMENT_EXTENSIONS, extractDocumentText } from '@/lib/files/extract-document-text';
import { dedupeCbtQuestions, resolveMcqAnswerToOption, stripOptionPrefix } from '@/lib/cbt/question-bank-catalog';
import type { AiDocumentAnalysis } from '@/app/api/ai/analyze-document/route';
import { assignmentGradingAlignment, buildAssignmentEntrySuggestion } from '@/lib/assignments/predictive-entry';

interface AssignmentClassOption {
  id: string;
  name: string;
  school_id: string;
  program_id: string | null;
  current_course_id: string | null;
  academic_offering_id: string | null;
  offering_period_id: string | null;
  status: string | null;
}

function lessonWeekLabel(
  lesson: { curriculum_week_number: number | null; session_number: number | null } | null,
  preWeek: string | null,
  preSession: string | null,
): string {
  const week = preWeek || (lesson?.curriculum_week_number ? String(lesson.curriculum_week_number) : '');
  const session = preSession || (lesson?.session_number ? String(lesson.session_number) : '');
  return week ? `Week ${week}${session ? `, class ${session}` : ''}. ` : '';
}

export default function NewAssignmentPage() {
  const router = useRouter();
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const preProgramId = searchParams?.get('program_id');
  const preCourseId = searchParams?.get('course_id');
  const preLessonId = searchParams?.get('lesson_id');
  const preLessonPlanId = searchParams?.get('lesson_plan_id');
  const preClassId = searchParams?.get('class_id');
  const preAssignmentType = searchParams?.get('type');
  const preWeek = searchParams?.get('week');
  const preSession = searchParams?.get('session');
  const [programs, setPrograms] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [availableClasses, setAvailableClasses] = useState<AssignmentClassOption[]>([]);
  const [classId, setClassId] = useState(preClassId || '');
  const [assessmentScope, setAssessmentScope] = useState<'class_result' | 'practice'>('class_result');
  const [selectedProgramId, setSelectedProgramId] = useState('');
  const [linkedLesson, setLinkedLesson] = useState<{
    id: string;
    title: string;
    lesson_plan_id: string | null;
    class_id: string | null;
    curriculum_week_number: number | null;
    session_number: number | null;
  } | null>(null);
  const planContextId = preLessonPlanId || linkedLesson?.lesson_plan_id || null;
  const isMinimal = searchParams?.get('minimal') === 'true';
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    instructions: '',
    course_id: '',
    due_date: '',
    max_points: '100',
    assignment_type:
      preAssignmentType === 'project'
        ? 'project'
        : preAssignmentType === 'classwork'
          ? 'classwork'
          : 'homework',
    multi_step: false,
  });
  const [questions, setQuestions] = useState<Question[]>([]);
  const [projectMeta, setProjectMeta] = useState<{
    deliverables: string[];
    rubric: { criterion: string; description: string; maxPoints: number }[];
  }>({
    deliverables: [''],
    rubric: [],
  });

  // AI Generation State
  const [aiOpen, setAiOpen] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiTopic, setAiTopic] = useState('');
  const [aiQuestionCount, setAiQuestionCount] = useState('8');
  const [aiQuestionMix, setAiQuestionMix] = useState<'balanced' | 'mcq_only' | 'theory_only' | 'coding_logic'>('balanced');
  const [aiDifficulty, setAiDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [sourceText, setSourceText] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [aiDocAnalysis, setAiDocAnalysis] = useState<AiDocumentAnalysis | null>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractMsg, setExtractMsg] = useState('');
  const [aiJustGenerated, setAiJustGenerated] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const smartDefaults = useRef({ dueDateEdited: false, maxPointsEdited: false, multiStepEdited: false });
  const aiTopicEdited = useRef(false);

  useEffect(() => {
    const suggestion = buildAssignmentEntrySuggestion(form.assignment_type);
    setForm((current) => ({
      ...current,
      due_date: current.due_date || suggestion.dueDate,
      max_points: String(suggestion.maxPoints),
      multi_step: suggestion.multiStep,
    }));
  }, []); // Initial smart draft only; later changes are handled explicitly below.

  const handleAiGenerate = async () => {
    if (!aiTopic.trim() && !sourceText.trim()) { setAiError('Type the topic, or add a paper first.'); return; }
    setAiGenerating(true);
    setAiError(null);
    try {
      const selCourse: any = courses.find((c: any) => c.id === form.course_id);
      const selProgramName = selCourse?.programs?.name || '';
      const effectiveTopic = aiTopic.trim() || aiDocAnalysis?.subject || sourceName || selCourse?.title || 'Assignment';
      const briefPrefix = aiDocAnalysis
        ? `=== AI ATTACHMENT BRIEF ===\nSubject: ${aiDocAnalysis.subject}\nSummary: ${aiDocAnalysis.summary}\nKey Concepts: ${aiDocAnalysis.keyConcepts.join(', ')}\n=== SOURCE MATERIAL ===\n`
        : '';
      const effectiveSource = sourceText ? `${briefPrefix}${sourceText}`.slice(0, 22_000) : undefined;

      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'assignment',
          topic: effectiveTopic,
          assignmentType: form.assignment_type || undefined,
          questionCount: Math.max(4, Math.min(25, Number(aiQuestionCount) || 8)),
          questionMix: aiQuestionMix,
          difficulty: aiDifficulty,
          courseName: selCourse?.title || undefined,
          subject: selCourse?.title || aiDocAnalysis?.subject || undefined,
          programName: selProgramName || undefined,
          ...(effectiveSource ? { sourceMaterial: effectiveSource } : {}),
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Generation failed');
      const data = result.data ?? {};

      setForm(prev => {
        const assignmentType = data.assignment_type || prev.assignment_type;
        const suggestion = buildAssignmentEntrySuggestion(assignmentType);
        return {
          ...prev,
          title: data.title || prev.title,
          description: data.description || prev.description,
          instructions: data.instructions || prev.instructions,
          assignment_type: assignmentType,
          due_date: smartDefaults.current.dueDateEdited ? prev.due_date : suggestion.dueDate,
          max_points: smartDefaults.current.maxPointsEdited ? prev.max_points : String(suggestion.maxPoints),
          multi_step: smartDefaults.current.multiStepEdited ? prev.multi_step : suggestion.multiStep,
        };
      });

      const metaObj = data.metadata && typeof data.metadata === 'object' ? data.metadata : data;
      if (Array.isArray(metaObj?.deliverables) || Array.isArray(metaObj?.rubric)) {
        setProjectMeta((prev) => ({
          deliverables: Array.isArray(metaObj.deliverables) && metaObj.deliverables.length > 0
            ? metaObj.deliverables.map((d: any) => String(d || '').trim()).filter(Boolean)
            : prev.deliverables,
          rubric: Array.isArray(metaObj.rubric) && metaObj.rubric.length > 0
            ? metaObj.rubric.map((r: any) => ({
                criterion: String(r?.criterion || '').trim(),
                description: String(r?.description || '').trim(),
                maxPoints: Math.max(1, Number(r?.maxPoints) || 25),
              })).filter((r: any) => r.criterion)
            : prev.rubric,
        }));
      }

      if (Array.isArray(data.questions) && data.questions.length > 0) {
        const mapped = data.questions.map((q: any) => {
          const qType = q.question_type || 'multiple_choice';
          const rawOpts: string[] = Array.isArray(q.options)
            ? q.options.map((o: any) => stripOptionPrefix(String(o ?? '').trim())).filter(Boolean)
            : [];
          const opts = qType === 'true_false'
            ? ['True', 'False']
            : qType === 'multiple_choice'
              ? (rawOpts.length >= 2 ? rawOpts : ['', '', '', ''])
              : [];
          const rawCorrect = String(q.correct_answer ?? '').trim();
          const correct = qType === 'multiple_choice'
            ? (opts.find((o) => o === resolveMcqAnswerToOption(rawCorrect, opts)) || opts[0] || rawCorrect)
            : qType === 'true_false'
              ? (/^false$/i.test(rawCorrect) ? 'False' : 'True')
              : rawCorrect;
          return {
            question_text: String(q.question_text || '').trim(),
            question_type: qType,
            options: opts,
            correct_answer: correct,
            points: Number(q.points) || 10,
            metadata: {
              logic_sentence: q.metadata?.logic_sentence || '',
              logic_blocks: Array.isArray(q.metadata?.logic_blocks) ? q.metadata.logic_blocks : ['', '', ''],
              ...(Array.isArray(q.metadata?.blocks) ? { blocks: q.metadata.blocks } : {}),
            },
          };
        }).filter((q: Question) => q.question_text.length > 0);

        const deduped = dedupeCbtQuestions(mapped, []);
        setQuestions(deduped.unique as Question[]);
      }
      setAiJustGenerated(true);
      setAiOpen(false);
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (e: any) {
      setAiError(e.message || 'The AI could not write it. Try again.');
    } finally {
      setAiGenerating(false);
    }
  };

  useEffect(() => {
    if (authLoading || !profile) return;
    
    // Fetch courses with a more robust query for teachers/admins
    const fetchData = async () => {
      const db = createClient();

      // Fetch programmes
      const { data: progData, error: programError } = await db.from('programs').select('id, name').eq('is_active', true).order('name');
      if (programError) throw programError;
      setPrograms(progData ?? []);

      let classQuery = db
        .from('classes')
        .select('id,name,school_id,program_id,current_course_id,academic_offering_id,offering_period_id,status')
        .order('name');
      if (profile.role === 'teacher') classQuery = classQuery.eq('teacher_id', profile.id);
      const { data: classData, error: classError } = await classQuery;
      if (classError) throw classError;
      setAvailableClasses(((classData ?? []) as AssignmentClassOption[])
        .filter(item => !isClosedClass(item)));

      let query = db
        .from('courses')
        .select('id, title, program_id, school_id, programs(name)')
        .eq('is_active', true);

      if (profile?.school_id) {
        query = query.or(`school_id.eq.${profile.school_id},school_id.is.null`);
      }

      const { data, error: courseError } = await query.order('title');
      if (courseError) throw courseError;
      const courseList = data ?? [];
      setCourses(courseList);

      // Plan links from the class-plan workspace intentionally carry only the
      // plan/week/session. Resolve the class once here so the result-bearing
      // assignment cannot be saved as an unscoped practice task.
      if (preLessonPlanId) {
        const { data: planRow, error: planError } = await db
          .from('lesson_plans')
          .select('id, class_id, course_id')
          .eq('id', preLessonPlanId)
          .maybeSingle();
        if (planError) throw planError;
        if (planRow) {
          setClassId(current => current || planRow.class_id || '');
          if (planRow.course_id) {
            setForm(current => ({ ...current, course_id: current.course_id || planRow.course_id || '' }));
          }
        }
      }

      // Auto-select if IDs provided in URL
      if (preCourseId) {
        const c = courseList.find((x: any) => x.id === preCourseId);
        if (c?.program_id) setSelectedProgramId(c.program_id);
        setForm(prev => ({ ...prev, course_id: preCourseId }));
        if (c?.title && !aiTopicEdited.current) setAiTopic(c.title);
      } else if (preProgramId && courseList.length > 0) {
        setSelectedProgramId(preProgramId);
        const matching = courseList.find((c: any) => c.program_id === preProgramId);
        if (matching) {
          setForm(prev => ({ ...prev, course_id: matching.id }));
          if (!aiTopicEdited.current) setAiTopic(matching.title);
        }
      }

      // Fetch linked lesson title if lesson_id provided
      if (preLessonId) {
        const { data: lessonRow, error: lessonError } = await db.from('lessons')
          .select('id, title, course_id, lesson_plan_id, class_id, curriculum_week_number, session_number')
          .eq('id', preLessonId)
          .single();
        if (lessonError) throw lessonError;
        if (lessonRow) {
          setLinkedLesson({
            id: lessonRow.id,
            title: lessonRow.title,
            lesson_plan_id: lessonRow.lesson_plan_id ?? null,
            class_id: lessonRow.class_id ?? null,
            curriculum_week_number: lessonRow.curriculum_week_number ?? null,
            session_number: lessonRow.session_number ?? null,
          });
          if (!preLessonPlanId && lessonRow.class_id) setClassId(current => current || lessonRow.class_id || '');
          if (!aiTopicEdited.current) setAiTopic(lessonRow.title);
          const lc = courseList.find((x: any) => x.id === lessonRow.course_id);
          if (lc?.program_id) setSelectedProgramId(lc.program_id);
          setForm(prev => ({ ...prev, course_id: lessonRow.course_id ?? prev.course_id }));
        }
      }
    };

    fetchData().catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'Assignment context could not be loaded.');
    });
  }, [profile?.id, authLoading, preProgramId, preCourseId, preLessonId, preLessonPlanId, profile?.school_id]);

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher';
  const selectAssignmentClass = (nextClassId: string) => {
    setClassId(nextClassId);
    const selected = availableClasses.find(item => item.id === nextClassId);
    if (!selected) return;
    if (selected.program_id) setSelectedProgramId(selected.program_id);
    if (selected.current_course_id) {
      setForm(current => ({ ...current, course_id: selected.current_course_id || current.course_id }));
      const course = courses.find(item => item.id === selected.current_course_id);
      if (course?.title && !aiTopicEdited.current) setAiTopic(course.title);
    }
  };

  const handleAssignmentTypeChange = (assignmentType: string) => {
    const suggestion = buildAssignmentEntrySuggestion(assignmentType);
    setForm((current) => ({
      ...current,
      assignment_type: assignmentType,
      due_date: smartDefaults.current.dueDateEdited ? current.due_date : suggestion.dueDate,
      max_points: smartDefaults.current.maxPointsEdited ? current.max_points : String(suggestion.maxPoints),
      multi_step: smartDefaults.current.multiStepEdited ? current.multi_step : suggestion.multiStep,
    }));
  };

  /** A photo, slide or paper becomes the source of the work. */
  const readPaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
                          const input = e.currentTarget; const file = input.files?.[0] ?? null; input.value = '';
                          if (!file) return;
                          setExtractingPdf(true); setAiError(null); setExtractMsg(`Reading ${file.name}…`);
                          try {
                            const { text } = await extractDocumentText(file, 22_000, setExtractMsg);
                            if (text && text.trim().length >= 15) {
                              setSourceText(text.trim());
                              setSourceName(file.name);
                              if (!aiTopicEdited.current && !aiTopic.trim()) {
                                setAiTopic(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
                              }
                              setAnalyzingDoc(true);
                              fetch('/api/ai/analyze-document', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  combinedText: text.trim(),
                                  fileNames: [file.name],
                                  totalWords: text.trim().split(/\s+/).filter(Boolean).length,
                                }),
                              })
                                .then((r) => (r.ok ? r.json() : null))
                                .then((j) => {
                                  if (j?.data) {
                                    setAiDocAnalysis(j.data as AiDocumentAnalysis);
                                    if (!aiTopicEdited.current && j.data.subject && j.data.subject !== 'General Studies') {
                                      setAiTopic(j.data.subject);
                                    }
                                  }
                                })
                                .catch(() => {})
                                .finally(() => setAnalyzingDoc(false));
                            } else {
                              setAiError(`Could not read enough text from ${file.name}.`);
                            }
                          } catch {
                            setAiError(`Could not read ${file.name}.`);
                          } finally {
                            setExtractingPdf(false);
                          }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (!form.title.trim() || !form.course_id || (assessmentScope === 'class_result' && !classId)) {
      setError(form.course_id ? '' : 'Choose the course.');
      goToFirstProblem(formRef.current);
      return;
    }
    const selectedClass = classId ? availableClasses.find(item => item.id === classId) : null;
    if (assessmentScope === 'class_result' && selectedClass
      && (!selectedClass.academic_offering_id || !selectedClass.offering_period_id)) {
      setError('This class is not set up for this term yet. Open the class and finish its setup, or choose "Practice only".');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // A lesson link is enough context to re-enter the same class plan. Do
      // not make teachers pick the plan a second time or create an orphan task.
      const lessonPlanId = preLessonPlanId || linkedLesson?.lesson_plan_id || null;
      const lessonWeek = preWeek && Number.isInteger(Number(preWeek))
        ? Number(preWeek)
        : linkedLesson?.curriculum_week_number ?? null;
      const lessonSession = preSession && Number.isInteger(Number(preSession))
        ? Number(preSession)
        : linkedLesson?.session_number ?? 1;
      const payload: any = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        instructions: form.instructions.trim() || null,
        course_id: form.course_id,
        program_id: selectedProgramId || null,
        lesson_id: linkedLesson?.id ?? null,
        class_id: classId || null,
        lesson_plan_id: lessonPlanId,
        curriculum_week_number: lessonWeek,
        session_number: lessonSession,
        max_points: parseInt(form.max_points) || 100,
        assignment_type: form.assignment_type,
        // Plan-linked work is reviewed and released with its complete week.
        // Stand-alone work retains the familiar publish-on-create behaviour.
        is_active: !lessonPlanId,
        created_by: profile?.id || '',
        questions: questionsToSave(questions),
        metadata: (() => {
          const base: Record<string, unknown> = {};
          base.assessment_scope = assessmentScope;
          base.result_eligible = assessmentScope === 'class_result';
          if (classId) base.target_class_id = classId;
          if (lessonWeek) base.week_number = lessonWeek;
          if (lessonSession) {
            base.session = lessonSession;
            base.session_number = lessonSession;
          }
          if (form.assignment_type === 'project') {
            base.deliverables = projectMeta.deliverables.filter(d => d.trim());
            base.rubric = projectMeta.rubric.filter(r => r.criterion.trim());
          }
          if (form.multi_step) base.multi_step = true;
          return Object.keys(base).length > 0 ? base : null;
        })(),
      };
      if (form.due_date) payload.due_date = new Date(form.due_date).toISOString();

      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error || 'Failed to create assignment'); }
      if (classId) {
        router.push(`/dashboard/classes/${classId}?operation=assessment`);
      } else if (lessonPlanId) {
        router.push(`/dashboard/lesson-plans/${lessonPlanId}`);
      } else if (linkedLesson?.id) {
        router.push(`/dashboard/lessons/${linkedLesson.id}`);
      } else {
        router.push('/dashboard/assignments');
      }
    } catch (e: any) {
      setError(e.message ?? 'It was not saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || profileLoading) return <div aria-busy="true" className="mx-auto max-w-2xl space-y-4 p-6">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />)}</div>;
  if (!isStaff) return <p className="p-8 text-center text-muted-foreground">Only teachers and the office make work.</p>;

  const wait = extractingPdf || aiGenerating;
  const send = saving ? 'Saving…' : planContextId ? 'Save to the class plan' : 'Give it to the class';
  const plain = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';
  const project = form.assignment_type === 'project';
  const setRubric = (at: number, patch: Partial<{ criterion: string; description: string; maxPoints: number }>) => setProjectMeta((p) => ({ ...p, rubric: p.rubric.map((r, i) => (i === at ? { ...r, ...patch } : r)) }));

  return (
    <div className={`bg-background text-foreground ${isMinimal ? '' : 'min-h-screen px-4 py-6 mobile-page-root'}`}>
      <div className={isMinimal ? 'w-full' : 'mx-auto max-w-2xl'}>
        {!isMinimal && (
          <Link href={planContextId ? `/dashboard/lesson-plans/${planContextId}` : linkedLesson ? `/dashboard/lessons/${linkedLesson.id}` : '/dashboard/assignments'} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> {planContextId ? 'Class plan' : linkedLesson ? 'Lesson' : 'Work for learners'}
          </Link>
        )}
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Make new work</h1>
        {(planContextId || linkedLesson) && (
          <p className="mt-2 text-sm text-muted-foreground">
            {lessonWeekLabel(linkedLesson, preWeek ?? null, preSession ?? null)}{linkedLesson ? `For the lesson "${linkedLesson.title}". ` : ''}{planContextId ? 'It is kept in the class plan and goes out with the rest of that week.' : ''}
          </p>
        )}

        <section className="mt-5 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
          <button type="button" onClick={() => setAiOpen((o) => !o)} aria-expanded={aiOpen} className="flex min-h-11 w-full items-center gap-3 text-left">
            <Sparkles className="h-5 w-5 shrink-0 text-primary" />
            <span><span className="block text-base font-bold">Let the AI write a first draft</span><span className="block text-sm text-muted-foreground">Give a topic or a photo of a page. You read it and change it before it goes out.</span></span>
          </button>
          {aiOpen && (
            <div className="mt-4 space-y-4">
              <Field label="Topic">
                <input value={aiTopic} onChange={(e) => { aiTopicEdited.current = true; setAiTopic(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleAiGenerate(); } }} placeholder="Python loops" className={boxLook()} />
              </Field>
              {sourceName ? (
                <div className="rounded-xl border border-border bg-card p-3 text-sm">
                  <p className="flex items-center justify-between gap-3"><span className="min-w-0 break-words font-semibold">{sourceName}</span>
                    <button type="button" onClick={() => { setSourceText(''); setSourceName(''); setAiDocAnalysis(null); }} className="min-h-11 shrink-0 font-semibold text-primary underline underline-offset-2">Remove</button></p>
                  {(analyzingDoc || aiDocAnalysis) && <p className="text-muted-foreground">{analyzingDoc ? 'Reading it…' : aiDocAnalysis?.summary}</p>}
                </div>
              ) : (
                <label className={`${plain} w-full cursor-pointer border-dashed focus-within:ring-2 focus-within:ring-primary/40`}>
                  {extractingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {extractingPdf ? extractMsg || 'Reading…' : 'Add a photo, PDF, slides or Word file'}
                  <input type="file" className="sr-only" accept={ACCEPTED_DOCUMENT_EXTENSIONS} disabled={extractingPdf} onChange={readPaper} />
                </label>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="How many questions">
                  <select value={aiQuestionCount} onChange={(e) => setAiQuestionCount(e.target.value)} className={boxLook()}>{['5', '8', '10', '15', '20'].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                </Field>
                <Field label="What kind">
                  <select value={aiQuestionMix} onChange={(e) => setAiQuestionMix(e.target.value as typeof aiQuestionMix)} className={boxLook()}>
                    <option value="balanced">A mix</option><option value="mcq_only">Choose an answer</option><option value="theory_only">Write and do</option><option value="coding_logic">Code and thinking</option>
                  </select>
                </Field>
                <Field label="How hard">
                  <select value={aiDifficulty} onChange={(e) => setAiDifficulty(e.target.value as typeof aiDifficulty)} className={boxLook()}>
                    <option value="beginner">Easy</option><option value="intermediate">Middle</option><option value="advanced">Hard</option>
                  </select>
                </Field>
              </div>
              {aiError && <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">{aiError}</p>}
              <button type="button" onClick={() => void handleAiGenerate()} disabled={wait} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-60">
                {aiGenerating && <Loader2 className="h-4 w-4 animate-spin" />} {aiGenerating ? 'Writing…' : 'Write the draft'}
              </button>
            </div>
          )}
        </section>

        <form ref={formRef} noValidate onSubmit={handleSubmit} className="mt-5 space-y-7 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
          {aiJustGenerated && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-medium">The draft is below. Read every question and check the answers.</p>}

          <FormPart title="Who is it for?">
            <Field label={assessmentScope === 'class_result' ? 'Class' : 'Class (leave empty for everyone on the course)'} problem={attempted && assessmentScope === 'class_result' && !classId ? 'Choose the class.' : undefined}>
              <select value={classId} onChange={(e) => selectAssignmentClass(e.target.value)} disabled={!!preClassId || !!planContextId || !!linkedLesson?.class_id} className={boxLook(attempted && assessmentScope === 'class_result' && !classId)}>
                <option value="">{assessmentScope === 'class_result' ? 'Choose' : 'Everyone on the course'}</option>
                {availableClasses.map((c) => <option key={c.id} value={c.id}>{c.name}{c.academic_offering_id && c.offering_period_id ? '' : ' (setup not finished)'}</option>)}
              </select>
            </Field>
            <Choices label="Where should this work be used?" name="scope" columns={1} value={assessmentScope} onChange={(v) => setAssessmentScope(v as typeof assessmentScope)}
              options={[{ value: 'class_result', label: 'It counts in the result' }, { value: 'practice', label: 'Practice only', note: 'You mark it, but it does not touch the result.' }]} />
            {!classId && assessmentScope === 'practice' && (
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
            )}
            {/* A class already knows its course. It is asked only when there is a real choice. */}
            {(classId || selectedProgramId || assessmentScope === 'practice') && <SmartCourseSelect label="Course" labelClass="block text-sm font-semibold text-foreground" classId={classId || undefined} programId={classId ? undefined : selectedProgramId} schoolId={classId ? undefined : profile?.school_id} value={form.course_id}
              onChange={(courseId, course) => {
                setForm((f) => ({ ...f, course_id: courseId }));
                if (classId && course?.programId) setSelectedProgramId(course.programId);
                if (course?.title && !aiTopicEdited.current) setAiTopic(course.title);
              }} />}
          </FormPart>

          <FormPart title="The work">
            <Field label="Name of the work" problem={attempted && !form.title.trim() ? 'Give it a name.' : undefined}>
              <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={boxLook(attempted && !form.title.trim())} />
            </Field>
            <Field label="Kind of work" hint={`In the result it goes under ${assignmentGradingAlignment(form.assignment_type).reportBucketLabel}.`}>
              <select value={form.assignment_type} onChange={(e) => handleAssignmentTypeChange(e.target.value)} className={boxLook()}>
                {ASSIGNMENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </Field>
            <Field label="What learners should do">
              <textarea rows={5} value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} className={boxLook()} />
            </Field>
            <Field label="A short line about it" optional>
              <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={boxLook()} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <Field label="Hand in by">
                <input type="datetime-local" value={form.due_date} onChange={(e) => { smartDefaults.current.dueDateEdited = true; setForm((f) => ({ ...f, due_date: e.target.value })); }} className={boxLook()} />
              </Field>
              <Field label="Marks">
                <input type="number" inputMode="numeric" min={1} max={1000} value={form.max_points} onChange={(e) => { smartDefaults.current.maxPointsEdited = true; setForm((f) => ({ ...f, max_points: e.target.value })); }} className={boxLook()} />
              </Field>
            </div>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={form.multi_step} onChange={(e) => { smartDefaults.current.multiStepEdited = true; setForm((f) => ({ ...f, multi_step: e.target.checked })); }} className="mt-0.5 h-6 w-6 shrink-0 accent-primary" />
              <span><span className="block font-semibold">Learners may add several pictures</span><span className="block text-muted-foreground">One for each step of their work.</span></span>
            </label>
          </FormPart>

          {project && (
            <FormPart title="The project">
              <div className="space-y-2">
                <p className="text-sm font-semibold">What learners hand in</p>
                {projectMeta.deliverables.map((d, i) => (
                  <div key={i} className="flex gap-2">
                    <input aria-label={`Thing ${i + 1} to hand in`} value={d} onChange={(e) => setProjectMeta((p) => ({ ...p, deliverables: p.deliverables.map((x, at) => (at === i ? e.target.value : x)) }))} className={boxLook()} />
                    {projectMeta.deliverables.length > 1 && <button type="button" onClick={() => setProjectMeta((p) => ({ ...p, deliverables: p.deliverables.filter((_, at) => at !== i) }))} className={plain}>Remove</button>}
                  </div>
                ))}
                <button type="button" onClick={() => setProjectMeta((p) => ({ ...p, deliverables: [...p.deliverables, ''] }))} className={plain}>Add one more</button>
              </div>
              <div className="space-y-3">
                <p className="text-sm font-semibold">How the marks are shared{projectMeta.rubric.length > 0 && <span className="font-normal text-muted-foreground"> ({projectMeta.rubric.reduce((sum, r) => sum + r.maxPoints, 0)} in all)</span>}</p>
                {projectMeta.rubric.map((r, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                    <div className="grid grid-cols-[1fr_6rem] gap-2">
                      <input aria-label={`Part ${i + 1}`} placeholder="It works" value={r.criterion} onChange={(e) => setRubric(i, { criterion: e.target.value })} className={boxLook()} />
                      <input aria-label={`Marks for part ${i + 1}`} type="number" inputMode="numeric" min={1} max={100} value={r.maxPoints} onChange={(e) => setRubric(i, { maxPoints: parseInt(e.target.value) || 10 })} className={boxLook()} />
                    </div>
                    <input aria-label={`What part ${i + 1} means`} placeholder="What good work looks like" value={r.description} onChange={(e) => setRubric(i, { description: e.target.value })} className={boxLook()} />
                    <button type="button" onClick={() => setProjectMeta((p) => ({ ...p, rubric: p.rubric.filter((_, at) => at !== i) }))} className="min-h-11 text-sm font-semibold text-rose-700 underline underline-offset-2 dark:text-rose-400">Remove this part</button>
                  </div>
                ))}
                <button type="button" onClick={() => setProjectMeta((p) => ({ ...p, rubric: [...p.rubric, { criterion: '', description: '', maxPoints: 10 }] }))} className={plain}>Add a part</button>
              </div>
            </FormPart>
          )}

          <FormPart title={questions.length ? `Questions (${questions.length})` : 'Questions, if you want them'}>
            <QuestionsEditor questions={questions} onChange={setQuestions} />
          </FormPart>

          {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">{error}</p>}
          <button type="submit" disabled={saving} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60">
            {saving && <Loader2 className="h-5 w-5 animate-spin" />} {send}
          </button>
        </form>
      </div>
    </div>
  );
}
