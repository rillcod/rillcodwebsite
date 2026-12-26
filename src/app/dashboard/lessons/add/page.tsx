// @refresh reset
"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/contexts/auth-context";
import { createClient } from "@/lib/supabase/client";
import { normalizeLessonType } from "@/lib/lessons/lesson-type";
import { extractPdfText } from "@/lib/pdf/extract-text";
import {
  peekStashedCurriculumLessonPlan,
  clearStashedCurriculumLessonPlan,
  type CurriculumWeekPlanSlice,
} from "@/lib/curriculum/add-lesson-from-curriculum";
import {
  ArrowLeft,
  BookOpen,
  Sparkles,
  Save,
  Layout,
  Settings2,
  Loader2,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Hammer,
  Zap,
  RefreshCw,
  Eye,
} from "lucide-react";
import CanvaEditor from "@/features/lessons/components/CanvaEditor";
import LessonPreviewModal from "@/features/lessons/components/LessonPreviewModal";
import { MOBILE_STICKY_ACTIONS_BOTTOM } from "@/components/mobile/mobile-styles";
import { AnimatePresence } from "framer-motion";
import { consumeJsonSSE } from "@/lib/http/json-sse";
import { lessonForWriter, type LessonStory } from "@/lib/lessons/lesson-writing";
import { buildClassTeachingHref } from "@/lib/curriculum/href";

function parseLessonPlanFromQuery(
  raw: string | null
): CurriculumWeekPlanSlice | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CurriculumWeekPlanSlice;
  } catch {
    try {
      return JSON.parse(decodeURIComponent(raw)) as CurriculumWeekPlanSlice;
    } catch {
      return null;
    }
  }
}

const YOUNG_LEARNER_GRADES = [
  "KG",
  "Basic 1",
  "Basic 2",
  "Basic 3",
  "Basic 4",
  "Basic 5",
  "Basic 6",
  "Basic 1–Basic 3",
  "Basic 4–Basic 6",
  "Basic 1–Basic 6",
  "KG–Basic 3",
];

function AddLessonPageContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const preProgramId = sp.get("program_id");
  const preCourseId = sp.get("course_id");
  const isMinimal = sp.get("minimal") === "true";

  // Curriculum context from query params
  const curriculumSource = sp.get("source") === "curriculum";
  const curriculumId = sp.get("curriculum_id");
  const curriculumTerm = sp.get("term");
  const curriculumWeek = sp.get("week");
  const classSession = sp.get("session");
  const preTitle = sp.get("title");
  const preDescription = sp.get("description");
  const preDuration = sp.get("duration");
  const preLessonPlan = sp.get("lesson_plan");
  const lessonPlanKey = sp.get("lesson_plan_key");
  const flowOrigin = sp.get("flow_origin");
  const classIdFromUrl = sp.get("class_id");

  // Class plan → week → lesson handoff.
  const termPlanId = sp.get("lesson_plan_id");
  const preTopicFromWeek = sp.get("topic");
  const preSubjectFromWeek = sp.get("subject");
  const preWeekNotes = sp.get("lesson_notes");
  const preWeekDescription = sp.get("description");

  const curriculumPlanAppliedRef = useRef<string | null>(null);

  const [programs, setPrograms] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // AI generation state
  const [aiOpen, setAiOpen] = useState(true);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiGeneratingNotes, setAiGeneratingNotes] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiTopic, setAiTopic] = useState("");
  const [aiGrade, setAiGrade] = useState("JSS1–SS3");
  const [aiSubject, setAiSubject] = useState("");
  const [lastModel, setLastModel] = useState<string | null>(null);
  /** Who the lesson is about. Kept with the lesson so the project, cards and next lessons know. */
  const [story, setStory] = useState<LessonStory | null>(null);
  const [aiMode, setAiMode] = useState<"academic" | "project" | "interactive">(
    "academic"
  );
  const [aiObjectives, setAiObjectives] = useState<string[]>([]);
  const [sourceText, setSourceText] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractMsg, setExtractMsg] = useState("");
  const [showLessonPreview, setShowLessonPreview] = useState(false);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [editorStep, setEditorStep] = useState<
    "setup" | "generate" | "design" | "review"
  >(termPlanId ? "generate" : "setup");

  const isYoungLearner = YOUNG_LEARNER_GRADES.some(
    (g) => aiGrade === g || aiGrade.startsWith(g)
  );

  const [form, setForm] = useState({
    title: "",
    description: "",
    lesson_notes: "",
    course_id: "",
    lesson_type: "hands-on",
    duration_minutes: "60",
    video_url: "",
    // Class-plan lessons join the same review/release gate as their slides,
    // cards and tasks.
    status: "draft",
    content_layout: [] as any[],
  });

  // Initialize form from curriculum / syllabus deep links
  useEffect(() => {
    if (!curriculumSource || !preTitle) return;

    setForm((prev) => ({
      ...prev,
      title: preTitle,
      description: preDescription || prev.description,
      duration_minutes: preDuration || prev.duration_minutes,
    }));

    const applyPlan = (planData: CurriculumWeekPlanSlice) => {
      if (planData.objectives?.length) setAiObjectives(planData.objectives);
      if (
        planData.teacher_activities ||
        planData.student_activities ||
        planData.classwork ||
        planData.resources?.length
      ) {
        const layoutBlocks: any[] = [];
        if (planData.objectives?.length) {
          layoutBlocks.push({
            type: "objectives",
            title: "Learning Objectives",
            items: planData.objectives,
          });
        }
        if (planData.teacher_activities?.length) {
          planData.teacher_activities.forEach((activity: string, i: number) => {
            layoutBlocks.push({
              type: "activity",
              title: `Teacher Activity ${i + 1}`,
              instructions: activity,
            });
          });
        }
        if (planData.student_activities?.length) {
          planData.student_activities.forEach((activity: string, i: number) => {
            layoutBlocks.push({
              type: "activity",
              title: `Student Activity ${i + 1}`,
              instructions: activity,
            });
          });
        }
        if (planData.classwork) {
          layoutBlocks.push({
            type: "assignment-block",
            title:
              (planData.classwork as { title?: string }).title || "Classwork",
            instructions: (planData.classwork as { instructions?: string })
              .instructions,
          });
        }
        if (planData.resources?.length) {
          layoutBlocks.push({
            type: "resources",
            title: "Resources",
            items: planData.resources,
          });
        }
        setForm((prev) => ({ ...prev, content_layout: layoutBlocks }));
      }
    };

    if (lessonPlanKey && curriculumPlanAppliedRef.current !== lessonPlanKey) {
      const stashed = peekStashedCurriculumLessonPlan(lessonPlanKey);
      if (stashed) {
        applyPlan(stashed);
        curriculumPlanAppliedRef.current = lessonPlanKey;
        return;
      }
    }

    if (preLessonPlan) {
      const planData = parseLessonPlanFromQuery(preLessonPlan);
      if (planData) applyPlan(planData);
    }
  }, [
    curriculumSource,
    preTitle,
    preDescription,
    preDuration,
    preLessonPlan,
    lessonPlanKey,
  ]);

  // Step 2 → Step 3 handoff defaults from term-plan week context
  useEffect(() => {
    if (!termPlanId) return;
    if (preTitle) setForm((prev) => ({ ...prev, title: preTitle }));
    if (preWeekDescription)
      setForm((prev) => ({
        ...prev,
        description: prev.description || preWeekDescription,
      }));
    if (preWeekNotes)
      setForm((prev) => ({
        ...prev,
        lesson_notes: prev.lesson_notes || preWeekNotes,
      }));
    if (preTopicFromWeek) setAiTopic((prev) => prev || preTopicFromWeek);
    if (preSubjectFromWeek) setAiSubject((prev) => prev || preSubjectFromWeek);
  }, [
    termPlanId,
    preTitle,
    preWeekDescription,
    preWeekNotes,
    preTopicFromWeek,
    preSubjectFromWeek,
  ]);

  useEffect(() => {
    if (authLoading || !profile) return;
    const fetchData = async () => {
      const db = createClient();
      const { data: progData } = await db
        .from("programs")
        .select("id, name")
        .eq("is_active", true)
        .order("name");
      setPrograms(progData ?? []);

      let query = db
        .from("courses")
        .select("id, title, program_id, school_id, programs(name)")
        .eq("is_active", true);
      if (profile?.school_id)
        query = query.or(`school_id.eq.${profile.school_id},school_id.is.null`);
      const { data } = await query.order("title");
      const courseList = data ?? [];
      setCourses(courseList);

      if (preCourseId) {
        const c = courseList.find((x: any) => x.id === preCourseId);
        if (c?.program_id) setSelectedProgramId(c.program_id);
        setForm((prev) => ({ ...prev, course_id: preCourseId }));
      } else if (preProgramId && courseList.length > 0) {
        setSelectedProgramId(preProgramId);
        const matching = courseList.find(
          (c: any) => c.program_id === preProgramId
        );
        if (matching) setForm((prev) => ({ ...prev, course_id: matching.id }));
      }
    };
    fetchData();
  }, [profile?.id, authLoading, preProgramId, preCourseId, profile?.school_id]);

  const handleCourseChange = (courseId: string) => {
    setForm((prev) => ({ ...prev, course_id: courseId }));
    if (courseId && !aiSubject) {
      const course = courses.find((c) => c.id === courseId);
      if (course?.title) setAiSubject(course.title);
      if (course?.title && !aiTopic) setAiTopic(course.title);
    }
  };

  const applyGeneratedLesson = (
    data: Record<string, any>,
    model: string | null | undefined,
    topicOverride?: string
  ) => {
    setLastModel(model ?? null);
    setStory(data.story ?? null);
    if (Array.isArray(data.objectives) && data.objectives.length > 0) {
      setAiObjectives(data.objectives);
    }
    setForm((prev) => ({
      ...prev,
      title: data.title ?? (topicOverride || prev.title),
      description: data.description ?? prev.description,
      lesson_notes: data.lesson_notes ?? prev.lesson_notes,
      content_layout:
        Array.isArray(data.content_layout) && data.content_layout.length > 0
          ? data.content_layout
          : prev.content_layout,
      video_url: data.video_url ?? prev.video_url,
      duration_minutes: data.duration_minutes
        ? String(data.duration_minutes)
        : prev.duration_minutes,
      lesson_type: normalizeLessonType(data.lesson_type, prev.lesson_type),
    }));
    setAiOpen(false);
    setShowLessonPreview(true);
    setEditorStep("design");
  };

  const handleAiGenerate = async (topicOverride?: string) => {
    const topicToUse = topicOverride || aiTopic;
    if (!topicToUse.trim()) {
      setAiError("Enter a topic first.");
      setAiOpen(true);
      return;
    }

    setAiGenerating(true);
    setAiError(null);
    setLastModel(null);
    setAiStatus("Starting…");
    try {
      const selectedCourse = courses.find((c) => c.id === form.course_id);
      const body = JSON.stringify({
        type: "lesson",
        topic: topicToUse,
        gradeLevel: aiGrade,
        subject: aiSubject || selectedCourse?.title || undefined,
        durationMinutes: form.duration_minutes
          ? parseInt(form.duration_minutes)
          : 60,
        contentType: form.lesson_type,
        lessonMode: aiMode,
        courseName: selectedCourse?.title || undefined,
        programName: (selectedCourse as any)?.programs?.name || undefined,
        ...(sourceText ? { sourceMaterial: sourceText } : {}),
      });

      const res = await fetch("/api/ai/generate?stream=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Generation failed");
      }

      const contentType = res.headers.get("Content-Type") ?? "";

      if (contentType.includes("text/event-stream") && res.body) {
        let streamCompleted = false;
        await consumeJsonSSE<any>(res, (event) => {
          if (event.status) {
            setAiStatus(String(event.status));
          } else if (event.error) {
            throw new Error(String(event.error));
          } else if (event.done && event.data) {
            applyGeneratedLesson(event.data, event.model, topicOverride);
            streamCompleted = true;
          }
        });
        // The stream ended without a complete result — the function was likely cut
        // off (timeout). Surface a clear error + retry instead of a hasty "success".
        if (!streamCompleted) {
          throw new Error(
            "Generation was cut short before finishing — please try again."
          );
        }
      } else {
        const payload = await res.json();
        applyGeneratedLesson(payload.data, payload.model, topicOverride);
      }
    } catch (e: any) {
      setAiError(e.message ?? "Failed to generate lesson");
      setAiOpen(true);
    } finally {
      setAiGenerating(false);
      setAiStatus(null);
    }
  };

  const handleGenerateNotesOnly = async () => {
    const topicToUse = form.title || aiTopic;
    if (!topicToUse.trim()) {
      setAiError("Enter a lesson title or topic first.");
      setAiOpen(true);
      return;
    }

    setAiGeneratingNotes(true);
    setAiError(null);
    try {
      const selectedCourse = courses.find((c) => c.id === form.course_id);
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "lesson-notes",
          topic: topicToUse,
          gradeLevel: aiGrade,
          subject: aiSubject || selectedCourse?.title || undefined,
          durationMinutes: form.duration_minutes
            ? parseInt(form.duration_minutes)
            : 60,
          courseName: selectedCourse?.title || undefined,
          programName: (selectedCourse as any)?.programs?.name || undefined,
          lessonMode: aiMode,
          contentType: form.lesson_type,
          lessonSummary: lessonForWriter({ ...form, lesson_notes: "", metadata: { story } }) || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "Generation failed");
      const notes = payload.data?.lesson_notes;
      if (notes) setForm((prev) => ({ ...prev, lesson_notes: notes }));
    } catch (e: any) {
      setAiError(e.message ?? "Failed to generate notes");
    } finally {
      setAiGeneratingNotes(false);
    }
  };

  const handleMagicTitle = () => {
    if (!form.course_id) {
      setError("Select a course first");
      return;
    }
    const course = courses.find((c) => c.id === form.course_id);
    if (course?.title) {
      setAiTopic(course.title);
      setAiSubject(course.title);
    }
    setAiOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.course_id) {
      setError("Title and course are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const aiMeta = {
        ai_lesson_mode: aiMode,
        ai_grade_level: aiGrade,
        ...(lastModel ? { last_ai_model: lastModel } : {}),
        ...(story && { story }),
      };

      // Build metadata — single source of truth for all context signals
      let lessonMetadata: Record<string, unknown> = { ...aiMeta };
      if (curriculumSource && curriculumId && curriculumWeek) {
        lessonMetadata = {
          source: "curriculum",
          curriculum_id: curriculumId,
          term: curriculumTerm ? parseInt(curriculumTerm, 10) : null,
          week: parseInt(curriculumWeek, 10),
          ...(flowOrigin ? { flow_origin: flowOrigin } : {}),
           // Class, plan, week and session are persisted in their real columns;
           // metadata is reserved for generation lineage and authoring notes.
          ...aiMeta,
        };
      } else if (termPlanId) {
        lessonMetadata = {
          ...(curriculumWeek ? { week: parseInt(curriculumWeek, 10) } : {}),
          ...(flowOrigin ? { flow_origin: flowOrigin } : {}),
          ...aiMeta,
        };
       }

      const payload: any = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        lesson_notes: form.lesson_notes.trim() || null,
        course_id: form.course_id,
        lesson_type: normalizeLessonType(form.lesson_type, "lesson"),
        // A plan-linked lesson belongs to the complete teaching package and
        // must pass the same review/release gate as its slides and activities.
         status: "draft",
        video_url: form.video_url.trim() || null,
        content_layout: form.content_layout,
        metadata: lessonMetadata,
        teaching_guide: {
          objectives: aiObjectives,
          activities: form.content_layout
            .filter((block: any) => block.type === "activity")
            .map((block: any) => `${block.title || "Activity"}: ${block.instructions || ""}`.trim())
            .filter(Boolean),
          assessment_methods: form.content_layout
            .filter((block: any) => block.type === "quiz")
            .map((block: any) => block.question || block.title || "")
            .filter(Boolean),
        },
        ...(termPlanId ? { lesson_plan_id: termPlanId } : {}),
        ...(curriculumWeek
          ? { curriculum_week_number: parseInt(curriculumWeek, 10) }
          : {}),
        ...(classSession
          ? { session_number: Math.max(1, parseInt(classSession, 10) || 1) }
          : {}),
        created_by: profile?.id || "",
        ...(form.duration_minutes
          ? { duration_minutes: parseInt(form.duration_minutes) }
          : {}),
      };

      const res = await fetch("/api/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Failed to create lesson");
      }
      const { data } = await res.json();

      // Auto-create assignments from assignment-block content blocks
      if (data?.id && form.content_layout.length > 0) {
        const assignmentBlocks = form.content_layout.filter(
          (b: any) => b.type === "assignment-block" && b.title?.trim()
        );
        for (const block of assignmentBlocks) {
          await fetch("/api/assignments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: block.title,
              instructions: [
                block.instructions,
                block.deliverables?.length
                  ? `\n\nDeliverables:\n${block.deliverables
                      .map((d: string, i: number) => `${i + 1}. ${d}`)
                      .join("\n")}`
                  : "",
              ]
                .filter(Boolean)
                .join(""),
              course_id: form.course_id,
              lesson_id: data.id,
              assignment_type: "homework",
              max_points: 100,
              is_active: !termPlanId,
              ...(termPlanId ? { lesson_plan_id: termPlanId } : {}),
              ...(classIdFromUrl ? { class_id: classIdFromUrl } : {}),
              ...(curriculumWeek
                ? { curriculum_week_number: parseInt(curriculumWeek, 10) }
                : {}),
              ...(classSession
                ? { session_number: Math.max(1, parseInt(classSession, 10) || 1) }
                : {}),
            }),
          });
        }
      }

      if (lessonPlanKey) clearStashedCurriculumLessonPlan(lessonPlanKey);

      // Return to the class workflow whenever that context is available.
      if (flowOrigin === "class-teaching" && classIdFromUrl) {
        router.push(
          `/dashboard/lessons/${data.id}?return_class_id=${encodeURIComponent(
            classIdFromUrl
          )}`
        );
      } else if (termPlanId) {
        router.push(`/dashboard/lesson-plans/${termPlanId}`);
      } else {
        router.push(`/dashboard/lessons/${data.id}`);
      }
    } catch (e: any) {
      setError(e.message ?? "Failed to create lesson");
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || profileLoading)
    return (
      <div className="min-h-screen bg-background flex items-center justify-center mobile-page-root">
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );

  if (!termPlanId) {
    const primaryHref = classIdFromUrl
      ? `/dashboard/classes/${classIdFromUrl}?operation=teaching${preCourseId ? `&course_id=${encodeURIComponent(preCourseId)}` : ""}`
      : "/dashboard/classes";
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-3xl items-center px-4 py-10 mobile-page-root">
        <section className="w-full overflow-hidden rounded-3xl border border-border bg-card shadow-xl">
          <div className="border-b border-border bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-6 sm:p-10">
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <BookOpen className="h-7 w-7" aria-hidden />
            </div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">One connected teaching flow</p>
            <h1 className="mt-2 text-2xl font-black text-foreground sm:text-4xl">Choose a class plan first</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
              Every lesson belongs to a class, course, week and release decision. Start from the class plan so student access, resources, assignments and progress stay connected automatically.
            </p>
          </div>
          <div className="grid gap-3 p-6 sm:grid-cols-3 sm:p-10">
            {[
              ["1", "Open a class"],
              ["2", "Choose or create its plan"],
              ["3", "Add the week’s lesson"],
            ].map(([number, label]) => (
              <div key={number} className="flex items-center gap-3 rounded-2xl border border-border bg-muted/30 p-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-black text-primary">{number}</span>
                <span className="text-sm font-bold text-foreground">{label}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3 border-t border-border p-6 sm:flex-row sm:justify-end sm:p-8">
            <Link href="/dashboard/lesson-plans" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-5 text-sm font-bold text-foreground hover:bg-muted">
              View class plans
            </Link>
            <Link href={primaryHref} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90">
              Continue from classes
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const currentCourse = courses.find((c: any) => c.id === form.course_id);
  const classPlanHref = classIdFromUrl
    ? buildClassTeachingHref({
        classId: classIdFromUrl,
        courseId: form.course_id || preCourseId,
      })
    : `/dashboard/lesson-plans/${termPlanId}?view=advanced`;
  const courseSelectDisabled =
    !!selectedProgramId &&
    courses.filter((c: any) => c.program_id === selectedProgramId).length === 0;

  return (
    <div className={`space-y-6 ${MOBILE_STICKY_ACTIONS_BOTTOM}`}>
      {/* Back link */}
      {!isMinimal && (
        <Link
          href={classPlanHref}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden />
          Back to class plan
        </Link>
      )}

      {/* Page title */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <BookOpen className="w-5 h-5 text-primary" />
          <span className="text-xs font-bold text-primary uppercase tracking-widest">
            Class plan · Lesson guide
          </span>
        </div>
        <h1 className="text-3xl font-extrabold text-foreground">
          {curriculumWeek ? `Add the lesson for Week ${curriculumWeek}` : "Add a lesson guide"}
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Write it yourself or let the assistant prepare a draft for your review.
        </p>
      </div>

      {error && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-600 dark:text-rose-400 text-sm font-medium">
          {error}
        </div>
      )}

      {/* Context banners — shown one at a time based on origin */}
      {termPlanId && !curriculumSource && (
        <div className="p-4 bg-primary/10 border border-primary/20 rounded-xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="w-10 h-10 bg-primary/20 flex items-center justify-center rounded-xl border border-primary/30 shrink-0">
              <BookOpen className="w-5 h-5 text-primary" aria-hidden />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-primary uppercase tracking-widest">
                Lesson guide{curriculumWeek ? ` · Week ${curriculumWeek}` : ""}{classSession ? ` · Session ${classSession}` : ""}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                This saves the lesson only. Slides, practice cards, assignment and project stay together in the same teaching package.
              </p>
            </div>
            <Link
              href={classPlanHref}
              className="self-start sm:self-center px-3 py-2 sm:py-1.5 bg-primary/20 text-primary text-xs font-bold uppercase tracking-widest rounded-lg border border-primary/30 whitespace-nowrap hover:bg-primary/30 transition-colors"
            >
              Return to class plan →
            </Link>
          </div>
        </div>
      )}

      {curriculumSource && curriculumId && curriculumWeek && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="w-10 h-10 bg-emerald-500/20 flex items-center justify-center rounded-xl border border-emerald-500/30 shrink-0">
              <BookOpen
                className="w-5 h-5 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                {flowOrigin === "generate-tab"
                  ? "From Generate (syllabus)"
                  : "Creating from curriculum"}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Week {curriculumWeek}
                {curriculumTerm ? ` · Term ${curriculumTerm}` : ""}
                {classIdFromUrl ? " · Class linked" : ""}
              </p>
            </div>
            <span className="self-start sm:self-center px-3 py-1.5 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold uppercase tracking-widest rounded-lg border border-emerald-500/30 whitespace-nowrap">
              Curriculum sync
            </span>
          </div>
        </div>
      )}

      {/* One focused job at a time on both phone and desktop. */}
      <nav
        aria-label="Lesson creation steps"
        className="sticky top-0 z-20 -mx-4 border-y border-border bg-background/95 px-4 py-2 backdrop-blur-xl sm:mx-0 sm:rounded-2xl sm:border"
      >
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              ["setup", "1", "Setup"],
              ["generate", "2", "Generate"],
              ["design", "3", "Design"],
              ["review", "4", "Review"],
            ] as const
          ).map(([step, number, label]) => {
            const active = editorStep === step;
            return (
              <button
                key={step}
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => setEditorStep(step)}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition-colors sm:flex-row sm:gap-2 ${
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-transparent bg-muted/50 text-muted-foreground hover:border-border hover:text-foreground"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${
                    active ? "bg-white/20" : "bg-background"
                  }`}
                >
                  {number}
                </span>
                <span className="mt-1 truncate text-[9px] font-black uppercase tracking-wide sm:mt-0 sm:text-[10px]">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* AI Generate Panel */}
      {editorStep === "generate" && (
      <div className="bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/20 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setAiOpen((o) => !o)}
          className="w-full flex items-center justify-between px-5 py-4 text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center border border-primary/30">
              <Sparkles className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-sm font-black text-foreground uppercase tracking-widest">
                AI Lesson Assistant
              </p>
              <p className="text-[10px] text-muted-foreground uppercase font-black tracking-tight">
                {lastModel ? (
                  <span>
                    Guide:{" "}
                    <span className="text-primary">
                      {lastModel.split("/").pop()}
                    </span>
                  </span>
                ) : (
                  "Academic · Project · Interactive modes"
                )}
              </p>
            </div>
          </div>
          {aiOpen ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {aiOpen && (
          <div className="px-5 pb-5 space-y-4 border-t border-primary/20">
            {aiError && (
              <div className="flex items-start gap-2 mt-4 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                <span className="flex-shrink-0">⚠</span> {aiError}
              </div>
            )}

            {/* Lesson Mode Selector */}
            <div className="pt-4 space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Lesson Mode
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    {
                      id: "academic",
                      label: "Academic",
                      Icon: GraduationCap,
                      desc: "Deep theory, notes & curriculum",
                      activeClass: "border-primary bg-primary/10",
                      textClass: "text-primary",
                    },
                    {
                      id: "project",
                      label: "Project",
                      Icon: Hammer,
                      desc: "Builds, labs & capstone missions",
                      activeClass: "border-emerald-500 bg-emerald-500/10",
                      textClass: "text-emerald-600 dark:text-emerald-400",
                    },
                    {
                      id: "interactive",
                      label: "Interactive",
                      Icon: Zap,
                      desc: "Quizzes, visualizers & animations",
                      activeClass: "border-cyan-500 bg-cyan-500/10",
                      textClass: "text-cyan-600 dark:text-cyan-400",
                    },
                  ] as const
                ).map(({ id, label, Icon, desc, activeClass, textClass }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAiMode(id)}
                    className={`flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left transition-all ${
                      aiMode === id
                        ? activeClass
                        : "border-border bg-card hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          aiMode === id ? textClass : "text-muted-foreground"
                        }`}
                      />
                      <span
                        className={`text-[10px] font-black uppercase tracking-widest ${
                          aiMode === id ? textClass : "text-muted-foreground"
                        }`}
                      >
                        {label}
                      </span>
                    </div>
                    <span className="text-[9px] text-muted-foreground leading-tight">
                      {desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1 md:col-span-3">
                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Lesson Topic *
                </label>
                <input
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAiGenerate();
                    }
                  }}
                  placeholder="e.g. Introduction to Python loops"
                  className="w-full bg-card border border-border rounded-xl px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Grade Level
                  </label>
                  {YOUNG_LEARNER_GRADES.some(
                    (g) => aiGrade.startsWith(g) || aiGrade === g
                  ) && (
                    <span className="flex items-center gap-1 px-2 py-0.5 bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[9px] font-black uppercase tracking-widest rounded-lg">
                      🧩 Block Visual Mode
                    </span>
                  )}
                </div>
                <select
                  value={aiGrade}
                  onChange={(e) => setAiGrade(e.target.value)}
                  className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                >
                  <optgroup label="Early Years">
                    {["KG", "KG–Basic 3"].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Primary">
                    {[
                      "Basic 1",
                      "Basic 2",
                      "Basic 3",
                      "Basic 1–Basic 3",
                      "Basic 4",
                      "Basic 5",
                      "Basic 6",
                      "Basic 4–Basic 6",
                      "Basic 1–Basic 6",
                    ].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Junior Secondary">
                    {["JSS1", "JSS2", "JSS3", "JSS1–JSS3"].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Senior Secondary">
                    {["SS1", "SS2", "SS3", "SS1–SS3"].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Mixed">
                    {["JSS1–SS3", "Basic 1–SS3"].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Subject
                </label>
                <input
                  value={aiSubject}
                  onChange={(e) => setAiSubject(e.target.value)}
                  placeholder="e.g. Python Programming"
                  className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Base on a PDF (optional)
                </label>
                {sourceName ? (
                  <div className="flex items-center gap-2 px-3 py-2.5 bg-violet-500/10 border border-violet-500/25 rounded-xl">
                    <span className="text-sm">📄</span>
                    <span className="text-xs text-violet-700 dark:text-violet-300 font-bold truncate flex-1">
                      {sourceName}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceText("");
                        setSourceName("");
                      }}
                      className="text-[10px] font-black uppercase text-muted-foreground hover:text-foreground"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 border-2 border-dashed rounded-xl cursor-pointer transition-all ${
                      extractingPdf
                        ? "border-violet-500/30 bg-violet-500/5"
                        : "border-border hover:border-violet-500/40"
                    }`}
                  >
                    <span className="text-sm">📄</span>
                    <span className="text-xs font-bold text-muted-foreground">
                      {extractingPdf
                        ? extractMsg || "Reading PDF…"
                        : "Upload PDF to build from"}
                    </span>
                    <input
                      type="file"
                      className="hidden"
                      accept="application/pdf"
                      disabled={extractingPdf}
                      onChange={async (e) => {
                        const input = e.currentTarget;
                        const file = input.files?.[0] ?? null;
                        input.value = "";
                        if (!file) return;
                        setExtractingPdf(true);
                        setAiError(null);
                        setExtractMsg("Reading PDF…");
                        try {
                          const t = await extractPdfText(
                            file,
                            8000,
                            setExtractMsg
                          );
                          if (t) {
                            setSourceText(t);
                            setSourceName(file.name);
                          } else
                            setAiError(
                              "Could not read text from that PDF (is it scanned images?)."
                            );
                        } catch {
                          setAiError("Could not read that PDF.");
                        } finally {
                          setExtractingPdf(false);
                        }
                      }}
                    />
                  </label>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleAiGenerate()}
                disabled={aiGenerating || aiGeneratingNotes}
                className={`flex items-center justify-center gap-2 px-4 py-2.5 disabled:opacity-60 text-white font-black text-xs uppercase tracking-widest rounded-xl transition-all self-end ${
                  aiMode === "academic"
                    ? "bg-primary hover:bg-primary"
                    : aiMode === "project"
                    ? "bg-emerald-600 hover:bg-emerald-500"
                    : "bg-cyan-600 hover:bg-cyan-500"
                }`}
              >
                {aiGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {aiGenerating
                  ? aiStatus ?? "Generating..."
                  : `Build ${
                      aiMode.charAt(0).toUpperCase() + aiMode.slice(1)
                    } Lesson`}
              </button>
            </div>

            <div
              className={`p-3 rounded-xl border text-[10px] leading-relaxed space-y-1.5 ${
                aiMode === "academic"
                  ? "bg-primary/5 border-primary/15 text-violet-700/70 dark:text-violet-300/70"
                  : aiMode === "project"
                  ? "bg-emerald-500/5 border-emerald-500/15 text-emerald-700/70 dark:text-emerald-300/70"
                  : "bg-cyan-500/5 border-cyan-500/15 text-cyan-700/70 dark:text-cyan-300/70"
              }`}
            >
              <div>
                {aiMode === "academic" && (
                  <>
                    <span className="font-black uppercase">Academic:</span>{" "}
                    Bloom's-aligned objectives, 2000+ word study notes, concept
                    illustration cards, logic maps, and a comprehension quiz.
                  </>
                )}
                {aiMode === "project" && (
                  <>
                    <span className="font-black uppercase">Project:</span>{" "}
                    Builder's blueprint, guided warm-up labs, step-by-step
                    activity blocks, mini-task + capstone assignment-block, and
                    Scratch blocks for younger learners.
                  </>
                )}
                {aiMode === "interactive" && (
                  <>
                    <span className="font-black uppercase">Interactive:</span>{" "}
                    Quiz checkpoints, algorithm visualizers, motion-graphic
                    animations, D3 data charts, and gamified level-up sections.
                  </>
                )}
              </div>
              {isYoungLearner && (
                <div className="flex items-start gap-1.5 pt-1.5 border-t border-amber-500/20 text-amber-600/80 dark:text-amber-400/80">
                  <span className="text-amber-600 dark:text-amber-400 text-[11px] leading-none mt-px">
                    🧩
                  </span>
                  <span>
                    <span className="font-black text-amber-600 dark:text-amber-400">
                      Young Learner mode
                    </span>{" "}
                    — Scratch block steps, simple visual cards, emoji-friendly
                    labels, plain-language activity instructions. Technical code
                    blocks and abstract charts suppressed for KG–Basic 6.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      )}

      {/* AI Generated preview banner */}
      {(editorStep === "generate" || editorStep === "review") &&
        !aiOpen && !aiGenerating && form.title && (
        <div className="bg-gradient-to-br from-primary/15 to-fuchsia-500/10 border border-primary/30 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-start gap-3 flex-1 min-w-0">
            <div className="shrink-0 w-9 h-9 rounded-xl bg-primary/25 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-violet-700 dark:text-violet-300" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-black text-violet-700 dark:text-violet-300 uppercase tracking-widest">
                Lesson Generated
              </p>
              <p className="text-sm font-bold text-foreground mt-0.5 truncate">
                {form.title}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                Preview how this looks to students, then save or regenerate.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowLessonPreview(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-primary text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all min-h-[44px]"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              type="button"
              onClick={() => {
                setAiOpen(true);
                setShowLessonPreview(false);
              }}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-primary/30 hover:bg-primary/10 text-violet-700 dark:text-violet-300 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all min-h-[44px]"
            >
              <RefreshCw className="w-3 h-3" /> Regenerate
            </button>
          </div>
        </div>
      )}

      {/* Preview modal */}
      <AnimatePresence>
        {showLessonPreview && (
          <LessonPreviewModal
            key="lesson-preview"
            title={form.title}
            description={form.description}
            lessonType={form.lesson_type}
            durationMinutes={form.duration_minutes}
            grade={aiGrade}
            model={lastModel ?? undefined}
            objectives={aiObjectives}
            contentLayout={form.content_layout as any[]}
            lessonNotes={form.lesson_notes}
            onClose={() => setShowLessonPreview(false)}
            onRegenerate={() => {
              setAiOpen(true);
              setShowLessonPreview(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* Lesson Details */}
      {editorStep === "setup" && (
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3 pb-3 border-b border-border">
          <Settings2 className="w-4 h-4 text-primary" />
          <h2 className="text-xs font-black uppercase tracking-widest text-foreground">
            Lesson Details
          </h2>
          <span className="text-[10px] text-muted-foreground font-medium ml-1">
            — core settings &amp; study notes
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Lesson Title *
              </label>
              <button
                type="button"
                onClick={handleMagicTitle}
                className="text-[10px] font-black uppercase tracking-widest text-brand-red-600 hover:text-primary flex items-center gap-1 transition-colors"
              >
                <Sparkles className="w-3 h-3" /> Magic Suggest
              </button>
            </div>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Building your first App"
              className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none"
            />
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Programme
            </label>
            <select
              value={selectedProgramId}
              onChange={(e) => {
                const pid = e.target.value;
                setSelectedProgramId(pid);
                const cur = courses.find((c: any) => c.id === form.course_id);
                if (cur?.program_id !== pid)
                  setForm((prev) => ({ ...prev, course_id: "" }));
              }}
              className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none appearance-none cursor-pointer"
            >
              <option value="">All programmes</option>
              {programs.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Linked Course *
            </label>
            <select
              value={form.course_id}
              onChange={(e) => handleCourseChange(e.target.value)}
              disabled={courseSelectDisabled}
              className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none appearance-none cursor-pointer disabled:opacity-40"
            >
              <option value="">
                {selectedProgramId
                  ? "Select Course"
                  : "— pick a programme first —"}
              </option>
              {(selectedProgramId
                ? courses.filter((c: any) => c.program_id === selectedProgramId)
                : courses
              ).map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Visibility
            </label>
            {termPlanId ? (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
                <p className="text-sm font-bold text-foreground">Held for package review</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Save here, then release the complete week from the class teaching workspace. Students never receive only one unfinished part.
                </p>
              </div>
            ) : (
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none cursor-pointer"
              >
                <option value="draft">Draft — not visible to students yet</option>
                <option value="scheduled">
                  Scheduled — will go live automatically
                </option>
                <option value="active">Active — visible to students now</option>
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Lesson format
            </label>
            <select
              value={form.lesson_type}
              onChange={(e) =>
                setForm({ ...form, lesson_type: e.target.value })
              }
              className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none cursor-pointer"
            >
              <option value="lesson">Standard Lesson</option>
              <option value="hands-on">Hands-on Activity</option>
              <option value="video">Video Lesson</option>
              <option value="interactive">Interactive / Game-based</option>
              <option value="workshop">Workshop</option>
              <option value="coding">Coding Practice</option>
              <option value="reading">Reading / Text</option>
              <option value="quiz">Quick Quiz</option>
              <option value="article">Article</option>
              <option value="project">Project</option>
              <option value="lab">Lab / Experiment</option>
              <option value="live">Live Session</option>
              <option value="practice">Practice / Drill</option>
              <option value="robotics">Robotics</option>
              <option value="electronics">Electronics</option>
              <option value="ai">AI / Machine Learning</option>
            </select>
            <p className="text-[10px] text-muted-foreground">
              Choose the format that best describes how students will engage
              with this lesson
            </p>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Duration (min)
            </label>
            <input
              type="number"
              value={form.duration_minutes}
              onChange={(e) =>
                setForm({ ...form, duration_minutes: e.target.value })
              }
              className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Brief Description
          </label>
          <textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            rows={3}
            className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none resize-none"
          />
        </div>

        <div className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Student reading notes
              <span className="text-muted-foreground/60 normal-case font-normal text-[9px] ml-1">
                (optional — shown to students before class)
              </span>
            </label>
            <button
              type="button"
              onClick={handleGenerateNotesOnly}
              className="shrink-0 text-[9px] font-black text-primary uppercase tracking-widest inline-flex items-center gap-1 hover:text-primary transition-colors disabled:opacity-50 min-h-[44px] sm:min-h-0 px-1 -mx-1 touch-manipulation"
              disabled={aiGeneratingNotes || aiGenerating}
            >
              {aiGeneratingNotes ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" /> Writing...
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" /> Notes only (lighter)
                </>
              )}
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed">
            Type or paste the reading material for students, or click{" "}
            <strong className="text-foreground/90">Notes only</strong> to have
            AI write it without rebuilding the entire lesson.
          </p>
          <textarea
            value={form.lesson_notes}
            onChange={(e) => setForm({ ...form, lesson_notes: e.target.value })}
            placeholder="e.g. A loop repeats a set of instructions until a condition is met. In Python, you use 'for' and 'while' loops…"
            className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none resize-none"
            rows={6}
          />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Video URL (YouTube / Direct)
          </label>
          <input
            value={form.video_url}
            onChange={(e) => setForm({ ...form, video_url: e.target.value })}
            placeholder="https://youtube.com/..."
            className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary outline-none"
          />
        </div>
      </div>
      )}

      {/* Content Builder */}
      {editorStep === "design" && (
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-border">
          <Layout className="w-4 h-4 text-primary" />
          <h2 className="text-xs font-black uppercase tracking-widest text-foreground">
            Content Builder
          </h2>
          <span className="text-[10px] text-muted-foreground font-medium ml-1">
            — visual blocks, quizzes &amp; activities
          </span>
        </div>
        <CanvaEditor
          layout={form.content_layout}
          onChange={(l) => setForm({ ...form, content_layout: l })}
          lessonTitle={form.title}
        />
      </div>
      )}

      {editorStep === "review" && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                  Final review
                </p>
                <h2 className="mt-1 text-xl font-black text-foreground">
                  {form.title || "Untitled lesson"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {form.description ||
                    "Add a short description so students know what they will learn."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLessonPreview(true)}
                disabled={!form.title}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-xs font-black text-primary disabled:opacity-40"
              >
                <Eye className="h-4 w-4" /> Preview student experience
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Course", currentCourse?.title || "Not selected"],
                ["Format", form.lesson_type],
                ["Duration", `${form.duration_minutes || 0} min`],
                [
                  "Visibility",
                  termPlanId ? "Held for review" : form.status,
                ],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-border bg-muted/30 p-3">
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                    {label}
                  </p>
                  <p className="mt-1 truncate text-xs font-bold capitalize text-foreground">
                    {value}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-border bg-muted/20 p-4">
              <p className="text-xs font-black text-foreground">
                Content readiness
              </p>
              <div className="mt-2 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <span>{form.content_layout.length} visual/content blocks</span>
                <span>{form.lesson_notes.trim() ? "Student notes ready" : "No student notes"}</span>
                <span>{form.video_url.trim() ? "Video linked" : "No video linked"}</span>
              </div>
              {termPlanId && (
                <p className="mt-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
                  This class-plan lesson will be saved for teacher review. It becomes visible with its slides, flashcards, homework and project through the shared Release step.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Sticky Save Bar */}
      <div className="sticky bottom-[var(--app-bottom-nav-height)] md:bottom-0 z-30 -mx-4 sm:-mx-8 px-4 sm:px-8 py-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] bg-background/95 backdrop-blur-xl border-t border-border flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest text-center sm:text-left">
          {form.content_layout.length} block
          {form.content_layout.length !== 1 ? "s" : ""} ·{" "}
          {form.title || "Untitled"}
        </p>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          {editorStep !== "setup" && (
            <button
              type="button"
              onClick={() =>
                setEditorStep(
                  editorStep === "review"
                    ? "design"
                    : editorStep === "design"
                      ? "generate"
                      : "setup"
                )
              }
              className="flex min-h-12 items-center justify-center rounded-xl border border-border bg-card px-5 text-xs font-black uppercase tracking-widest text-foreground"
            >
              Back
            </button>
          )}
          {editorStep !== "review" ? (
            <button
              type="button"
              onClick={() => {
                if (editorStep === "setup" && !form.course_id) {
                  setError("Select a course before continuing.");
                  return;
                }
                setError(null);
                setEditorStep(
                  editorStep === "setup"
                    ? "generate"
                    : editorStep === "generate"
                      ? "design"
                      : "review"
                );
              }}
              className="col-span-2 flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-xs font-black uppercase tracking-widest text-primary-foreground shadow-lg shadow-primary/20 sm:col-span-1"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || !form.title.trim() || !form.course_id}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-7 text-xs font-black uppercase tracking-widest text-primary-foreground shadow-lg shadow-primary/30 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  {termPlanId ? "Save lesson to package" : "Create lesson"}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AddLessonPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen bg-background flex items-center justify-center mobile-page-root"
          role="status"
        >
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <AddLessonPageContent />
    </Suspense>
  );
}
