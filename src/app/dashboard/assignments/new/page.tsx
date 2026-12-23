// @refresh reset
'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { isClosedClass } from '@/lib/classes/naming';
import {
  ArrowLeftIcon, ClipboardDocumentListIcon, CalendarIcon,
  CheckIcon, ExclamationTriangleIcon, ArrowPathIcon, PlusIcon, TrashIcon,
  ChevronUpIcon, ChevronDownIcon, AcademicCapIcon,
  CodeBracketIcon, CommandLineIcon, SparklesIcon as SparklesIconOutline
} from '@/lib/icons';
import { SmartCourseSelect } from '@/components/courses/SmartCourseSelect';
import { ACCEPTED_DOCUMENT_EXTENSIONS, extractDocumentText } from '@/lib/files/extract-document-text';
import { dedupeCbtQuestions, resolveMcqAnswerToOption, stripOptionPrefix } from '@/lib/cbt/question-bank-catalog';
import type { AiDocumentAnalysis } from '@/app/api/ai/analyze-document/route';
import { assignmentGradingAlignment, buildAssignmentEntrySuggestion } from '@/lib/assignments/predictive-entry';

interface Question {
  question_text: string;
  question_type: string;
  options: string[];
  correct_answer: string;
  points: number;
  metadata?: {
    logic_sentence?: string; // e.g. "When [BLANK] click, move [BLANK] steps"
    logic_blocks?: string[];  // e.g. ["Green Flag", "10", "Space Key"]
    blocks?: string[];        // e.g. block_sequence available blocks (one per line)
  };
}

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

const emptyQuestion = (): Question => ({
  question_text: '',
  question_type: 'multiple_choice',
  options: ['', '', '', ''],
  correct_answer: '',
  points: 5,
  metadata: { logic_sentence: '', logic_blocks: ['', '', ''] }
});

function lessonWeekLabel(
  lesson: { curriculum_week_number: number | null; session_number: number | null } | null,
  preWeek: string | null,
  preSession: string | null,
): string {
  const week = preWeek || (lesson?.curriculum_week_number ? String(lesson.curriculum_week_number) : '');
  const session = preSession || (lesson?.session_number ? String(lesson.session_number) : '');
  return week ? `Week ${week}${session ? ` · Class ${session}` : ''} · ` : '';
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
  const [aiLastModel, setAiLastModel] = useState<string | null>(null);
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
    if (!aiTopic.trim() && !sourceText.trim()) { setAiError('Enter a topic or upload a document first.'); return; }
    setAiGenerating(true);
    setAiError(null);
    setAiLastModel(null);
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
      setAiLastModel(result.model?.split('/')?.pop() ?? '5-Tier Free AI');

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
      setTimeout(() => setAiJustGenerated(false), 3000);
      setAiOpen(false);
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (e: any) {
      setAiError(e.message || 'AI generation failed');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.course_id) {
      setError('Title and course are required.');
      return;
    }
    if (assessmentScope === 'class_result' && !classId) {
      setError('Choose the class receiving this result, or select Practice only.');
      return;
    }
    const selectedClass = classId ? availableClasses.find(item => item.id === classId) : null;
    if (assessmentScope === 'class_result' && selectedClass
      && (!selectedClass.academic_offering_id || !selectedClass.offering_period_id)) {
      setError('Repair this class academic offering and period before publishing result-bearing work.');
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
        questions: questions.length > 0 ? questions.filter(q => q.question_text.trim()) : null,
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
      setError(e.message ?? 'Failed to create assignment');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || profileLoading) return (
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
    <div className={`min-h-screen bg-background text-foreground ${isMinimal ? 'p-0' : 'p-4 sm:p-8'}`}>
      <div className={`${isMinimal ? 'w-full' : 'max-w-4xl mx-auto'} space-y-6`}>

        {!isMinimal && (
          <Link href="/dashboard/assignments"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeftIcon className="w-4 h-4" /> Back to Assignments
          </Link>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <ClipboardDocumentListIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-[0.2em]">{isMinimal ? 'Add Context' : 'New Assignment'}</span>
            </div>
            <h1 className="text-3xl font-black italic tracking-tight">Create Assignment</h1>
            {!isMinimal && <p className="text-muted-foreground text-sm mt-1 font-medium italic">Define challenges for applied learning</p>}
          </div>
          <button onClick={handleSubmit} disabled={saving} className="flex items-center gap-2 px-8 py-3 bg-amber-600 hover:bg-amber-500 text-foreground font-black text-xs uppercase tracking-[0.2em] rounded-xl shadow-xl shadow-amber-900/40 transition-all disabled:opacity-50">
            {saving ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckIcon className="w-4 h-4" />}
            {saving
              ? 'Saving...'
              : planContextId
                ? 'SAVE TO PLAN'
                : (isMinimal ? 'CREATE' : 'PUBLISH TASK')}
          </button>
        </div>

        {planContextId && (
          <div className="flex items-center gap-3 rounded-2xl bg-primary/10 border border-primary/20 p-4">
            <span className="text-primary flex-shrink-0">📋</span>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">Linked to Class Plan</p>
              <p className="text-sm font-bold text-foreground">
                {lessonWeekLabel(linkedLesson, preWeek ?? null, preSession ?? null)}
                Saved for review, then released with the complete teaching package
              </p>
            </div>
            <Link href={`/dashboard/lesson-plans/${planContextId}`} className="text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors uppercase tracking-widest">
              ← Back to Plan
            </Link>
          </div>
        )}

        {linkedLesson && (
          <div className="flex items-center gap-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 p-4">
            <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">Linked to Lesson</p>
              <p className="text-sm font-bold text-foreground truncate">{linkedLesson.title}</p>
            </div>
            <Link href={`/dashboard/lessons/${linkedLesson.id}`} className="text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors uppercase tracking-widest">
              ← Back to Lesson
            </Link>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/20 rounded-xl p-4">
            <ExclamationTriangleIcon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
            <p className="text-rose-600 dark:text-rose-400 text-sm">{error}</p>
          </div>
        )}

        {/* ── Premium AI Assignment Engine ── */}
        <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-card group">
          {/* Ambient glow */}
          <div className="absolute -right-20 -top-20 w-64 h-64 bg-primary/10 rounded-full blur-[100px] group-hover:bg-primary/20 transition-all duration-1000 pointer-events-none" />

          <div className="flex items-center justify-between relative px-6 py-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-xl bg-primary flex items-center justify-center shadow-2xl shadow-primary/40 border border-primary/30 flex-shrink-0">
                <SparklesIconOutline className="w-7 h-7 text-white" />
              </div>
              <div>
                <h3 className="text-lg font-black text-foreground">AI assignment assistant</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {aiLastModel
                    ? <span>Last draft generated with <span className="font-bold text-foreground">{aiLastModel}</span></span>
                    : 'Create a reviewable draft from the course, topic, and optional source.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="rounded-full px-2.5 py-1 bg-emerald-500/20 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[8px] font-black uppercase tracking-widest">5-TIER AI</span>
              <button
                type="button"
                onClick={() => setAiOpen(o => !o)}
                className="rounded-xl px-4 py-2 bg-white/5 hover:bg-white/10 text-[10px] font-black text-foreground uppercase tracking-widest transition-all border border-white/10"
              >
                {aiOpen ? 'Close assistant' : 'Create with AI'}
              </button>
            </div>
          </div>

          {aiOpen && (
            <div className="space-y-4 px-6 pb-6 pt-2 relative animate-in slide-in-from-top-4 duration-500">
              <div className="border-t border-white/10 pt-4 space-y-4">
                {/* Topic field */}
                <div className="space-y-1">
                  <label htmlFor="ai-assignment-topic" className="text-[10px] font-black uppercase tracking-widest text-primary">Topic</label>
                  <input
                    id="ai-assignment-topic"
                    value={aiTopic}
                    onChange={e => { aiTopicEdited.current = true; setAiTopic(e.target.value); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAiGenerate(); } }}
                    placeholder="e.g. Introduction to Python Functions & Loops"
                    className="w-full rounded-xl bg-white/5 border border-white/10 px-5 py-3.5 text-sm text-foreground placeholder:text-white/20 outline-none focus:border-primary/50 transition-all"
                  />
                </div>

                {/* Question Setting Controls: Count, Mix, Difficulty */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="ai-q-count" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Questions</label>
                    <select
                      id="ai-q-count"
                      value={aiQuestionCount}
                      onChange={(e) => setAiQuestionCount(e.target.value)}
                      className="w-full min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground"
                    >
                      <option value="5">5 questions (Quick)</option>
                      <option value="8">8 questions (Standard)</option>
                      <option value="10">10 questions (Thorough)</option>
                      <option value="15">15 questions (Deep Practice)</option>
                      <option value="20">20 questions (Comprehensive)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ai-q-mix" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Question Style</label>
                    <select
                      id="ai-q-mix"
                      value={aiQuestionMix}
                      onChange={(e) => setAiQuestionMix(e.target.value as any)}
                      className="w-full min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground"
                    >
                      <option value="balanced">Balanced (MCQ + Theory)</option>
                      <option value="mcq_only">Objective MCQ Only</option>
                      <option value="theory_only">Theory &amp; Practical Only</option>
                      <option value="coding_logic">Coding &amp; Logic Focus</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ai-q-diff" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Difficulty</label>
                    <select
                      id="ai-q-diff"
                      value={aiDifficulty}
                      onChange={(e) => setAiDifficulty(e.target.value as any)}
                      className="w-full min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground"
                    >
                      <option value="beginner">Beginner (Recall &amp; Basics)</option>
                      <option value="intermediate">Intermediate (Apply &amp; Trace)</option>
                      <option value="advanced">Advanced (Debug &amp; Evaluate)</option>
                    </select>
                  </div>
                </div>

                {/* Universal Attachment Upload (PDF, PPTX, DOCX, CSV, TXT, Images) + Deep AI Analysis */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Base on Attachment — PDF, Slides, Word, or Photo (optional)
                  </label>
                  {sourceName ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 rounded-xl px-4 py-2.5 bg-violet-500/10 border border-violet-500/25">
                        <span className="text-sm">📄</span>
                        <span className="text-xs text-violet-700 dark:text-violet-300 font-bold truncate flex-1">{sourceName}</span>
                        <button
                          type="button"
                          onClick={() => { setSourceText(''); setSourceName(''); setAiDocAnalysis(null); }}
                          className="text-[10px] font-black uppercase text-muted-foreground hover:text-foreground"
                        >
                          Remove
                        </button>
                      </div>
                      {(analyzingDoc || aiDocAnalysis) && (
                        <div className="rounded-xl border border-primary/30 bg-primary/[0.04] p-3 text-xs space-y-1.5">
                          {analyzingDoc ? (
                            <p className="font-bold text-primary">✨ Analyzing uploaded attachment with AI…</p>
                          ) : aiDocAnalysis ? (
                            <>
                              <p className="font-bold text-foreground">{aiDocAnalysis.summary}</p>
                              {aiDocAnalysis.keyConcepts.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {aiDocAnalysis.keyConcepts.slice(0, 6).map((c) => (
                                    <span key={c} className="rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-[10px] font-bold text-primary">
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : (
                    <label className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 border-2 border-dashed cursor-pointer transition-all ${extractingPdf ? 'border-violet-500/30 bg-violet-500/5' : 'border-border hover:border-primary/40'}`}>
                      <span className="text-sm">📎</span>
                      <span className="text-xs font-bold text-muted-foreground">
                        {extractingPdf ? (extractMsg || 'Extracting text…') : 'Upload PDF, PPTX, Word, CSV, or Photo/Screenshot'}
                      </span>
                      <input
                        type="file"
                        aria-label="Upload attachment for AI assignment generation"
                        className="hidden"
                        accept={ACCEPTED_DOCUMENT_EXTENSIONS}
                        disabled={extractingPdf}
                        onChange={async e => {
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
                        }}
                      />
                    </label>
                  )}
                </div>

                {/* Generate button row */}
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={handleAiGenerate}
                    disabled={aiGenerating}
                    className="flex flex-col items-center justify-center gap-1 rounded-xl px-8 py-4 bg-primary hover:bg-primary transition-all shadow-xl shadow-primary/40 disabled:opacity-50"
                  >
                    <div className="text-[10px] font-black text-foreground uppercase tracking-widest">
                      {aiGenerating ? 'Creating draft...' : 'Generate draft'}
                    </div>
                  </button>
                  {aiGenerating && (
                    <div className="flex items-center gap-3 text-primary animate-pulse border-l-2 border-primary pl-4">
                      <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                      <span className="text-[10px] font-black uppercase tracking-widest">Building a reviewable draft...</span>
                    </div>
                  )}
                </div>

                {aiError && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 font-bold uppercase tracking-widest mt-3 pl-1">Error: {aiError}</p>
                )}
              </div>
            </div>
          )}
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className={`bg-card shadow-sm border rounded-xl p-6 space-y-5 transition-all duration-700 ${aiJustGenerated ? 'border-amber-500/60 shadow-amber-500/10 shadow-lg' : 'border-border'}`}>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-violet-500/20 bg-violet-500/10 px-4 py-3 text-xs text-violet-700 dark:text-violet-300">
            <span className="inline-flex items-center gap-1.5 font-black uppercase tracking-widest">
              <SparklesIconOutline className="h-3.5 w-3.5" /> Smart draft
            </span>
            <span>{form.max_points} suggested points</span>
            {form.due_date && <span>Due {new Date(form.due_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>}
            <span>Central report weighting</span>
            <span className="text-muted-foreground">All suggestions remain editable until publishing.</span>
          </div>

          {aiJustGenerated && (
            <div className="flex items-center gap-2 rounded-xl px-3 py-2 bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-bold animate-in fade-in duration-300">
              <CheckIcon className="w-4 h-4" /> AI filled the form below — review and adjust as needed
            </div>
          )}

          <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-4">
            <div>
              <p className="text-sm font-bold text-foreground">Where should this work be used?</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Official class work can contribute to Auto-fill. Practice remains available for feedback without changing reports.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => setAssessmentScope('class_result')}
                className={`rounded-xl border p-4 text-left ${assessmentScope === 'class_result' ? 'border-amber-500/60 bg-amber-500/10' : 'border-border bg-card'}`}>
                <p className="text-sm font-bold text-foreground">Class result</p>
                <p className="mt-1 text-xs text-muted-foreground">Uses the central grading weights after the teacher grades it.</p>
              </button>
              <button type="button" onClick={() => setAssessmentScope('practice')}
                className={`rounded-xl border p-4 text-left ${assessmentScope === 'practice' ? 'border-sky-500/60 bg-sky-500/10' : 'border-border bg-card'}`}>
                <p className="text-sm font-bold text-foreground">Practice only</p>
                <p className="mt-1 text-xs text-muted-foreground">Learners submit normally, but scores stay outside official reports.</p>
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {assessmentScope === 'class_result' ? 'Result class *' : 'Limit practice to a class'}
              </label>
              <select value={classId} onChange={event => selectAssignmentClass(event.target.value)}
                disabled={!!preClassId || !!planContextId || !!linkedLesson?.class_id}
                className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground focus:outline-none focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60">
                <option value="">{assessmentScope === 'class_result' ? 'Choose the class receiving this work…' : 'Programme/school-wide practice'}</option>
                {availableClasses.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name}{item.academic_offering_id && item.offering_period_id ? '' : ' — setup required'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
              Title <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input type="text" required value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Python Functions Exercise"
              className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors" />
          </div>

          {/* Coming from a class, the programme and course are already decided — the class
              knows both. Asking for them again was two clicks to re-state a known fact. */}
          {classId ? (
            <SmartCourseSelect
              label="Course"
              labelClass="block text-xs font-semibold text-muted-foreground uppercase tracking-widest"
              classId={classId}
              value={form.course_id}
              onChange={(courseId, course) => {
                setForm(f => ({ ...f, course_id: courseId }));
                if (course?.programId) setSelectedProgramId(course.programId);
                if (course?.title && !aiTopicEdited.current) setAiTopic(course.title);
              }}
            />
          ) : (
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
                <SmartCourseSelect
                  label="Course"
                  labelClass="block text-xs font-semibold text-muted-foreground uppercase tracking-widest"
                  programId={selectedProgramId}
                  schoolId={profile?.school_id}
                  value={form.course_id}
                  onChange={(courseId, course) => {
                    setForm(f => ({ ...f, course_id: courseId }));
                    if (course?.title && !aiTopicEdited.current) setAiTopic(course.title);
                  }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Type */}
            <div>
              <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Type</label>
              <select value={form.assignment_type}
                onChange={e => handleAssignmentTypeChange(e.target.value)}
                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 cursor-pointer">
                <option value="classwork">✏️ Classwork (In-Class)</option>
                <option value="homework">📚 Homework / Assignment</option>
                <option value="project">🛠 Project / Practical</option>
                <option value="coding">💻 Coding Challenge</option>
                <option value="quiz">📝 Quiz / Test (CA)</option>
                <option value="exam">🎯 Examination</option>
                <option value="presentation">🎤 Presentation</option>
                <option value="essay">📄 Essay</option>
                <option value="research">🔬 Research Assignment</option>
                <option value="lab">🧪 Lab Practical</option>
                <option value="discussion">💬 Class Discussion</option>
              </select>
            </div>

            {/* Max points are local; official report weighting comes from the central scheme. */}
            <div>
              <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Max Points</label>
              <input type="number" min="1" max="1000" value={form.max_points}
                onChange={e => {
                  smartDefaults.current.maxPointsEdited = true;
                  setForm(f => ({ ...f, max_points: e.target.value }));
                }}
                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 transition-colors" />
            </div>

            {/* Due Date */}
            <div>
              <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">
                <span className="flex items-center gap-1"><CalendarIcon className="w-3.5 h-3.5" /> Due Date</span>
              </label>
              <input type="datetime-local" value={form.due_date}
                onChange={e => {
                  smartDefaults.current.dueDateEdited = true;
                  setForm(f => ({ ...f, due_date: e.target.value }));
                }}
                className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-amber-500 transition-colors" />
            </div>
          </div>

          {/* Live Grading System Alignment Strip */}
          {(() => {
            const alignment = assignmentGradingAlignment(form.assignment_type);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-xs">
                <span className="font-bold text-foreground">
                  Report Card Bucket: <span className="text-primary">{alignment.reportBucketLabel}</span>
                </span>
                <span className="text-muted-foreground">
                  {alignment.parentNote} · Suggested max {alignment.maxPoints} pts
                </span>
              </div>
            );
          })()}

          {/* Multi-step submission toggle — lets students attach multiple work snapshots */}
          <label className="flex items-start gap-3 p-4 bg-card shadow-sm border border-border rounded-xl cursor-pointer hover:border-amber-500/40 transition-colors">
            <input type="checkbox" checked={form.multi_step}
              onChange={e => {
                smartDefaults.current.multiStepEdited = true;
                setForm(f => ({ ...f, multi_step: e.target.checked }));
              }}
              className="mt-0.5 w-5 h-5 rounded border-border text-amber-600 dark:text-amber-400 focus:ring-amber-500 cursor-pointer" />
            <div>
              <p className="text-sm font-bold text-foreground">Multi-step submission</p>
              <p className="text-xs text-muted-foreground mt-0.5">Let students attach multiple work snapshots (with captions) to capture each stage of their progress, not just one final file.</p>
            </div>
          </label>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Description</label>
            <textarea rows={3} value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Brief overview of the assignment…"
              className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />
          </div>

          {/* Instructions */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-1.5">Instructions</label>
            <textarea rows={4} value={form.instructions}
              onChange={e => setForm(f => ({ ...f, instructions: e.target.value }))}
              placeholder="Step-by-step instructions for students…"
              className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />
          </div>

          {/* ── Project Metadata (shown when assignment type = project) ── */}
          {form.assignment_type === 'project' && (
            <div className="border border-amber-500/20 bg-amber-500/5 p-6 space-y-6">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest">🛠 Project Configuration</span>
              </div>

              {/* Deliverables */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Deliverables (what students must submit)</label>
                  <button type="button"
                    onClick={() => setProjectMeta(p => ({ ...p, deliverables: [...p.deliverables, ''] }))}
                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors">
                    + Add
                  </button>
                </div>
                <div className="space-y-2">
                  {projectMeta.deliverables.map((d, di) => (
                    <div key={di} className="flex gap-2">
                      <span className="mt-2.5 text-xs text-muted-foreground font-bold w-5 text-right flex-shrink-0">{di + 1}.</span>
                      <input type="text" value={d}
                        onChange={e => setProjectMeta(p => ({ ...p, deliverables: p.deliverables.map((x, i) => i === di ? e.target.value : x) }))}
                        placeholder={`e.g. Working Python script with comments`}
                        className="flex-1 px-3 py-2 bg-card border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                      {projectMeta.deliverables.length > 1 && (
                        <button type="button"
                          onClick={() => setProjectMeta(p => ({ ...p, deliverables: p.deliverables.filter((_, i) => i !== di) }))}
                          className="px-2 py-2 text-rose-600/60 dark:text-rose-400/60 hover:text-rose-600 dark:hover:text-rose-400 transition-colors text-xs font-bold">✕</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Rubric */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Grading Rubric (optional)</label>
                  <button type="button"
                    onClick={() => setProjectMeta(p => ({ ...p, rubric: [...p.rubric, { criterion: '', description: '', maxPoints: 10 }] }))}
                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors">
                    + Add Criterion
                  </button>
                </div>
                {projectMeta.rubric.length === 0 && (
                  <p className="text-xs text-muted-foreground italic">No rubric added. Students will be graded by total score only.</p>
                )}
                <div className="space-y-2">
                  {projectMeta.rubric.map((r, ri) => (
                    <div key={ri} className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_80px_32px] gap-2 items-start">
                      <input type="text" value={r.criterion}
                        onChange={e => setProjectMeta(p => ({ ...p, rubric: p.rubric.map((x, i) => i === ri ? { ...x, criterion: e.target.value } : x) }))}
                        placeholder="Criterion (e.g. Code Quality)"
                        className="px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                      <input type="text" value={r.description}
                        onChange={e => setProjectMeta(p => ({ ...p, rubric: p.rubric.map((x, i) => i === ri ? { ...x, description: e.target.value } : x) }))}
                        placeholder="Description (e.g. Code is clean, commented, and follows best practices)"
                        className="px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors" />
                      <input type="number" min="1" max="100" value={r.maxPoints}
                        onChange={e => setProjectMeta(p => ({ ...p, rubric: p.rubric.map((x, i) => i === ri ? { ...x, maxPoints: parseInt(e.target.value) || 10 } : x) }))}
                        className="px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-amber-500 transition-colors text-center" />
                      <button type="button"
                        onClick={() => setProjectMeta(p => ({ ...p, rubric: p.rubric.filter((_, i) => i !== ri) }))}
                        className="px-2 py-2 text-rose-600/60 dark:text-rose-400/60 hover:text-rose-600 dark:hover:text-rose-400 transition-colors text-xs font-bold">✕</button>
                    </div>
                  ))}
                </div>
                {projectMeta.rubric.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-2">
                    Total rubric points: <span className="text-amber-600 dark:text-amber-400 font-bold">{projectMeta.rubric.reduce((a, r) => a + r.maxPoints, 0)}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ── Question Canvas ── */}
          <div className="space-y-4 pt-4 border-t border-border">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <AcademicCapIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Questions ({questions.length})
                </h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">Optional: Add questions for an interactive homework experience</p>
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
                    onChange={e => updateQuestion(qi, { question_text: e.target.value })}
                    placeholder="Enter question text…"
                    className="w-full px-4 py-3 bg-card shadow-sm border border-border rounded-xl text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 transition-colors resize-none" />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Type</label>
                      <select value={q.question_type}
                        onChange={e => updateQuestion(qi, { question_type: e.target.value, options: ['', '', '', ''], correct_answer: '' })}
                        className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground focus:outline-none cursor-pointer">
                        <option value="multiple_choice">Multiple Choice</option>
                        <option value="true_false">True / False</option>
                        <option value="fill_blank">Fill in Blank</option>
                        <option value="essay">Essay / Free Text</option>
                        <option value="coding_blocks">Visual Logic Block</option>
                        <option value="block_sequence">🧩 Block Sequence</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Points</label>
                      <input type="number" min="1" value={q.points}
                        onChange={e => updateQuestion(qi, { points: parseInt(e.target.value) || 1 })}
                        className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground focus:outline-none" />
                    </div>
                    {(q.question_type === 'fill_blank' || q.question_type === 'essay') && (
                      <div className="sm:col-span-1">
                        <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Correct Answer / Reference</label>
                        <input type="text" value={q.correct_answer}
                          onChange={e => updateQuestion(qi, { correct_answer: e.target.value })}
                          placeholder={q.question_type === 'fill_blank' ? "Exact answer..." : "Grading guide..."}
                          className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                      </div>
                    )}

                    {q.question_type === 'coding_blocks' && (
                      <div className="sm:col-span-1">
                         <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Correct Blocks (ordered, comma separated)</label>
                         <input type="text" value={q.correct_answer}
                            onChange={e => updateQuestion(qi, { correct_answer: e.target.value })}
                            placeholder="e.g. Green Flag, 10"
                            className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                      </div>
                    )}
                  </div>

                  {q.question_type === 'coding_blocks' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Logic Sentence ([BLANK] = placeholder)</label>
                          <input type="text" value={q.metadata?.logic_sentence}
                             onChange={e => updateQuestion(qi, { metadata: { ...q.metadata, logic_sentence: e.target.value } })}
                             placeholder="e.g. When [BLANK] clicked, move [BLANK] steps"
                             className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Draggable Options (comma separated)</label>
                          <input type="text" value={q.metadata?.logic_blocks?.join(', ')}
                            onChange={e => updateQuestion(qi, { metadata: { ...q.metadata, logic_blocks: e.target.value.split(',').map(s=>s.trim()) } })}
                            placeholder="e.g. Green Flag, 10, Space Key"
                            className="w-full px-3 py-2 bg-card shadow-sm border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                        </div>
                    </div>
                  )}

                  {q.question_type === 'block_sequence' && (
                    <div className="space-y-3 sm:col-span-3">
                      <div>
                        <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Available Blocks (one per line — first group are correct answer in order)</label>
                        <textarea rows={4}
                          value={(q.metadata?.blocks ?? []).join('\n')}
                          onChange={e => {
                            const blocks = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
                            updateQuestion(qi, { metadata: { ...q.metadata, blocks } });
                          }}
                          placeholder={"When green flag clicked\nmove 10 steps\nturn 90 degrees\nplay sound Pop (distractor)"}
                          className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-amber-500 resize-none" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Correct Sequence (comma-separated, in order)</label>
                        <input type="text" value={q.correct_answer}
                          onChange={e => updateQuestion(qi, { correct_answer: e.target.value })}
                          placeholder="When green flag clicked, move 10 steps, turn 90 degrees"
                          className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                      </div>
                    </div>
                  )}

                  {q.question_type === 'true_false' && (
                    <div className="flex gap-4 pt-2">
                      {['True', 'False'].map(opt => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updateQuestion(qi, { correct_answer: opt })}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl border font-bold transition-all ${q.correct_answer === opt ? 'bg-amber-600 border-amber-500 text-foreground' : 'bg-card shadow-sm border-border text-muted-foreground hover:bg-muted'}`}
                        >
                          {q.correct_answer === opt && <CheckIcon className="w-4 h-4" />}
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}

                  {q.question_type === 'multiple_choice' && (
                    <div className="space-y-3">
                      <label className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Options (Select correct one)</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, oi) => (
                          <div key={oi} className={`flex items-center gap-2 p-1 rounded-xl border transition-all ${q.correct_answer === opt && opt !== '' ? 'bg-amber-500/10 border-amber-500/50' : 'bg-card shadow-sm border-border'}`}>
                            <button
                              type="button"
                              onClick={() => updateQuestion(qi, { correct_answer: opt })}
                              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${q.correct_answer === opt && opt !== '' ? 'bg-amber-500 border-amber-500 text-foreground' : 'border-border hover:border-amber-500/50'}`}
                            >
                              {q.correct_answer === opt && opt !== '' && <CheckIcon className="w-3 h-3 font-black" />}
                            </button>
                            <input type="text" value={opt}
                              onChange={e => {
                                const newVal = e.target.value;
                                const isCorrect = q.correct_answer === opt;
                                updateOption(qi, oi, newVal);
                                if (isCorrect) updateQuestion(qi, { correct_answer: newVal });
                              }}
                              placeholder={`Option ${String.fromCharCode(65 + oi)}`}
                              className="flex-1 bg-transparent border-none px-1 py-1 text-xs text-foreground placeholder-muted-foreground focus:outline-none" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <Link href="/dashboard/assignments"
              className="px-5 py-2.5 bg-card shadow-sm hover:bg-muted text-muted-foreground text-sm font-bold rounded-xl transition-colors">
              Cancel
            </Link>
            <button type="submit" disabled={saving}
              className="flex items-center gap-2 px-6 py-2.5 bg-amber-600 hover:bg-amber-500 text-foreground text-sm font-bold rounded-xl transition-all disabled:opacity-50 shadow-lg shadow-amber-900/20">
              {saving ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CheckIcon className="w-4 h-4" />}
              {saving ? 'Saving…' : planContextId ? 'Save to Plan' : 'Create Assignment'}
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
