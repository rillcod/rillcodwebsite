"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { partName } from '@/lib/academic/course-part';
import { useAuth } from "@/contexts/auth-context";
import { useAcademicYear } from "@/contexts/academic-year-context";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "react-hot-toast";
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  DocumentDuplicateIcon,
  EyeIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  PrinterIcon,
  SparklesIcon,
  TrashIcon,
  XMarkIcon,
} from "@/lib/icons";
import BodyPortal from "@/components/ui/BodyPortal";
import { MOBILE_PAGE_BOTTOM } from "@/components/mobile/mobile-styles";
import {
  buildReleaseHref,
  buildClassTeachingHref,
  buildCurriculumHref,
} from "@/lib/curriculum/href";
import { MasterCurriculumRoster } from "@/components/curriculum/MasterCurriculumRoster";
import { CurriculumBuildingBlockInspector } from "@/components/curriculum/CurriculumBuildingBlockInspector";
import type { CalendarSchoolOption } from "@/components/curriculum/SchoolAlignedCurriculumRoadmap";
import {
  normalizeSchoolTermCalendar,
  type CanonicalAcademicTermRow,
  type SchoolDeliveryTiming,
} from "@/lib/curriculum/school-calendar-alignment";
import { WeekWindow } from "@/components/curriculum/WeekWindow";
import {
  applyWeekDraft,
  findWeek,
  hasLesson,
  openingPlace,
  replaceWeek,
  weekDraft,
  weekSections,
  weekSheetHTML,
  yearOf,
  type WeekDraft,
  type WeekPlace,
} from "@/lib/curriculum/week-edit";
import { withReview, type WeekAsk } from "@/lib/curriculum/week-ai";
import { readyTerm, readyTermText, suggestTrack } from "@/lib/curriculum/ready-topics";
import { ReadyTopics, useReadyRows } from "@/components/curriculum/ReadyTopics";
import { ReleaseWorkspace, type ReleaseStart } from "@/components/curriculum/ReleaseWorkspace";
import { checkCourse } from "@/lib/curriculum/course-check";
import { ClassProgress } from "@/components/curriculum/ClassProgress";
import { weekKind } from "@/lib/academic/term-scheme";
import {
  CurriculumOverviewPrintDoc,
  DEFAULT_PRINT_OPTIONS,
  type PrintSectionOptions,
} from "@/components/curriculum/CurriculumOverviewPrintDoc";
import {
  OfficialDirectionStatus,
  type OfficialRelease,
  type ReleaseWaiting,
} from "@/components/curriculum/OfficialDirectionStatus";
import { printHtml, printWhenReady } from "@/lib/print/print-document";
import { ACCEPTED_DOCUMENT_EXTENSIONS, extractDocumentText } from "@/lib/files/extract-document-text";
import { PartBook } from "@/components/curriculum/PartBook";
import {
  liveAcademicSession,
  termNumberFromLabel,
} from "@/lib/reports/academic-period";
import { describeWriting, getCurriculumGenerationDefaults } from "@/lib/curriculum/generationDefaults";

// Nigerian term labels
const TERM_LABEL: Record<number, string> = {
  1: "Part 1",
  2: "Part 2",
  3: "Part 3",
};

// Returns the programme-internal term number given the national term and the term when the programme started.
// e.g. programStartTerm=3, nationalTerm=3 → Programme Term 1 (Foundations)
function getProgrammeTerm(
  nationalTerm: number,
  programStartTerm: number
): number {
  return ((nationalTerm - programStartTerm + 3) % 3) + 1;
}

function getCurrentTerm(): number {
  return parseInt(termNumberFromLabel(liveAcademicSession().termLabel), 10);
}

function termDatesNg(
  term: string,
  academicYear: string
): { start: string; end: string } | null {
  const [startY, endY] = academicYear.split("/").map(Number);
  if (!startY || !endY) return null;
  if (term === "1") return { start: `${startY}-09-01`, end: `${startY}-12-15` };
  if (term === "2") return { start: `${endY}-01-10`, end: `${endY}-04-10` };
  if (term === "3") return { start: `${endY}-05-01`, end: `${endY}-07-25` };
  return null;
}

// Merges saved term calendar (from settings) with Nigerian defaults.
// Handles BOTH `{ term1: { start, end } }` AND `{ "1": { start, end } }` shapes!
function resolveTermDates(
  term: string | number,
  academicYear: string,
  calendar: Record<string, { start?: string; end?: string } | any> | null | undefined
): { start: string; end: string } | null {
  const ng = termDatesNg(String(term), academicYear);
  const normalized = normalizeSchoolTermCalendar(calendar as Record<string, unknown> | null | undefined);
  if (!normalized) return ng;
  const saved = normalized[String(term) as "1" | "2" | "3"];
  if (!saved) return ng;
  return {
    start: saved.start || ng?.start || "",
    end: saved.end || ng?.end || "",
  };
}

// When a programme starts mid-year (e.g. T3/May), national terms that come
// before the start term in the calendar (T1, T2) actually fall in the NEXT
// school year. This returns the correct academic year string for a national term.
function effectiveAcademicYearForTerm(
  nationalTerm: number,
  programStartTerm: number,
  academicYear: string
): string {
  if (programStartTerm <= 1 || nationalTerm >= programStartTerm)
    return academicYear;
  const [sy, ey] = academicYear.split("/").map(Number);
  return `${sy + 1}/${ey + 1}`;
}

// First teaching Monday of a term — every week offset is measured from here.
function termWeekOneMonday(
  termNum: string | number,
  academicYear: string,
  termStartDate?: string
): Date | null {
  const termDates = termStartDate
    ? { start: termStartDate, end: "" }
    : termDatesNg(String(termNum), academicYear); // raw NG dates for week offset calc
  if (!termDates) return null;
  const termStart = new Date(termDates.start);
  if (Number.isNaN(termStart.getTime())) return null;
  // Find first Monday on or after term start
  const day = termStart.getDay();
  const toMon = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
  const week1Mon = new Date(termStart);
  week1Mon.setDate(week1Mon.getDate() + toMon);
  return week1Mon;
}

/** "18 to 22 Jan", the school days of the week that begins on this Monday. */
function weekDates(monday: Date): string {
  const friday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  const month = (d: Date) => d.toLocaleDateString("en-GB", { month: "short" });
  return month(monday) === month(friday)
    ? `${monday.getDate()} to ${friday.getDate()} ${month(friday)}`
    : `${monday.getDate()} ${month(monday)} to ${friday.getDate()} ${month(friday)}`;
}

// ── Types ────────────────────────────────────────────────────────────────────
interface CurriculumWeek {
  week: number;
  type?: string | null;
  topic: string;
  subtopics?: string[];
  lesson_plan?: Record<string, any> | null;
  assessment_plan?: Record<string, any> | null;
}

interface CurriculumTerm {
  year?: number;
  term: number;
  title: string;
  objectives: string[];
  weeks: CurriculumWeek[];
  start_date?: string;
}

interface CurriculumContent {
  course_title: string;
  overview: string;
  learning_outcomes: string[];
  terms: CurriculumTerm[];
  assessment_strategy: string;
  materials_required: string[];
  recommended_tools: string[];
  description?: string | null;
  metadata?: { program_start_term?: number; [key: string]: unknown };
}

interface CurriculumDoc {
  id: string;
  course_id: string;
  content: CurriculumContent;
  version: number;
  created_at: string;
  /** Only used by a copy written for one school. The shared one reaches schools by release. */
  is_visible_to_school?: boolean;
  /** null = for all schools. */
  school_id?: string | null;
  schools?: { id: string; name: string } | null;
}

interface WeekTracking {
  term_number: number;
  week_number: number;
  status: "pending" | "in_progress" | "completed" | "skipped";
  /** On the shared curriculum: how many classes have been taught this week. */
  classes_taught?: number;
}

interface Course {
  id: string;
  title: string;
  is_active?: boolean;
  program_id?: string | null;
}
interface Program {
  id: string;
  name: string;
  courses: Course[];
}

// ── Constants ────────────────────────────────────────────────────────────────
const KIND_LABEL: Record<string, string> = { test: "Test", exam: "Exam", project: "Project" };

const LAST_COURSE_KEY = "curriculum.lastCourse.v1";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50";
const MAIN_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";
const MENU_ITEM =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50";

const INPUT_CLS =
  "w-full px-3 py-2.5 text-sm border border-border bg-background text-foreground rounded focus:outline-none focus:border-primary transition-colors placeholder:text-muted-foreground";
const SELECT_CLS =
  "select-premium w-full px-3 py-2.5 text-sm focus:border-primary";
const GRADE_LEVEL_OPTIONS = [
  "Nursery",
  "Basic 1",
  "Basic 2",
  "Basic 3",
  "Basic 1–Basic 3",
  "Basic 4",
  "Basic 5",
  "Basic 6",
  "Basic 4–Basic 6",
  "JSS1",
  "JSS2",
  "JSS3",
  "JSS1–JSS3",
  "SS1",
  "SS2",
  "SS1–SS2",
  "SS3",
];
const GRADE_SCOPE_STORAGE_KEY = "curriculum.gradeByScope.v1";

type WriteState = "waiting" | "writing" | "pages" | "written" | "failed";
type Place = { year?: number | null; term?: number | null; week?: number | null };

function rememberedPlace(courseId: string): Place {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAST_COURSE_KEY) || "{}");
    return saved.courseId === courseId
      ? { year: saved.activeYear, term: saved.activeTerm, week: saved.activeWeek }
      : {};
  } catch {
    return {};
  }
}

// ── Main Page ────────────────────────────────────────────────────────────────
// Only the Academic Office opens this page. Teachers, schools and families read the
// same topics from the Scheme of Work, from the edition released to them.
export default function CurriculumPage() {
  const { profile, isLoading: authLoading, profileLoading } = useAuth();
  const { academicYear, termCalendar } = useAcademicYear();
  const searchParams = useSearchParams();
  const isAdmin = profile?.role === "admin";

  // ── What is on the page ──
  const [programs, setPrograms] = useState<Program[]>([]);
  const [loadingPrograms, setLoadingPrograms] = useState(true);
  const [selectedProgram, setSelectedProgram] = useState<Program | null>(null);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [curriculum, setCurriculum] = useState<CurriculumDoc | null>(null);
  /** Every copy of this course: the one for all schools, and any written for one school. */
  const [curriculumList, setCurriculumList] = useState<CurriculumDoc[]>([]);
  const [allCurricula, setAllCurricula] = useState<any[]>([]);
  const [tracking, setTracking] = useState<WeekTracking[]>([]);
  const [implementationList, setImplementationList] = useState<any[]>([]);
  const [activeYear, setActiveYear] = useState<number>(1);
  /** 0 = every term of the year. */
  const [activeTerm, setActiveTerm] = useState<number>(1);
  const [openWeek, setOpenWeek] = useState<WeekPlace | null>(null);
  const [view, setView] = useState<"topics" | "release" | "library" | "dates">("topics");
  /** Which part of the release a link asked for. */
  const [releaseStart, setReleaseStart] = useState<ReleaseStart>("release");
  /** Goes up when something was released, so what the page says about it is read again. */
  const [releaseTurn, setReleaseTurn] = useState(0);
  const [loadingCurr, setLoadingCurr] = useState(true);
  const [loadError, setLoadError] = useState("");
  // "Today" is resolved after mount only: reading the clock during render
  // would make the server and client markup disagree.
  const [todayLocal, setTodayLocal] = useState<Date | null>(null);

  // ── Course list ──
  const [catalogQuery, setCatalogQuery] = useState("");
  const [openPrograms, setOpenPrograms] = useState<Set<string>>(new Set());
  const [coursesOpen, setCoursesOpen] = useState(false);

  // ── Small windows and menus ──
  const [showMenu, setShowMenu] = useState(false);
  /** The course details being changed, or null when that form is closed. */
  const [details, setDetails] = useState<{ title: string; note: string } | null>(null);
  /** The school chosen for a copy of its own, or null when that window is closed. */
  const [copyFor, setCopyFor] = useState<string | null>(null);
  /** Words waiting in the week window, such as a review of something learners found hard. */
  const [weekStart, setWeekStart] = useState<WeekDraft | null>(null);
  /** Which courses schools already have. */
  const [released, setReleased] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPrintOptions, setShowPrintOptions] = useState(false);
  const [printOptions, setPrintOptions] = useState<PrintSectionOptions>(DEFAULT_PRINT_OPTIONS);
  const [exportingPdf, setExportingPdf] = useState(false);

  // ── Writing with AI ──
  const [showGenerate, setShowGenerate] = useState(false);
  const [showSchoolScopeException, setShowSchoolScopeException] =
    useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const [genProgress, setGenProgress] = useState("");
  const [writeSteps, setWriteSteps] = useState<{ term: number; state: WriteState }[]>([]);
  const [writeDone, setWriteDone] = useState<{
    written: string[];
    attention: string[];
    canRelease: boolean;
  } | null>(null);
  const stopWriting = useRef(false);
  const [stopAsked, setStopAsked] = useState(false);
  /** Where the topics come from: the assistant's own choice, our library, or a document. */
  const [startFrom, setStartFrom] = useState<"assistant" | "ready" | "pdf">("assistant");
  const [track, setTrack] = useState<number | null>(null);
  const readyRows = useReadyRows(startFrom === "ready" ? track : null);
  const [sourceText, setSourceText] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractMsg, setExtractMsg] = useState("");

  const [officialStatus, setOfficialStatus] = useState<{
    loading: boolean;
    release: OfficialRelease | null;
    /** What the office has written but schools do not have yet. */
    waiting?: ReleaseWaiting | null;
  }>({ loading: false, release: null });
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // What is actually holding this copy — itemised, so the blockers can be seen and
  // opened rather than described as a count in an error string.
  const [blockers, setBlockers] = useState<{
    dependents: Array<{
      kind:
        | "official_edition"
        | "teaching_plan"
        | "delivery_record"
        | "delivery_schedule"
        | "school_adoption"
        | "offering_direction";
      id: string;
      label: string;
      detail: string;
      onCleanup: "unlinked" | "deleted" | "detached";
      safe: boolean;
      href?: string;
    }>;
    summary: {
      total: number;
      official_editions: number;
      teaching_plans: number;
      live_plans: number;
      delivery_weeks: number;
      fully_safe: boolean;
      delivery_schedules?: number;
      school_adoptions?: number;
      offering_directions?: number;
    };
  } | null>(null);
  const [blockersLoading, setBlockersLoading] = useState(false);

  /** Schools a separate copy can be written for. */
  const [assignedSchools, setAssignedSchools] = useState<
    { id: string; name: string }[]
  >([]);
  /** `platform` = for all schools, else one school's id. One row per (course, school). */
  const [generateScope, setGenerateScope] = useState<"platform" | string>(
    "platform"
  );
  /** Remember preferred grade/class per scope (platform or school UUID). */
  const [gradeByScope, setGradeByScope] = useState<Record<string, string>>({
    platform: "JSS1",
  });
  const [form, setForm] = useState({
    grade_level: "JSS1",
    subject_area: "",
    weeks_per_term: "8",
    notes: "",
  });
  const [selectedTerms, setSelectedTerms] = useState<number[]>([1]);
  const [programStartTerm, setProgramStartTerm] = useState<number>(1);
  const [programmeYear, setProgrammeYear] = useState<1 | 2 | 3>(1);
  const [curriculumFormat, setCurriculumFormat] = useState<
    "school" | "bootcamp" | "online" | "selfpaced"
  >("school");
  const [bootcampDurationWeeks, setBootcampDurationWeeks] = useState("4");
  const [bootcampSchedule, setBootcampSchedule] = useState<
    "fulltime" | "parttime" | "weekend" | "evening"
  >("fulltime");
  const [onlineDurationWeeks, setOnlineDurationWeeks] = useState("8");
  const [onlineSessionsPerWeek, setOnlineSessionsPerWeek] = useState("2");
  const [selfpacedModules, setSelfpacedModules] = useState("6");
  const [selfpacedHoursPerModule, setSelfpacedHoursPerModule] = useState("2");

  function toggleTerm(t: number) {
    setSelectedTerms((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((x) => x !== t)
          : prev // keep at least one
        : [...prev, t].sort((a, b) => a - b)
    );
  }

  // ── Dates: the standard calendar, or one school's when it was chosen on the dates view ──
  const [selectedCalendarSchoolId, setSelectedCalendarSchoolId] = useState<string>(
    () => searchParams.get("school_id") || ""
  );
  const [calendarContext, setCalendarContext] = useState<{
    schools: CalendarSchoolOption[];
    selectedSchoolId: string | null;
    selectedSchoolName: string | null;
    academicSession: string;
    termCalendar: Record<string, unknown> | null;
    academicTerms: CanonicalAcademicTermRow[];
    schedule: SchoolDeliveryTiming | null;
  } | null>(null);

  useEffect(() => {
    const wanted = searchParams.get("view");
    if (wanted === "roadmap") setView("dates");
    if (wanted === "release" || wanted === "schools" || wanted === "timing") {
      if (wanted !== "release") setReleaseStart(wanted);
      setView("release");
    }
  }, [searchParams]);

  const selectedCourseId = selectedCourse?.id;
  useEffect(() => {
    if (!profile || !selectedCourseId) return;
    let cancelled = false;
    const params = new URLSearchParams({ course_id: selectedCourseId });
    if (selectedCalendarSchoolId) params.set("school_id", selectedCalendarSchoolId);
    fetch(`/api/curricula/school-calendar?${params.toString()}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.data) return;
        const d = json.data;
        setCalendarContext({
          schools: d.schools ?? [],
          selectedSchoolId: d.selectedSchoolId ?? null,
          selectedSchoolName: d.selectedSchoolName ?? null,
          academicSession: d.academicSession || academicYear,
          termCalendar: d.termCalendar ?? null,
          academicTerms: d.academicTerms ?? [],
          schedule: d.schedule ?? null,
        });
      })
      .catch(() => {
        /* the standard calendar still shows */
      });
    return () => {
      cancelled = true;
    };
  }, [profile, selectedCalendarSchoolId, selectedCourseId, academicYear]);

  const effectiveSchoolAcademicYear =
    calendarContext?.academicSession || academicYear;
  const effectiveSchoolTermCalendar =
    (calendarContext?.termCalendar as any) || termCalendar;

  // The term a course begins in: the school's own delivery plan first, else the curriculum's.
  const effectiveProgramStartTerm = useMemo(() => {
    const schedEntry = Number(calendarContext?.schedule?.entryTerm ?? 0);
    if ([1, 2, 3].includes(schedEntry)) return schedEntry;
    const contentPst = Number(curriculum?.content?.metadata?.program_start_term);
    return [1, 2, 3].includes(contentPst) ? contentPst : 1;
  }, [
    calendarContext?.schedule?.entryTerm,
    curriculum?.content?.metadata?.program_start_term,
  ]);

  // Every word of every course is only read on the two screens that show them all.
  const needsEveryCourse = view === "library" || view === "dates";
  const loadAllCurricula = useCallback(async () => {
    try {
      const res = await fetch(needsEveryCourse ? "/api/curricula" : "/api/curricula?fields=list", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && Array.isArray(json.data)) setAllCurricula(json.data);
    } catch {
      /* the library is a shortcut: the course list still works without it */
    }
  }, [needsEveryCourse]);
  useEffect(() => {
    if (profile) void loadAllCurricula();
  }, [profile, loadAllCurricula]);

  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/curricula/coverage")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const rows = Object.entries((json?.coverage ?? {}) as Record<string, { official: boolean }>);
        if (json) setReleased(new Set(rows.filter(([, row]) => row.official).map(([id]) => id)));
      })
      .catch(() => undefined);
  }, [isAdmin, releaseTurn]);

  /** Courses that already have topics. */
  const writtenCourses = useMemo(
    () => new Set(allCurricula.map((row) => row.course_id as string)),
    [allCurricula]
  );

  const officeCurriculumId =
    curriculum && !curriculum.school_id ? curriculum.id : null;
  useEffect(() => {
    if (!selectedCourseId || !isAdmin) return;
    let cancelled = false;
    fetch(
      `/api/curricula/official-status?course_id=${selectedCourseId}${
        officeCurriculumId ? `&curriculum_id=${officeCurriculumId}` : ""
      }`
    )
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        setOfficialStatus({
          loading: false,
          release: j.release ?? null,
          waiting: j.waiting ?? null,
        });
      })
      .catch(() => {
        if (!cancelled) setOfficialStatus((s) => ({ ...s, loading: false }));
      });
    return () => {
      cancelled = true;
    };
    // Saving a topic changes the content, and with it what is waiting to be released.
  }, [selectedCourseId, isAdmin, officeCurriculumId, curriculum?.content, releaseTurn]);

  // Which classes teach from it, and what they have been taught.
  const curriculumId = curriculum?.id;
  useEffect(() => {
    setTracking([]);
    setImplementationList([]);
    if (!curriculumId || !selectedCourseId) return;
    let cancelled = false;
    fetch(`/api/curricula/${curriculumId}/track`)
      .then((r) => r.json())
      .then((j) => !cancelled && setTracking(j.data ?? []))
      .catch(() => undefined);
    fetch(`/api/lesson-plans?course_id=${selectedCourseId}&curriculum_version_id=${curriculumId}`)
      .then((r) => r.json())
      .then((j) => !cancelled && setImplementationList(j.data ?? []))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [curriculumId, selectedCourseId]);

  // ── Opening a course ─────────────────────────────────────────────────────
  const loadTurn = useRef(0);
  const viewNow = useRef(view);
  useEffect(() => {
    viewNow.current = view;
  }, [view]);
  const openCourseId = useRef<string | null>(null);

  /** Put a curriculum on the page at the right term, in one step so nothing jumps. */
  const showCurriculum = useCallback((doc: CurriculumDoc | null, place: Place) => {
    setCurriculum(doc);
    if (!doc) return setOpenWeek(null);
    const at = openingPlace(doc.content, place, getCurrentTerm());
    setActiveYear(at.year);
    setActiveTerm(at.term);
    setOpenWeek(at.week);
  }, []);

  /** The assistant improved the topics from the release part: take the new words, stay where we are. */
  const refreshTopics = async (id: string) => {
    const res = await fetch(`/api/curricula/${id}`, { cache: "no-store" }).catch(() => null);
    const doc = res?.ok ? ((await res.json()).data as CurriculumDoc | undefined) : undefined;
    if (!doc?.content) return toast.error("The topics changed. Refresh the page before you edit them.");
    setCurriculum((now) => (now?.id === id ? { ...now, content: doc.content, version: doc.version } : now));
    setCurriculumList((rows) => rows.map((row) => (row.id === id ? { ...row, content: doc.content, version: doc.version } : row)));
  };

  const loadCurriculum = useCallback(
    async (courseId: string, place: Place, wantedId?: string) => {
      const turn = ++loadTurn.current;
      setLoadError("");
      setDeleteError("");
      setLoadingCurr(true);
      setCurriculumList([]);
      showCurriculum(null, {});
      setOfficialStatus({ loading: true, release: null });
      try {
        const res = await fetch(`/api/curricula?course_id=${courseId}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const items: CurriculumDoc[] = (await res.json()).data ?? [];
        // A slower answer for a course they have already left must not replace this one.
        if (turn !== loadTurn.current) return;
        setCurriculumList(items);
        const doc =
          items.find((item) => item.id === wantedId) ??
          items.find((item) => item.school_id == null) ??
          items[0] ??
          null;
        if (doc) setGenerateScope(doc.school_id ?? "platform");
        showCurriculum(doc, place);
      } catch {
        if (turn === loadTurn.current)
          setLoadError("The topics could not be loaded. Check the internet and try again.");
      } finally {
        if (turn === loadTurn.current) setLoadingCurr(false);
      }
    },
    [showCurriculum]
  );

  const selectCourse = useCallback(
    (
      program: Program | null,
      course: Course,
      options: { place?: Place; curriculumId?: string; first?: boolean } = {}
    ) => {
      openCourseId.current = course.id;
      setTrack(null);
      setStartFrom("assistant");
      setDetails(null);
      setWeekStart(null);
      setSelectedProgram(program);
      setSelectedCourse(course);
      if (program) setOpenPrograms((prev) => new Set(prev).add(program.id));
      setCoursesOpen(false);
      // Going through several courses to release them keeps the release part open.
      const releasing = viewNow.current === "release" && !options.place;
      setReleaseStart((now) => (options.first ? now : "release"));
      setView((now) => (options.first ? now : releasing ? "release" : "topics"));
      if (!options.first) {
        window.history.pushState(
          null,
          "",
          buildCurriculumHref({
            programId: program?.id,
            courseId: course.id,
            ...options.place,
            view: releasing ? "release" : null,
          })
        );
      }
      void loadCurriculum(course.id, options.place ?? rememberedPlace(course.id), options.curriculumId);
    },
    [loadCurriculum]
  );

  const loadPrograms = useCallback(async () => {
    setLoadingPrograms(true);
    setLoadError("");
    try {
      const res = await fetch("/api/programs?is_active=true");
      if (!res.ok) throw new Error();
      setPrograms((await res.json()).data ?? []);
    } catch {
      setLoadError("The courses could not be loaded. Check the internet and try again.");
      setLoadingCurr(false);
    } finally {
      setLoadingPrograms(false);
    }
  }, []);
  useEffect(() => {
    if (profile) void loadPrograms();
  }, [profile, loadPrograms]);

  // Open the course in the link. This also answers the browser's Back button. The page
  // writes its own place into the link as you move, so the course already open is left alone:
  // loading it again here used to close the week and jump back to the first term.
  useEffect(() => {
    if (!profile || programs.length === 0) return;
    const wanted = searchParams.get("course") || searchParams.get("course_id");
    if (openCourseId.current && (!wanted || wanted === openCourseId.current)) return;
    const find = (id: string | null | undefined) => {
      for (const program of programs) {
        const course = (program.courses ?? []).find((c) => c.id === id);
        if (id && course) return { program, course };
      }
      return null;
    };
    const asked = find(wanted);
    if (asked) {
      const number = (key: string) => (searchParams.has(key) ? Number(searchParams.get(key)) : null);
      const hasPlace = searchParams.has("term") || searchParams.has("year");
      selectCourse(asked.program, asked.course, {
        first: true,
        ...(hasPlace
          ? { place: { year: number("year") ?? 1, term: number("term"), week: number("week") } }
          : {}),
      });
      return;
    }
    if (wanted) toast.error("That course was not found. Here is the last one you opened.");
    let last: string | null = null;
    try {
      last = JSON.parse(window.localStorage.getItem(LAST_COURSE_KEY) || "{}").courseId ?? null;
    } catch {
      /* no memory of the last visit */
    }
    const fallback =
      find(last) ??
      find(
        programs.flatMap((p) => p.courses ?? []).find((c) => c.is_active !== false)?.id
      );
    if (fallback) selectCourse(fallback.program, fallback.course, { first: true });
    else setLoadingCurr(false);
  }, [profile, programs, searchParams, selectCourse]);

  // Keep the link and the memory of this visit on the same place, so a refresh or a
  // shared link comes back here.
  useEffect(() => {
    if (!curriculum || !selectedCourse || curriculum.course_id !== selectedCourse.id) return;
    const activeWeek = openWeek;
    const term = activeWeek?.term ?? activeTerm;
    try {
      window.localStorage.setItem(
        LAST_COURSE_KEY,
        JSON.stringify({
          courseId: selectedCourse.id,
          activeYear,
          activeTerm: term,
          activeWeek: activeWeek?.week ?? null,
        })
      );
      const href = buildCurriculumHref({
        programId: selectedProgram?.id,
        courseId: selectedCourse.id,
        year: activeYear,
        term,
        week: activeWeek?.week ?? null,
        view: view === "release" ? "release" : null,
      });
      if (href !== window.location.pathname + window.location.search)
        window.history.replaceState(null, "", href);
    } catch {
      /* Browser history and local memory are conveniences, never blockers. */
    }
  }, [activeTerm, activeYear, openWeek, curriculum, selectedCourse, selectedProgram, view]);

  useEffect(() => {
    setTodayLocal(new Date());
  }, []);

  useEffect(() => {
    if (!showMenu && !showPrintOptions && copyFor === null) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShowMenu(false);
      setShowPrintOptions(false);
      setCopyFor(null);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [showMenu, showPrintOptions, copyFor]);

  // Schools a separate copy can be written for.
  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/schools", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setAssignedSchools(j.data ?? []))
      .catch(() => setAssignedSchools([]));
  }, [isAdmin]);

  const currentScopeKey = generateScope;
  // Restore grade memory from localStorage on first load.
  useEffect(() => {
    if (!isAdmin) return;
    try {
      const raw = window.localStorage.getItem(GRADE_SCOPE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (!parsed || typeof parsed !== "object") return;
      const cleaned: Record<string, string> = {};
      for (const [scope, grade] of Object.entries(parsed)) {
        if (typeof grade === "string" && GRADE_LEVEL_OPTIONS.includes(grade)) {
          cleaned[scope] = grade;
        }
      }
      if (!cleaned.platform) cleaned.platform = "JSS1";
      setGradeByScope(cleaned);
      const currentRemembered = cleaned[currentScopeKey];
      if (currentRemembered) {
        setForm((prev) => ({ ...prev, grade_level: currentRemembered }));
      }
    } catch {
      // Ignore bad storage payloads and keep defaults.
    }
  }, [isAdmin]); // one-time restore

  // Persist grade memory across refresh/browser restart.
  useEffect(() => {
    if (!isAdmin) return;
    try {
      window.localStorage.setItem(
        GRADE_SCOPE_STORAGE_KEY,
        JSON.stringify(gradeByScope)
      );
    } catch {
      // Ignore storage quota/security issues.
    }
  }, [gradeByScope, isAdmin]);

  const restoreGradeForScope = useCallback(
    (scope: "platform" | string) => {
      const remembered = gradeByScope[scope];
      if (remembered) {
        setForm((prev) =>
          prev.grade_level === remembered
            ? prev
            : { ...prev, grade_level: remembered }
        );
      }
    },
    [gradeByScope]
  );

  const setGradeForCurrentScope = useCallback(
    (grade: string) => {
      setForm((prev) => ({ ...prev, grade_level: grade }));
      setGradeByScope((prev) => ({ ...prev, [currentScopeKey]: grade }));
    },
    [currentScopeKey]
  );

  const syncScopeToCurriculum = useCallback(
    (scope: "platform" | string) => {
      setGenerateScope(scope);
      setShowSchoolScopeException(scope !== "platform");
      const matching =
        scope === "platform"
          ? curriculumList.find((c) => c.school_id == null)
          : curriculumList.find((c) => c.school_id === scope);
      const defaults = getCurriculumGenerationDefaults({
        content: matching?.content,
        programmeName: selectedProgram?.name,
        courseTitle: selectedCourse?.title,
        rememberedGrade: gradeByScope[scope],
        officialAudience:
          officialStatus.release?.audience_label ??
          officialStatus.release?.grade_key,
      });
      setCurriculumFormat(defaults.format);
      setForm((prev) => ({
        ...prev,
        grade_level: defaults.gradeLevel,
        subject_area: defaults.subjectArea,
        weeks_per_term: defaults.weeksPerTerm,
      }));
      setProgramStartTerm(defaults.programStartTerm);
      setBootcampDurationWeeks(defaults.bootcampDurationWeeks);
      setBootcampSchedule(defaults.bootcampSchedule);
      setOnlineDurationWeeks(defaults.onlineDurationWeeks);
      setOnlineSessionsPerWeek(defaults.onlineSessionsPerWeek);
      setSelfpacedModules(defaults.selfpacedModules);
      setSelfpacedHoursPerModule(defaults.selfpacedHoursPerModule);
    },
    [
      curriculumList,
      selectedProgram?.name,
      selectedCourse?.title,
      gradeByScope,
      officialStatus.release,
    ]
  );

  const openGenerateModal = useCallback(() => {
    // More of what is open. A new course starts with the one for all schools.
    const scope: "platform" | string = curriculum?.school_id ?? "platform";
    setGenerateScope(scope);
    setShowSchoolScopeException(scope !== "platform");
    const targetCurriculum =
      curriculumList.find((item) =>
        scope === "platform" ? item.school_id == null : item.school_id === scope
      ) ??
      (curriculum &&
      (scope === "platform"
        ? curriculum.school_id == null
        : curriculum.school_id === scope)
        ? curriculum
        : null);
    const defaults = getCurriculumGenerationDefaults({
      content: targetCurriculum?.content,
      programmeName: selectedProgram?.name,
      courseTitle: selectedCourse?.title,
      rememberedGrade: gradeByScope[scope],
      officialAudience:
        officialStatus.release?.audience_label ??
        officialStatus.release?.grade_key,
    });
    setCurriculumFormat(defaults.format);
    setForm((prev) => ({
      ...prev,
      grade_level: defaults.gradeLevel,
      subject_area: defaults.subjectArea,
      weeks_per_term: defaults.weeksPerTerm,
    }));
    setBootcampDurationWeeks(defaults.bootcampDurationWeeks);
    setBootcampSchedule(defaults.bootcampSchedule);
    setOnlineDurationWeeks(defaults.onlineDurationWeeks);
    setOnlineSessionsPerWeek(defaults.onlineSessionsPerWeek);
    setSelfpacedModules(defaults.selfpacedModules);
    setSelfpacedHoursPerModule(defaults.selfpacedHoursPerModule);
    // Pre-load program_start_term from curriculum metadata only — never from programme policy.
    // PST is per-school-curriculum; reading programme policy here causes shared programmes
    // (Basic 1-3, Beginner, etc.) with stale policy PST to corrupt the generate form default.
    const resolvedPst = defaults.programStartTerm;
    setProgramStartTerm(resolvedPst);
    // Suggest next year/terms to generate based on existing curriculum content based on what terms are already complete
    if (targetCurriculum?.content?.terms?.length) {
      const allTerms = targetCurriculum.content.terms as CurriculumTerm[];
      const existingYears = Array.from(
        new Set(allTerms.map((t) => t.year ?? 1))
      );
      const maxYear = Math.max(...existingYears);

      // Check which terms exist in this maxYear
      const termsInMaxYear = allTerms
        .filter((t) => (t.year ?? 1) === maxYear)
        .map((t) => t.term);

      if (termsInMaxYear.length < 3) {
        // Current year is not complete yet, stay on this year
        setProgrammeYear(maxYear as 1 | 2 | 3);
        // Pre-select only the terms that are NOT generated yet in this year
        const ungeneratedTerms = [1, 2, 3].filter(
          (t) => !termsInMaxYear.includes(t)
        );
        setSelectedTerms(ungeneratedTerms);
      } else {
        // Current year has all 3 terms, suggest the next year
        const nextYear = Math.min(3, maxYear + 1) as 1 | 2 | 3;
        setProgrammeYear(nextYear);
        // Find if any terms exist in the next year
        const termsInNextYear = allTerms
          .filter((t) => (t.year ?? 1) === nextYear)
          .map((t) => t.term);
        const ungeneratedTerms = [1, 2, 3].filter(
          (t) => !termsInNextYear.includes(t)
        );
        setSelectedTerms(
          ungeneratedTerms.length > 0 ? ungeneratedTerms : [1, 2, 3]
        );
      }
    } else {
      setProgrammeYear(1);
      // First generation: start at the national term that equals Prog.T1 Foundations for this school
      setSelectedTerms([resolvedPst]);
    }
    setTrack((now) => now ?? suggestTrack(`${selectedCourse?.title ?? ""} ${defaults.subjectArea}`, defaults.gradeLevel));
    setGenError("");
    setWriteDone(null);
    setWriteSteps([]);
    setShowGenerate(true);
  }, [
    curriculum,
    curriculumList,
    gradeByScope,
    selectedCourse?.title,
    selectedProgram?.name,
    officialStatus.release,
  ]);


  // ── Generate curriculum ──────────────────────────────────────────────────
  // The topics, lessons and activity pages then follow the office's own document, whatever the subject.
  async function readSource(files: File[]) {
    if (!files.length) return;
    setExtractingPdf(true);
    setGenError("");
    setExtractMsg("Reading…");
    const read: string[] = [], names: string[] = [], failed: string[] = [];
    try {
      // Photos of a book come in the order of their names.
      for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, 30)) {
        const text = await extractDocumentText(file, 200_000, setExtractMsg, { preserveLines: true, headings: true }).then((found) => found.text.trim(), () => "");
        if (text.length < 40) failed.push(file.name);
        else {
          read.push(text);
          names.push(file.name);
        }
      }
      setSourceText(read.join("\n\n").slice(0, 300_000));
      setSourceName(names.length > 2 ? `${names.length} files` : names.join(" and "));
      if (failed.length)
        setGenError(`No words could be read from ${failed.slice(0, 3).join(", ")}. Try a clearer photo, or save the file as PDF or Word.`);
    } finally {
      setExtractingPdf(false);
    }
  }

  /** Writes the activity pages this part still needs. What is written is already saved. */
  async function writePages(id: string, place: { year: number; term: number; week?: number }): Promise<{ doc: Pick<CurriculumDoc, "content" | "version"> | null; note: string }> {
    try {
      const res = await fetch("/api/curricula/activity-pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ curriculum_id: id, ...place, ...(startFrom === "pdf" && sourceText ? { source: sourceText } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { doc: null, note: json.error || "The activity pages were not written. You can write them from the topics page." };
      const left = (json.data.left ?? []) as Array<{ week: number }>;
      return {
        doc: { content: json.data.content, version: json.data.version },
        note: left.length ? `The activity page for week ${left.map((item) => item.week).join(", ")} was not good enough to keep. Press “Write activity pages” to try again.` : "",
      };
    } catch {
      return { doc: null, note: "The connection dropped while the activity pages were being written. Refresh the page to see what was saved." };
    }
  }

  /** `asTheyAre` puts the ready topics in without the assistant. */
  async function generate(asTheyAre = false) {
    if (!selectedCourse) return;
    const useReady = startFrom === "ready" && curriculumFormat === "school";
    if (useReady && !readyTerms.every((term) => term.plan)) {
      setGenError(
        !track
          ? "Choose a subject for the ready topics first."
          : readyRows.rows
            ? "There are no ready topics for one of these terms. Choose another subject, or let the assistant choose the topics."
            : "The ready topics are still loading. Please wait a moment."
      );
      return;
    }
    if (startFrom === "pdf" && !sourceText) {
      setGenError("Choose your document first, or let the assistant choose the topics.");
      return;
    }
    if (
      asTheyAre &&
      writePlan.replaced.length > 0 &&
      !window.confirm(`${writePlan.replaced.join(" and ")} will be replaced by topic names only. The lessons already written there will be lost. Go on?`)
    )
      return;
    const effectiveScope = generateScope;
    setGenerating(true);
    setGenError("");
    setGenProgress("");
    setWriteDone(null);
    setWriteSteps([]);
    stopWriting.current = false;
    setStopAsked(false);

    // Show a saved curriculum on the page behind this window.
    // One live row per scope: drop same-scope siblings from the local list.
    const showSaved = (doc: CurriculumDoc) => {
      if (doc.course_id !== openCourseId.current) return;
      const scope = doc.school_id ? doc.school_id : "platform";
      setCurriculum(doc);
      setGenerateScope(scope);
      restoreGradeForScope(scope);
      setCurriculumList((prev) => {
        const others = prev.filter((p) => {
          if (p.id === doc.id) return false;
          const sameScope =
            (p.school_id ?? null) === (doc.school_id ?? null) &&
            p.course_id === doc.course_id;
          return !sameScope;
        });
        return [doc, ...others];
      });
    };
    /** Everything went through: say what was written and offer the next step. */
    const finish = (doc: CurriculumDoc, written: string[], attention: string[], firstTerm?: number) => {
      showSaved(doc);
      const open =
        firstTerm ??
        Number(
          (doc.content?.metadata as { program_start_term?: number } | undefined)
            ?.program_start_term ?? programStartTerm
        );
      if ([1, 2, 3].includes(open)) {
        setActiveTerm(open);
        setActiveYear(firstTerm ? programmeYear : 1);
        setOpenWeek(null);
      }
      void loadAllCurricula();
      setWriteDone({
        written,
        attention,
        canRelease: !doc.school_id && isAdmin,
      });
    };

    const targetSchoolId =
      effectiveScope === "platform" ? null : effectiveScope;
    const openMatchesScope =
      !!curriculum &&
      curriculum.course_id === selectedCourse.id &&
      (curriculum.school_id ?? null) === targetSchoolId;

    const baseBody = {
      course_id: selectedCourse.id,
      course_name: selectedCourse.title,
      school_id: targetSchoolId,
      ...(openMatchesScope ? { curriculum_id: curriculum.id } : {}),
      grade_level: form.grade_level,
      subject_area: form.subject_area,
      notes: form.notes,
      format: curriculumFormat,
      ...(startFrom === "pdf" && sourceText ? { source_material: sourceText } : {}),
      is_visible_to_school: effectiveScope !== "platform",
    };

    try {
      // ── Online: generate ONE module per request so each call stays well under
      //    the 60s serverless cap. A single full-course call times out on Hobby
      //    and surfaces in the browser as a "network error". Each module is merged
      //    server-side into the growing document, with prior themes passed for
      //    continuity / no-repeat. ──
      if (curriculumFormat === "online") {
        const weeks = Math.max(1, Number(onlineDurationWeeks) || 8);
        const spw = Math.max(1, Number(onlineSessionsPerWeek) || 2);
        const totalModules = Math.max(2, Math.ceil(weeks / 3));
        const baseWeeks = Math.max(1, Math.round(weeks / totalModules));
        const priorThemes: string[] = [];
        let lastDoc: CurriculumDoc | null = null;

        for (let m = 1; m <= totalModules; m++) {
          setGenProgress(`Writing part ${m} of ${totalModules}…`);
          const weeksThisModule =
            m < totalModules
              ? baseWeeks
              : Math.max(1, weeks - baseWeeks * (totalModules - 1));
          const res = await fetch("/api/curricula", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...baseBody,
              ...(lastDoc?.id ? { curriculum_id: lastDoc.id } : {}),
              online_duration_weeks: weeks,
              online_sessions_per_week: spw,
              module_index: m,
              total_modules: totalModules,
              weeks_this_module: weeksThisModule,
              prior_module_themes: priorThemes,
            }),
          });
          const json = await res.json();
          if (!res.ok) {
            setGenError(
              `${json.error || `Part ${m} was not written.`}${
                m > 1 ? ` The first ${m - 1} ${m === 2 ? "part is" : "parts are"} saved.` : ""
              }`
            );
            if (m === 1) return; // nothing persisted yet
            showSaved(lastDoc as unknown as CurriculumDoc); // the parts already saved stay
            return;
          }
          lastDoc = json.data as CurriculumDoc;
          const thisTerm = (
            lastDoc.content?.terms as
              | Array<{ term?: number; title?: string }>
              | undefined
          )?.find((t) => Number(t.term) === m);
          if (thisTerm?.title) priorThemes.push(thisTerm.title);
        }
        if (lastDoc) finish(lastDoc, [`All ${totalModules} parts`], []);
        return;
      }

      // ── School: one term at a time, so each is complete and stays saved ──
      if (curriculumFormat === "school") {
        const order = [...selectedTerms].sort(
          (a, b) => ((a - programStartTerm + 3) % 3) - ((b - programStartTerm + 3) % 3)
        );
        const steps: { term: number; state: WriteState }[] = order.map((term) => ({ term, state: "waiting" }));
        const mark = (term: number, state: WriteState) => {
          const step = steps.find((item) => item.term === term);
          if (step) step.state = state;
          setWriteSteps(steps.map((item) => ({ ...item })));
        };
        /** The library's topics for this term: to follow, or to put in as they are. */
        const readyPart = (term: number) => {
          const plan = useReady ? readyTerms.find((row) => row.term === term)?.plan : null;
          if (!plan) return {};
          return asTheyAre
            ? { ready_weeks: plan.weeks, ready_goals: plan.goals }
            : { source_material: readyTermText(plan, TERM_LABEL[term]) };
        };
        let lastDoc: CurriculumDoc | null = null;
        const attention: string[] = [];
        for (const term of order) {
          if (stopWriting.current) break;
          mark(term, "writing");
          let json: any = {};
          let ok = false;
          try {
            const res = await fetch("/api/curricula", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...baseBody,
                ...(lastDoc ? { curriculum_id: lastDoc.id } : {}),
                selected_terms: [term],
                weeks_per_term: Number(form.weeks_per_term),
                program_start_term: programStartTerm,
                programme_year: programmeYear,
                ...readyPart(term),
              }),
            });
            json = await res.json();
            ok = res.ok;
          } catch {
            json = {
              error: `The connection dropped while ${TERM_LABEL[term]} was being written. Refresh this page in two minutes to see if it was saved, before you try again.`,
            };
          }
          if (!ok) {
            mark(term, "failed");
            setGenError(json.error || `${TERM_LABEL[term]} was not written. Please try again.`);
            // What is already written is saved. Leave only the rest chosen for the next try.
            if (lastDoc) showSaved(lastDoc);
            setSelectedTerms(steps.filter((item) => item.state !== "written").map((item) => item.term).sort((a, b) => a - b));
            return;
          }
          lastDoc = json.data as CurriculumDoc;
          // Ready topics put in as they are have no lessons yet, so their pages come later.
          if (!asTheyAre) {
            mark(term, "pages");
            const pages = await writePages(lastDoc.id, { year: programmeYear, term });
            if (pages.doc) lastDoc = { ...lastDoc, ...pages.doc };
            if (pages.note) attention.push(`${TERM_LABEL[term]}: ${pages.note}`);
          }
          mark(term, "written");
          for (const message of (json.attention ?? []) as string[])
            attention.push(order.length > 1 ? `${TERM_LABEL[term]}: ${message}` : message);
        }
        if (lastDoc)
          finish(
            lastDoc,
            steps.filter((item) => item.state === "written").map((item) => TERM_LABEL[item.term]),
            attention,
            order[0]
          );
        return;
      }

      // ── Short and self-paced courses: one request ──
      const res = await fetch("/api/curricula", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...baseBody,
          // Bootcamp
          ...(curriculumFormat === "bootcamp"
            ? {
                bootcamp_duration_weeks: Number(bootcampDurationWeeks),
                bootcamp_schedule: bootcampSchedule,
              }
            : {}),
          // Self-paced
          ...(curriculumFormat === "selfpaced"
            ? {
                selfpaced_modules: Number(selfpacedModules),
                selfpaced_hours_per_module: Number(selfpacedHoursPerModule),
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGenError(json.error || "Nothing was written. Please try again.");
        return;
      }
      finish(json.data as CurriculumDoc, ["The course"], json.attention ?? []);
    } catch {
      setGenError("The connection dropped. Refresh the page in two minutes to see what was saved, before you try again.");
    } finally {
      setGenerating(false);
      setGenProgress("");
    }
  }

  // ── Changing what is written ─────────────────────────────────────────────
  /**
   * Every change is made to the copy saved right now, not the one this page loaded a while
   * ago, so a change made in another tab or by the AI is not lost.
   */
  async function changeContent(
    change: (content: CurriculumContent) => CurriculumContent | null,
    done: string
  ): Promise<CurriculumContent | null> {
    if (!curriculum) return null;
    const id = curriculum.id;
    setSaving(true);
    try {
      const now = await fetch(`/api/curricula/${id}`, { cache: "no-store" });
      const latest = await now.json().catch(() => ({}));
      if (!now.ok) throw new Error(latest.error);
      const next = change(latest.data.content);
      if (!next) throw new Error("That part is no longer in this curriculum. Refresh the page to see what is there now.");
      const res = await fetch(`/api/curricula/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: next }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      const content: CurriculumContent = json.data?.content ?? next;
      const put = <T extends { id: string; content: any; version: number }>(row: T): T =>
        row.id === id ? { ...row, content, version: json.data?.version ?? row.version } : row;
      setCurriculum((prev) => (prev ? put(prev) : prev));
      setCurriculumList((prev) => prev.map(put));
      setAllCurricula((prev) => prev.map(put));
      toast.success(
        officialStatus.release && !curriculum.school_id
          ? `${done} Schools get it when you release it.`
          : done
      );
      return content;
    } catch (e: any) {
      toast.error(
        e?.message && !/fetch|network/i.test(e.message)
          ? e.message
          : "It was not saved. Check the internet and try again."
      );
      return null;
    } finally {
      setSaving(false);
    }
  }

  /** Pages for a part or a week that is already written. True when at least one was saved. */
  async function addPages(place: { year: number; term: number; week?: number }): Promise<boolean> {
    if (!curriculum) return false;
    const id = curriculum.id;
    const { doc, note } = await writePages(id, place);
    if (doc) {
      const put = <T extends { id: string; content: any; version: number }>(row: T): T => (row.id === id ? { ...row, ...doc } : row);
      setCurriculum((prev) => (prev ? put(prev) : prev));
      setCurriculumList((prev) => prev.map(put));
      setAllCurricula((prev) => prev.map(put));
      if (!note) toast.success(officialStatus.release && !curriculum.school_id ? "Saved. Schools get it when you release it." : "Saved.");
    }
    if (note) toast.error(note);
    return !!doc;
  }

  const saveWeek = async (place: WeekPlace, draft: WeekDraft) =>
    !!(await changeContent(
      (content) => replaceWeek(content, place, (week) => applyWeekDraft(week, draft)),
      "Week saved."
    ));

  async function saveDetails() {
    if (!details) return;
    const title = details.title.trim();
    const saved = await changeContent(
      (content) => ({
        ...content,
        description: details.note.trim() || null,
        terms: content.terms.map((t) =>
          title && yearOf(t) === activeYear && t.term === activeTerm ? { ...t, title } : t
        ),
      }),
      "Saved."
    );
    if (saved) setDetails(null);
  }

  /** The assistant's words for one week. They only fill the boxes; the person saves them. */
  async function askForWeek(place: WeekPlace, draft: WeekDraft, ask: WeekAsk): Promise<Partial<WeekDraft> | null> {
    if (!curriculum) return null;
    try {
      const res = await fetch("/api/ai/spine-regen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ curriculum_id: curriculum.id, ...place, ask, draft }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.suggestion) return json.suggestion;
      toast.error(json.error || "The assistant could not help just now. Please try again.");
    } catch {
      toast.error("The connection dropped. Please try again.");
    }
    return null;
  }

  /** Open the next lesson nobody has been taught, with a short review waiting to be saved. */
  function reviewInNextLesson(topics: string[]) {
    const today = todayLocal?.getTime() ?? 0;
    const entry = orderedWeeks.find(
      (row) =>
        !KIND_LABEL[weekKind(row.week as any, row.week.topic ?? "")] &&
        !taughtLabel(row.term, row.week.week) &&
        (row.starts === null || row.starts > today)
    );
    if (!entry) {
      toast.error("There is no lesson left to add it to. Write the next term first.");
      return;
    }
    setWeekStart(withReview(weekDraft(entry.week), topics));
    goToWeekEntry(entry);
  }

  /** A school's own copy, which can then differ from the one every school shares. */
  async function makeCopy() {
    if (!curriculum || !copyFor) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/curricula/${curriculum.id}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ school_id: copyFor }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 409) throw new Error(json.error);
      const id: string = res.status === 409 ? json.existing_id : json.data.id;
      setCopyFor(null);
      await loadCurriculum(curriculum.course_id, { year: activeYear, term: activeTerm }, id);
      void loadAllCurricula();
      toast.success(res.status === 409 ? "That school already has its own copy. Here it is." : "The copy is ready. The school sees it when you choose Show it to the school.");
    } catch (e: any) {
      toast.error(e?.message && !/fetch|network/i.test(e.message) ? e.message : "The copy was not made. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function removeClassPlan(plan: { id: string }, name: string) {
    if (!window.confirm(`Remove the plan for ${name}?\n\nIts lessons and teaching record for this term go with it. Work learners handed in is kept. This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/lesson-plans/${plan.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      setImplementationList((prev) => prev.filter((row) => row.id !== plan.id));
      toast.success("The class plan is removed.");
    } catch (e: any) {
      toast.error(e?.message && !/fetch|network/i.test(e.message) ? e.message : "It was not removed. Please try again.");
    }
  }

  /** Take out one term, or every term of a year. */
  async function removeTerms(what: "term" | "year") {
    setShowMenu(false);
    if (!curriculum) return;
    const goes = (t: CurriculumTerm) =>
      yearOf(t) === activeYear && (what === "year" || t.term === activeTerm);
    const going = allTerms.filter(goes);
    const count = going.reduce((sum, t) => sum + (t.weeks?.length ?? 0), 0);
    const name = what === "year" ? `Year ${activeYear}` : unitLabel(going[0]);
    if (
      !window.confirm(
        `Remove ${name} and its ${count} weeks?\n\nClasses keep the copy they are using. This cannot be undone.`
      )
    )
      return;
    const saved = await changeContent((content) => {
      const terms = content.terms.filter((t) => !goes(t));
      return terms.length ? { ...content, terms } : null;
    }, `${name} is removed.`);
    if (saved) showCurriculum({ ...curriculum, content: saved }, { year: activeYear });
  }

  /** Only a copy written for one school is shared here. The shared one is released. */
  async function shareCopy(next: boolean) {
    setShowMenu(false);
    if (!curriculum) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/curricula/${curriculum.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_visible_to_school: next }),
      });
      if (!res.ok) throw new Error();
      setCurriculum((prev) => (prev ? { ...prev, is_visible_to_school: next } : prev));
      toast.success(next ? "The school can see it now." : "The school can no longer see it.");
    } catch {
      toast.error("That was not changed. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // ── Printing ─────────────────────────────────────────────────────────────
  function openPrintOptions() {
    const written = Array.from(new Set(allTerms.map((t) => t.term)));
    setPrintOptions((o) => ({ ...o, terms: written.length ? written : [1, 2, 3] }));
    setShowPrintOptions(true);
  }

  function pdfFileName(title: string): string {
    const stem = `${title || "curriculum"}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `${stem || "curriculum"}.pdf`;
  }

  async function exportCurriculumPdf(mode: "overview" | "week" = "overview") {
    if (!curriculum) {
      toast.error("Select a curriculum before exporting.");
      return;
    }
    if (mode === "week" && !activeWeek) {
      toast.error("Select a week before exporting.");
      return;
    }

    setExportingPdf(true);
    try {
      const { default: jsPDF } = await import("jspdf");
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });
      const margin = 15;
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      let y = margin;

      // Always dark words on white paper, whatever colours the screen is using.
      const primaryRgb: [number, number, number] = [59, 111, 232];
      const bodyText: [number, number, number] = [17, 24, 39];
      const mutedText: [number, number, number] = [75, 85, 99];

      const addPageIfNeeded = (needed = 12) => {
        if (y + needed > pageHeight - margin) {
          doc.addPage();
          y = margin;
        }
      };
      const text = (
        value: string,
        size = 10,
        style: "normal" | "bold" = "normal",
        color: [number, number, number] = bodyText
      ) => {
        addPageIfNeeded(size * 0.8);
        doc.setFont("helvetica", style);
        doc.setFontSize(size);
        doc.setTextColor(...color);
        const lines = doc.splitTextToSize(value || "-", pageWidth - margin * 2);
        doc.text(lines, margin, y);
        y += lines.length * (size * 0.45) + 3;
      };
      const heading = (value: string) => {
        addPageIfNeeded(16);
        doc.setFillColor(...primaryRgb);
        doc.rect(margin, y, pageWidth - margin * 2, 8, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.text(value.toUpperCase(), margin + 3, y + 5.5);
        y += 12;
      };
      const bullets = (items?: string[]) => {
        if (!items?.length) {
          text("-", 9);
          return;
        }
        items.forEach((item) => text(`- ${item}`, 9));
      };

      const content = curriculum.content;
      const course =
        content?.course_title || selectedCourse?.title || "Curriculum";
      doc.setTextColor(...bodyText);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("RILLCOD TECHNOLOGIES", margin, y);
      y += 7;
      doc.setFontSize(9);
      doc.setTextColor(...mutedText);
      doc.text("Curriculum", margin, y);
      y += 8;
      doc.setDrawColor(...primaryRgb);
      doc.line(margin, y, pageWidth - margin, y);
      y += 10;

      text(
        mode === "week" && activeWeek
          ? activeWeek.topic
          : course,
        15,
        "bold"
      );
      text([selectedProgram?.name, curriculum.school_id ? curriculum.schools?.name : "For all schools"].filter(Boolean).join(", "), 9);
      if (mode === "week" && activeWeekIndex >= 0) text(`${course}, ${placeName(orderedWeeks[activeWeekIndex])}`, 10);

      if (mode === "week" && activeWeek) {
        for (const section of weekSections(weekDraft(activeWeek))) {
          text(section.title, 11, "bold");
          section.lines.forEach((line, i) =>
            text(section.kind === "list" ? `- ${line}` : section.kind === "steps" ? `${i + 1}. ${line}` : line, 10)
          );
          y += 2;
        }
      } else {
        if (printOptions.showOverview && content?.overview) {
          heading("About this course");
          text(content.overview, 9);
        }
        if (
          printOptions.showLearningOutcomes &&
          content?.learning_outcomes?.length
        ) {
          heading("What learners will be able to do");
          bullets(content.learning_outcomes);
        }
        (content?.terms ?? [])
          .filter((term) => printOptions.terms.includes(term.term))
          .forEach((term) => {
            heading(`${yearsAvailable.length > 1 ? `Year ${yearOf(term)}, ` : ""}${unitLabel(term)}`);
            if (term.objectives?.length) {
              text("What learners gain", 10, "bold");
              bullets(term.objectives);
            }
            (term.weeks ?? []).forEach((week) => {
              addPageIfNeeded(18);
              text(`Week ${week.week}: ${week.topic}`, 10, "bold");
              if (week.subtopics?.length) text(week.subtopics.join("; "), 9);
            });
          });
        if (
          printOptions.showAssessmentStrategy &&
          content?.assessment_strategy
        ) {
          heading("How learners are checked");
          text(content.assessment_strategy, 9);
        }
        if (printOptions.showMaterials && content?.materials_required?.length) {
          heading("Things needed");
          bullets(content.materials_required);
        }
        if (printOptions.showTools && content?.recommended_tools?.length) {
          heading("Tools");
          bullets(content.recommended_tools);
        }
      }

      const name = pdfFileName(
        mode === "week" && activeWeek
          ? `${course}-week-${activeWeek.week}`
          : `${course}-topics`
      );
      doc.save(name);
      toast.success("The PDF is in your downloads.");
    } catch {
      toast.error("The PDF could not be made. Please try again.");
    } finally {
      setExportingPdf(false);
    }
  }

  // ── Delete this curriculum version ──────────────────────────────────────
  async function handleDeleteCurriculum(targetId?: string, opts?: { force?: boolean }) {
    const id = targetId || curriculum?.id;
    if (!id) return;
    if (!opts?.force) {
      if (
        !window.confirm(
          `Delete every topic of ${curriculum?.content?.course_title || selectedCourse?.title || "this course"}?\n\nIf a class or a release still uses it, you will see which ones first.`
        )
      )
        return;
    }

    setDeleting(true);
    setDeleteError("");
    setBlockers(null);
    try {
      const qs = opts?.force ? "?force=1" : "";
      const res = await fetch(`/api/curricula/${id}${qs}`, {
        method: "DELETE",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && j?.can_force && !opts?.force) {
          // Show WHAT is holding it, not just how many. A confirm() full of counts
          // cannot be inspected, and the records it refers to are invisible from here.
          setDeleteError(j.error || "Delete blocked");
          setBlockersLoading(true);
          try {
            const depRes = await fetch(`/api/curricula/${id}/dependents`);
            const dep = await depRes.json().catch(() => null);
            setBlockers(depRes.ok && dep?.dependents ? dep : null);
          } catch {
            setBlockers(null);
          } finally {
            setBlockersLoading(false);
          }
          return;
        }
        throw new Error(j.error || "Failed to delete curriculum");
      }
      toast.success("The curriculum is deleted.");

      const newList = curriculumList.filter((c) => c.id !== id);
      setCurriculumList(newList);
      if (curriculum?.id === id) {
        showCurriculum(newList[0] ?? null, {});
      }
      setBlockers(null);
      setDeleteError("");
      void loadAllCurricula();
    } catch (e: any) {
      const msg = e.message || "Deletion failed";
      setDeleteError(msg);
      toast.error(msg, {
        duration: 9000,
        style: { maxWidth: "34rem" },
      });
    } finally {
      setDeleting(false);
    }
  }

  // ── Worked out from what is loaded ───────────────────────────────────────
  const allTerms: CurriculumTerm[] = useMemo(
    () => curriculum?.content?.terms ?? [],
    [curriculum?.content?.terms]
  );
  // Every course is counted in parts: a school may join in any term.
  const loadedFormat = String(curriculum?.content?.metadata?.format ?? "school");
  const isCohortFormat = ["online", "bootcamp", "selfpaced"].includes(loadedFormat);
    const unitLabel = (term: { term: number; title?: string }): string => {
    if (!isCohortFormat) return partName(term.term, programmeYear);
    const title = term.title?.trim().replace(/^(Week|Module|Part|Phase)\s+\d+\s*\W+\s*/i, "");
    return title ? `Part ${term.term}: ${title}` : `Part ${term.term}`;
  };
  const yearsAvailable = useMemo(
    () => Array.from(new Set(allTerms.map(yearOf))).sort((a, b) => a - b),
    [allTerms]
  );
  // Terms in the order they are taught: a course that begins in January runs January, May,
  // then September.
  const orderedTerms = useMemo(
    () =>
      allTerms
        .filter((t) => yearOf(t) === activeYear)
        .sort((a, b) =>
          isCohortFormat
            ? a.term - b.term
            : getProgrammeTerm(a.term, effectiveProgramStartTerm) -
              getProgrammeTerm(b.term, effectiveProgramStartTerm)
        ),
    [allTerms, activeYear, effectiveProgramStartTerm, isCohortFormat]
  );
  const weekTotal = allTerms.reduce((sum, t) => sum + (t.weeks?.length ?? 0), 0);
  const shownTerms = activeTerm === 0 ? orderedTerms : orderedTerms.filter((t) => t.term === activeTerm);
  const currentTermData = shownTerms.length === 1 ? shownTerms[0] : null;

  // One continuous run of weeks, so Previous and Next cross from one term to the next.
  // Dates go by the week's position in its term: some courses number weeks from 1 each
  // term and some straight through the year.
  const orderedWeeks = useMemo(
    () =>
      orderedTerms.flatMap((t) => {
        const session = effectiveAcademicYearForTerm(t.term, effectiveProgramStartTerm, effectiveSchoolAcademicYear);
        const begins = termWeekOneMonday(
          t.term,
          session,
          t.start_date || resolveTermDates(t.term, session, effectiveSchoolTermCalendar)?.start
        );
        const later =
          t.term === effectiveProgramStartTerm
            ? Math.max(0, Math.trunc(Number(calendarContext?.schedule?.entryWeek ?? 1) || 1) - 1)
            : 0;
        return [...(t.weeks ?? [])]
          .sort((a, b) => a.week - b.week)
          .map((week, index) => {
            // Dates belong to the first year. Later years depend on when each class gets there.
            const monday =
              begins && !isCohortFormat && activeYear === 1
                ? new Date(begins.getFullYear(), begins.getMonth(), begins.getDate() + (index + later) * 7)
                : null;
            const after = monday && new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
            return {
              term: t.term,
              week,
              dates: monday ? weekDates(monday) : "",
              starts: monday ? monday.getTime() : null,
              isNow: !!(todayLocal && monday && after && todayLocal >= monday && todayLocal < after),
            };
          });
      }),
    [
      orderedTerms,
      effectiveProgramStartTerm,
      effectiveSchoolAcademicYear,
      effectiveSchoolTermCalendar,
      calendarContext?.schedule?.entryWeek,
      isCohortFormat,
      activeYear,
      todayLocal,
    ]
  );
  const currentWeekEntry = orderedWeeks.find((entry) => entry.isNow) ?? null;

  const activeWeek = openWeek ? (findWeek(curriculum?.content, openWeek) as CurriculumWeek | null) : null;
  const activeWeekIndex = openWeek
    ? orderedWeeks.findIndex((e) => e.term === openWeek.term && e.week.week === openWeek.week)
    : -1;
  const goToWeekEntry = (entry: (typeof orderedWeeks)[number] | undefined | null) => {
    if (!entry) return;
    if (activeTerm !== 0) setActiveTerm(entry.term);
    setOpenWeek({ year: activeYear, term: entry.term, week: entry.week.week });
  };
  const placeName = (entry: (typeof orderedWeeks)[number], withDates = true) => {
    const t = orderedTerms.find((row) => row.term === entry.term);
    return `${t ? unitLabel(t) : ""}, week ${entry.week.week}${withDates && entry.dates ? `, ${entry.dates}` : ""}`;
  };

  /** From the release part to the topics that need work, or to writing them when there are none. */
  const openTopicsAt = (place: { year?: number; term?: number }) => {
    setView("topics");
    if (!place.term) return;
    const year = place.year ?? 1;
    showCurriculum(curriculum, { year, term: place.term });
    if (allTerms.some((t) => t.term === place.term && yearOf(t) === year)) return;
    openGenerateModal();
    setSelectedTerms([place.term]);
    setProgrammeYear(year as 1 | 2 | 3);
  };
  const openRelease = () => {
    setReleaseStart("release");
    setView("release");
  };
  /** A school's own copy is shown to that school, not released to everyone. */
  const releasing = view === "release" && !!curriculum && !curriculum.school_id;

  /** "Taught in 3 classes", or nothing: a week nobody has reached is not worth a label. */
  const taughtLabel = (term: number, week: number): string => {
    // Teaching records carry no course year, so they are only certain for the first.
    if (activeYear !== 1) return "";
    const row = tracking.find((t) => t.term_number === term && t.week_number === week);
    if (row?.status === "completed")
      return row.classes_taught
        ? `Taught in ${row.classes_taught} ${row.classes_taught === 1 ? "class" : "classes"}`
        : "Taught";
    return row?.status === "skipped" ? "Skipped" : "";
  };
  const skippedWeeks = tracking.flatMap((row) => {
    if (row.status !== "skipped") return [];
    const week = findWeek(curriculum?.content, { year: 1, term: row.term_number, week: row.week_number });
    return week?.topic ? [String(week.topic)] : [];
  });
  const thingsToCheck = checkCourse(curriculum?.content, (place) => {
    return `${isCohortFormat ? `Part ${place.term}` : partName(place.term, place.year)}, week ${place.week}`;
  }, selectedCourse?.title);
  const taughtCount = tracking.filter((t) => t.status === "completed").length;

  const facts = [
    curriculum?.school_id
      ? `Only for ${curriculum.schools?.name ?? "one school"}`
      : "For all schools",
    yearsAvailable.length > 1 ? `${yearsAvailable.length} years` : "",
    `${allTerms.length} part${allTerms.length === 1 ? "" : "s"}, ${weekTotal} weeks`,
    taughtCount > 0 ? `${taughtCount} ${taughtCount === 1 ? "week" : "weeks"} taught` : "",
  ].filter(Boolean);

  const coursesShown = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return programs
      .map((program) => ({
        program,
        courses: (program.courses ?? []).filter(
          (c) =>
            c.is_active !== false &&
            (!q || c.title.toLowerCase().includes(q) || program.name.toLowerCase().includes(q))
        ),
      }))
      .filter((row) => row.courses.length > 0);
  }, [programs, catalogQuery]);
  const writtenShown = coursesShown.flatMap(({ program, courses }) =>
    courses.filter((c) => writtenCourses.has(c.id)).map((course) => ({ program, course }))
  );

  /** Everything else: each course is in one list only. */
  const unwrittenShown = coursesShown
    .map((row) => ({ ...row, courses: row.courses.filter((c) => !writtenCourses.has(c.id)) }))
    .filter((row) => row.courses.length > 0);

  const scopeLabel =
    generateScope === "platform"
      ? "All schools"
      : assignedSchools.find((s) => s.id === generateScope)?.name ??
        "Selected school";
  const generationTargetCurriculum = curriculumList.find((item) =>
    generateScope === "platform"
      ? item.school_id == null
      : item.school_id === generateScope
  );
  /** Which terms would be new, written over, or left alone. */
  const writePlan = describeWriting({
    terms: generationTargetCurriculum?.content?.terms,
    format: curriculumFormat,
    selected: selectedTerms,
    year: programmeYear,
    labels: TERM_LABEL,
  });

  const readyTerms = selectedTerms.map((term) => ({
    term,
    name: partName(term, programmeYear),
    plan: readyRows.rows
      ? readyTerm(readyRows.rows, {
          programId: selectedProgram?.id,
          year: programmeYear,
          position: getProgrammeTerm(term, programStartTerm),
          weeks: Number(form.weeks_per_term) || 8,
        })
      : null,
  }));

  if (authLoading || (profileLoading && !profile)) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md space-y-3 px-4 py-16 text-center">
        <h1 className="text-lg font-bold text-foreground">The Academic Office writes the topics here</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          What each class learns this term is on the Scheme of Work page.
        </p>
        <Link href="/dashboard/scheme-of-work" className={MAIN_BUTTON}>
          Open the Scheme of Work
        </Link>
      </div>
    );
  }

  const courseButton = (program: Program, course: Course, showProgram: boolean) => {
    const isSelected = selectedCourse?.id === course.id;
    return (
      <button
        key={course.id}
        type="button"
        aria-current={isSelected ? "true" : undefined}
        onClick={() => selectCourse(program, course)}
        className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors ${
          isSelected ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block text-sm leading-5 ${isSelected ? "font-bold" : ""}`}>{course.title}</span>
          {showProgram && (
            <span className="block text-xs text-muted-foreground">
              {program.name}
              {released && !released.has(course.id) && " · not released yet"}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <>
      <div className="hidden print:block">
        <CurriculumOverviewPrintDoc
          curriculum={curriculum as any}
          programName={selectedProgram?.name}
          isActive
          options={printOptions}
        />
      </div>
      {/* Print Options Modal */}
      {showPrintOptions && curriculum && (
        <BodyPortal>
        <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/50 print:hidden">
          <div className="absolute inset-0" onClick={() => setShowPrintOptions(false)} />
          <div role="dialog" aria-modal="true" aria-label="Print the topics" className="relative bg-card border border-border rounded-t-2xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] w-full sm:max-w-sm shadow-2xl max-h-[90dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-foreground">Print the topics</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Choose what goes on the paper.
                </p>
              </div>
              <button
                onClick={() => setShowPrintOptions(false)}
                aria-label="Close"
                className="-mr-2 -mt-2 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Terms */}
            <div className="space-y-2 mb-4">
              <p className="text-sm font-bold text-foreground">
                {isCohortFormat ? "Which parts" : "Which terms"}
              </p>
              <div className="flex flex-wrap gap-3">
                {allTerms
                  .filter((t, i) => allTerms.findIndex((x) => x.term === t.term) === i)
                  .sort((a, b) => a.term - b.term)
                  .map((t) => (
                    <label
                      key={t.term}
                      className="flex min-h-9 cursor-pointer select-none items-center gap-2 text-sm text-foreground"
                    >
                      <input
                        type="checkbox"
                        className="rounded w-4 h-4 accent-primary"
                        checked={printOptions.terms.includes(t.term)}
                        onChange={(e) =>
                          setPrintOptions((o) => ({
                            ...o,
                            terms: e.target.checked
                              ? [...o.terms, t.term]
                              : o.terms.filter((x) => x !== t.term),
                          }))
                        }
                      />
                      {unitLabel(t)}
                    </label>
                  ))}
              </div>
            </div>

            {/* Sections */}
            <div className="space-y-2 mb-6">
              <p className="text-sm font-bold text-foreground">
                Also add
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4">
                {(
                  [
                    { key: "showOverview", label: "About the course" },
                    { key: "showLearningOutcomes", label: "What learners can do" },
                    {
                      key: "showAssessmentStrategy",
                      label: "How they are checked",
                    },
                    { key: "showMaterials", label: "Things needed" },
                    { key: "showTools", label: "Tools" },
                    {
                      key: "showApprovalSection",
                      label: "Space for signatures",
                    },
                  ] as { key: keyof PrintSectionOptions; label: string }[]
                ).map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex min-h-9 cursor-pointer select-none items-center gap-2 text-sm text-foreground"
                  >
                    <input
                      type="checkbox"
                      className="rounded w-4 h-4 accent-primary"
                      checked={!!printOptions[key]}
                      onChange={(e) =>
                        setPrintOptions((o) => ({
                          ...o,
                          [key]: e.target.checked,
                        }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  setShowPrintOptions(false);
                  void printWhenReady(window);
                }}
                disabled={printOptions.terms.length === 0}
                className={MAIN_BUTTON}
              >
                Print
              </button>
              <button
                onClick={() => {
                  setShowPrintOptions(false);
                  void exportCurriculumPdf("overview");
                }}
                disabled={printOptions.terms.length === 0}
                className={BUTTON}
              >
                Save as PDF
              </button>
            </div>
          </div>
        </div>
        </BodyPortal>
      )}

      {/* No min-h-screen or inner scrolling on phones: the dashboard shell is the only
          thing that scrolls there. A second scroll area traps touch. */}
      <div className={`flex flex-col bg-background text-foreground print:hidden mobile-page-root md:min-h-0 ${MOBILE_PAGE_BOTTOM}`}>
        <div className="shrink-0 border-b border-border bg-card">
          <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-base font-bold text-foreground">Curriculum builder</p>
              <p className="hidden text-sm text-muted-foreground sm:block">
                Write the topics once, release them to schools, then teach from Classes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {view === "topics" || view === "release" ? (
                  <button
                    type="button"
                    aria-expanded={coursesOpen}
                    aria-controls="curriculum-course-picker"
                    onClick={() => setCoursesOpen((v) => !v)}
                    className={`md:hidden ${BUTTON}`}
                  >
                    {coursesOpen ? "Close" : "Courses"}
                  </button>
              ) : (
                <button type="button" onClick={() => setView("topics")} className={BUTTON}>
                  Back to the topics
                </button>
              )}
            </div>
          </div>
        </div>

        {view === "library" && (
          <div className="mx-auto w-full max-w-[1800px] p-4 sm:p-6">
            <MasterCurriculumRoster
              curricula={allCurricula}
              isAdmin
              onRefresh={() => {
                void loadAllCurricula();
                if (selectedCourse) void loadCurriculum(selectedCourse.id, rememberedPlace(selectedCourse.id));
              }}
              onCreateCurriculum={() => {
                setView("topics");
                setCoursesOpen(true);
              }}
              onSelectCurriculum={(item) => {
                const program = programs.find((p) => (p.courses ?? []).some((c) => c.id === item.course_id));
                const course = program?.courses.find((c) => c.id === item.course_id);
                selectCourse(
                  program ?? null,
                  course ?? {
                    id: item.course_id,
                    title: item.content?.course_title || item.courses?.title || "Course",
                  },
                  { curriculumId: item.id }
                );
              }}
            />
          </div>
        )}

        {/* Course map: the whole course laid out on the dates of one school */}
        {view === "dates" && (
          <div className="mx-auto w-full max-w-[1800px] p-4 sm:p-6">
            <p className="mb-3 text-sm text-muted-foreground">
              These dates come from the school calendar.{" "}
              <Link href="/dashboard/settings?tab=academic-rules" className="font-bold text-primary hover:underline">
                Change the term dates
              </Link>
            </p>
            <CurriculumBuildingBlockInspector
              key={selectedCourse?.id ?? "none"}
              startCourseId={selectedCourse?.id}
              programs={programs}
              courses={programs.flatMap((p) => (p.courses ?? []).map((c) => ({ ...c, program_id: p.id })))}
              curricula={allCurricula}
              academicSession={effectiveSchoolAcademicYear}
              termCalendar={effectiveSchoolTermCalendar}
              academicTerms={calendarContext?.academicTerms}
              schedule={calendarContext?.schedule}
              schoolName={calendarContext?.selectedSchoolName}
              selectedSchoolId={calendarContext?.selectedSchoolId}
              schools={calendarContext?.schools ?? []}
              allowPlatformOption
              onChangeSchoolId={(sid) => setSelectedCalendarSchoolId(sid === "platform" ? "" : sid)}
              onSelectCourse={(program, course, place) =>
                selectCourse(program, course, place ? { place } : {})
              }
            />
          </div>
        )}

        {(view === "topics" || view === "release") && (
          <div className="flex w-full flex-1 flex-col md:min-h-0 md:flex-row">
            {/* ── Courses ── */}
            <aside
              id="curriculum-course-picker"
              aria-label="Courses"
              className={`${coursesOpen ? "flex max-h-[70dvh]" : "hidden"} w-full shrink-0 flex-col border-b border-border bg-card md:flex md:h-[calc(100dvh-var(--app-header-height,0px))] md:max-h-none md:w-64 md:border-b-0 md:border-r lg:w-72`}
            >
              <div className="relative p-3">
                <MagnifyingGlassIcon className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder="Find a course"
                  aria-label="Find a course"
                  className="min-h-11 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:text-sm"
                />
              </div>
              <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
                {coursesShown.length === 0 && !loadingPrograms && (
                  <p className="px-3 py-6 text-sm text-muted-foreground">
                    {catalogQuery.trim() ? `No course matches “${catalogQuery.trim()}”.` : "There are no courses yet."}
                  </p>
                )}
                {writtenShown.length > 0 && (
                  <div>
                    <p className="px-3 pb-1 text-xs font-bold text-muted-foreground">Written</p>
                    {writtenShown.map(({ program, course }) => courseButton(program, course, true))}
                  </div>
                )}
                {unwrittenShown.length > 0 && (
                  <div>
                    <p className="px-3 pb-1 text-xs font-bold text-muted-foreground">Not written yet</p>
                    {unwrittenShown.map(({ program, courses }) => {
                      const open = openPrograms.has(program.id) || !!catalogQuery.trim();
                      return (
                        <div key={program.id}>
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() =>
                              setOpenPrograms((prev) => {
                                const next = new Set(prev);
                                if (!next.delete(program.id)) next.add(program.id);
                                return next;
                              })
                            }
                            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-bold text-foreground hover:bg-muted"
                          >
                            <ChevronRightIcon className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
                            <span className="min-w-0 flex-1">{program.name}</span>
                            <span className="text-xs font-normal text-muted-foreground">{courses.length}</span>
                          </button>
                          {open && <div className="pl-4">{courses.map((course) => courseButton(program, course, false))}</div>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="shrink-0 border-t border-border p-2">
                <button type="button" onClick={() => setView("library")} className="min-h-11 w-full rounded-lg px-3 text-left text-sm font-bold text-primary hover:bg-muted">
                  Manage everything written ({allCurricula.length})
                </button>
              </div>
            </aside>

            {/* ── The course ── */}
            <main className="flex-1 md:h-[calc(100dvh-var(--app-header-height,0px))] md:overflow-y-auto">
              {loadError ? (
                <div className="flex flex-col items-center gap-4 px-4 py-16 text-center">
                  <ExclamationTriangleIcon className="h-8 w-8 text-rose-600 dark:text-rose-400" />
                  <p className="text-sm text-foreground">{loadError}</p>
                  <button
                    type="button"
                    onClick={() =>
                      selectedCourse
                        ? void loadCurriculum(selectedCourse.id, rememberedPlace(selectedCourse.id))
                        : void loadPrograms()
                    }
                    className={BUTTON}
                  >
                    Try again
                  </button>
                </div>
              ) : loadingCurr || loadingPrograms ? (
                <div className="mx-auto w-full max-w-4xl space-y-4 px-3 py-4 sm:px-6 sm:py-5" aria-busy="true">
                  <h1 className="text-xl font-bold text-foreground sm:text-2xl">{selectedCourse?.title ?? "Opening…"}</h1>
                  <div className="h-24 animate-pulse rounded-2xl bg-muted" />
                  <div className="h-96 animate-pulse rounded-2xl bg-muted" />
                </div>
              ) : !selectedCourse ? (
                <p className="px-4 py-16 text-center text-sm text-muted-foreground">Choose a course to begin.</p>
              ) : !curriculum || weekTotal === 0 ? (
                <div className="mx-auto max-w-xl space-y-4 px-4 py-12 text-center sm:py-20">
                  <p className="text-sm text-muted-foreground">{selectedProgram?.name}</p>
                  <h1 className="text-2xl font-bold text-foreground">{selectedCourse.title}</h1>
                  <p className="text-sm leading-6 text-muted-foreground">
                    No topics yet. The assistant writes them week by week. You can read and
                    change them before any school gets them.
                  </p>
                  <button type="button" onClick={openGenerateModal} className={MAIN_BUTTON}>
                    <SparklesIcon className="h-4 w-4" /> Write the curriculum
                  </button>
                </div>
              ) : (
                <div className="mx-auto w-full max-w-4xl space-y-4 px-3 py-4 sm:px-6 sm:py-5">
                    {deleteError && (
                      <div
                        role="alert"
                        className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200"
                      >
                        <p className="font-bold">It cannot be deleted yet</p>
                        <p className="mt-1 text-sm leading-6">{deleteError}</p>

                        {blockersLoading && (
                          <p className="mt-3 text-xs italic opacity-80">Looking for what still uses it…</p>
                        )}

                        {blockers && blockers.dependents.length > 0 && (
                          <div className="mt-3 space-y-2">
                            <p className="text-sm font-bold">
                              Still using it ({blockers.summary.total})
                            </p>
                            {blockers.dependents.map((d) => (
                              <div
                                key={`${d.kind}-${d.id}`}
                                className="rounded-xl border border-rose-500/25 bg-background/60 p-3"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-black text-foreground">{d.label}</p>
                                    <p className="mt-0.5 break-words text-[11px] text-muted-foreground">{d.detail}</p>
                                  </div>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                                      d.onCleanup === "unlinked"
                                        ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                        : d.onCleanup === "detached"
                                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                                          : "bg-rose-500/15 text-rose-700 dark:text-rose-200"
                                    }`}
                                  >
                                    {d.onCleanup === "unlinked"
                                      ? "stays released"
                                      : d.onCleanup === "detached"
                                        ? "kept"
                                        : "will be deleted"}
                                  </span>
                                </div>
                                {d.href && (
                                  <Link
                                    href={d.href}
                                    className="mt-2 inline-block text-[11px] font-bold text-primary hover:underline"
                                  >
                                    {d.kind === "official_edition"
                                      ? "Open it →"
                                      : d.kind === "teaching_plan"
                                        ? "Open this plan →"
                                        : d.kind === "school_adoption"
                                          ? "Open the release page →"
                                          : "Open this class →"}
                                  </Link>
                                )}
                              </div>
                            ))}
                            <p className="text-[11px] leading-5 opacity-90">
                              {blockers.summary.fully_safe
                                ? "Nothing taught will be lost. You can delete all of it."
                                : "Some of these hold real teaching records or topics schools are using now. Look at each one first. Deleting removes them too."}
                            </p>
                          </div>
                        )}

                                                  <button
                            type="button"
                            disabled={deleting}
                            onClick={() =>
                              {
                              if (window.confirm("Delete the curriculum and everything listed here? This cannot be undone."))
                                void handleDeleteCurriculum(curriculum.id, { force: true });
                            }
                            }
                            className="mt-3 min-h-11 rounded-xl border border-rose-400/40 px-3 text-sm font-bold text-rose-800 dark:text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
                          >
                            Delete all of it
                          </button>
                      </div>
                    )}

                  <section className="space-y-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm text-muted-foreground">{selectedProgram?.name}</p>
                        <h1 className="text-xl font-bold leading-tight text-foreground sm:text-2xl">
                          {curriculum.content.course_title || selectedCourse.title}
                        </h1>
                        <p className="mt-1 text-sm text-muted-foreground">{facts.join(" · ")}</p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={openGenerateModal} className={`flex-1 sm:flex-none ${releasing ? BUTTON : MAIN_BUTTON}`}>
                          <SparklesIcon className="h-4 w-4" /> Write more
                        </button>
                        <button type="button" onClick={openPrintOptions} className={BUTTON}>
                          <PrinterIcon className="h-4 w-4" /> Print
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            aria-haspopup="menu"
                            aria-expanded={showMenu}
                            onClick={() => setShowMenu((v) => !v)}
                            className={BUTTON}
                          >
                            More
                            <ChevronDownIcon className={`h-4 w-4 transition-transform ${showMenu ? "rotate-180" : ""}`} />
                          </button>
                          {showMenu && (
                            <>
                              <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                              <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-64 rounded-xl border border-border bg-card p-1.5 shadow-2xl">
                                {!isCohortFormat && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setShowMenu(false);
                                      setView("dates");
                                    }}
                                    className={MENU_ITEM}
                                  >
                                    <CalendarDaysIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                    See the dates for a school
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setShowMenu(false);
                                    setDetails({
                                      title: currentTermData?.title || (currentTermData ? unitLabel(currentTermData) : ""),
                                      note: curriculum.content.description ?? "",
                                    });
                                  }}
                                  className={MENU_ITEM}
                                >
                                  <PencilIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                  Change names and notes
                                </button>
                                {!curriculum.school_id && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setShowMenu(false);
                                      setCopyFor("");
                                    }}
                                    className={MENU_ITEM}
                                  >
                                    <DocumentDuplicateIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                    Make a copy for one school
                                  </button>
                                )}
                                {!!curriculum.school_id && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={saving}
                                    onClick={() => void shareCopy(!curriculum.is_visible_to_school)}
                                    className={MENU_ITEM}
                                  >
                                    {curriculum.is_visible_to_school ? (
                                      <LockClosedIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                    ) : (
                                      <EyeIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                    )}
                                    {curriculum.is_visible_to_school ? "Hide it from the school" : "Show it to the school"}
                                  </button>
                                )}
                                <div className="my-1 border-t border-border" />
                                {currentTermData && allTerms.length > 1 && (
                                  <button type="button" role="menuitem" disabled={saving} onClick={() => void removeTerms("term")} className={`${MENU_ITEM} text-rose-700 dark:text-rose-300`}>
                                    <TrashIcon className="h-4 w-4 shrink-0" /> Remove {isCohortFormat ? `Part ${activeTerm}` : unitLabel(currentTermData)}
                                  </button>
                                )}
                                {yearsAvailable.length > 1 && (
                                  <button type="button" role="menuitem" disabled={saving} onClick={() => void removeTerms("year")} className={`${MENU_ITEM} text-rose-700 dark:text-rose-300`}>
                                    <TrashIcon className="h-4 w-4 shrink-0" /> Remove Year {activeYear}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={deleting}
                                  onClick={() => {
                                    setShowMenu(false);
                                    void handleDeleteCurriculum();
                                  }}
                                  className={`${MENU_ITEM} text-rose-700 dark:text-rose-300`}
                                >
                                  <TrashIcon className="h-4 w-4 shrink-0" /> Delete the whole curriculum
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {curriculumList.length > 1 && (
                      <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        Showing the topics
                        <select
                          value={curriculum.id}
                          onChange={(e) => {
                            const doc = curriculumList.find((c) => c.id === e.target.value);
                            if (!doc) return;
                            setGenerateScope(doc.school_id ?? "platform");
                            showCurriculum(doc, { year: activeYear, term: activeTerm });
                          }}
                          className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground"
                        >
                          {curriculumList.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.school_id ? `only for ${c.schools?.name ?? "one school"}` : "for all schools"}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {!curriculum.school_id && (
                      <div role="tablist" aria-label="Topics or release" className="flex gap-5 border-b border-border">
                        {([["topics", "Topics"], ["release", "Release"]] as const).map(([part, label]) => (
                          <button
                            key={part}
                            type="button"
                            role="tab"
                            aria-selected={releasing === (part === "release")}
                            onClick={() => (part === "release" ? openRelease() : setView("topics"))}
                            className={`-mb-px min-h-11 border-b-2 px-1 text-sm font-bold transition-colors ${
                              releasing === (part === "release")
                                ? "border-primary text-primary"
                                : "border-transparent text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    {!releasing && (!curriculum.school_id || thingsToCheck.length > 0 || implementationList.length > 0 || skippedWeeks.length > 0) && (
                    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                    {!curriculum.school_id && (
                      <OfficialDirectionStatus
                        loading={officialStatus.loading}
                        release={officialStatus.release}
                        waiting={officialStatus.waiting}
                        onOpen={openRelease}
                        onWrite={openGenerateModal}
                      />
                    )}
                    {thingsToCheck.length > 0 && (
                      <details className="group">
                        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3.5 text-sm text-foreground [&::-webkit-details-marker]:hidden">
                          <span>
                            {thingsToCheck.length} {thingsToCheck.length === 1 ? "thing" : "things"} to check in the topics
                          </span>
                          <span className="font-bold text-primary group-open:hidden">Show</span>
                          <span className="hidden font-bold text-primary group-open:inline">Hide</span>
                        </summary>
                        <ul className="divide-y divide-border border-t border-border">
                          {thingsToCheck.map((row, index) => (
                            <li key={`${index}-${row.words}`}>
                              <button type="button" onClick={() => showCurriculum(curriculum, row.place)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm text-foreground hover:bg-muted">
                                {row.words}
                                <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}

                    {implementationList.length > 0 && (
                      <details className="group">
                        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3.5 text-sm text-foreground [&::-webkit-details-marker]:hidden">
                          <span>
                            {implementationList.length} class{implementationList.length === 1 ? " uses" : "es use"} these topics
                          </span>
                          <span className="font-bold text-primary group-open:hidden">Show</span>
                          <span className="hidden font-bold text-primary group-open:inline">Hide</span>
                        </summary>
                        <ul className="divide-y divide-border border-t border-border">
                          {implementationList.map((plan: any) => {
                            const klass = Array.isArray(plan.classes) ? plan.classes[0] : plan.classes;
                            const name = klass?.name ?? "No class chosen";
                            return (
                              <ClassProgress
                                key={plan.id}
                                classId={klass?.id ?? null}
                                name={name}
                                term={plan.term}
                                courseId={curriculum.course_id}
                                href={klass?.id ? buildClassTeachingHref({ classId: klass.id, courseId: curriculum.course_id }) : null}
                                onReview={reviewInNextLesson}
                                onRemove={() => void removeClassPlan(plan, name)}
                              />
                            );
                          })}
                        </ul>
                      </details>
                    )}

                    {skippedWeeks.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-x-4 px-3.5 py-1.5 text-sm">
                        <p className="min-w-0 flex-1 basis-60 py-1.5 leading-6 text-foreground">
                          <strong>Skipped so far:</strong> {skippedWeeks.join(", ")}
                        </p>
                        <button type="button" onClick={() => reviewInNextLesson(skippedWeeks)} className="min-h-11 font-bold text-primary hover:underline">
                          Add to the next lesson
                        </button>
                      </div>
                    )}
                    </div>
                    )}
                  </section>

                  {releasing ? (
                    <ReleaseWorkspace
                      key={`${curriculum.id}-${releaseStart}`}
                      curriculumId={curriculum.id}
                      courseId={curriculum.course_id}
                      isAdmin={isAdmin}
                      courseTitle={curriculum.content.course_title || selectedCourse.title}
                      start={releaseStart}
                      onOpenTopics={openTopicsAt}
                      onReleased={() => setReleaseTurn((turn) => turn + 1)}
                      onTopicsChanged={() => void refreshTopics(curriculum.id)}
                    />
                  ) : (
                  <>

                  {/* ── Which term ── */}
                  <div className="flex flex-wrap items-center gap-2">
                    {yearsAvailable.length > 1 && (
                      <select
                        value={activeYear}
                        onChange={(e) => showCurriculum(curriculum, { year: Number(e.target.value) })}
                        aria-label="Year of the course"
                        className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground"
                      >
                        {yearsAvailable.map((year) => (
                          <option key={year} value={year}>
                            Year {year}
                          </option>
                        ))}
                      </select>
                    )}
                    <div role="tablist" aria-label="Terms" className="flex min-w-0 max-w-full overflow-x-auto rounded-xl bg-muted p-1 [scrollbar-width:none] sm:gap-1 [&::-webkit-scrollbar]:hidden">
                      {[...orderedTerms.map((t) => ({ term: t.term, label: unitLabel(t) })), ...(orderedTerms.length > 1 ? [{ term: 0, label: isCohortFormat ? "All" : "Whole year" }] : [])].map((tab) => (
                        <button
                          key={tab.term}
                          type="button"
                          role="tab"
                          aria-selected={activeTerm === tab.term}
                          onClick={() => {
                            setActiveTerm(tab.term);
                            setDetails(null);
                          }}
                          className={`min-h-10 whitespace-nowrap rounded-lg px-2 text-[13px] sm:px-3 sm:text-sm font-bold transition-colors ${
                            activeTerm === tab.term
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    {currentWeekEntry && (
                      <button type="button" onClick={() => goToWeekEntry(currentWeekEntry)} className="min-h-11 px-2 text-sm font-bold text-primary hover:underline">
                        Open this week
                      </button>
                    )}
                  </div>

                  {details && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveDetails();
                      }}
                      className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2"
                    >
                      {currentTermData && (
                        <label className="text-sm font-bold text-foreground">
                          Name of this part
                          <input
                            autoFocus
                            value={details.title}
                            onChange={(e) => setDetails({ ...details, title: e.target.value })}
                            className={`mt-1.5 min-h-11 font-normal ${INPUT_CLS}`}
                          />
                        </label>
                      )}
                      <label className="text-sm font-bold text-foreground sm:col-span-2">
                        Office note
                        <textarea
                          rows={2}
                          value={details.note}
                          placeholder="For example: what changed, and why"
                          onChange={(e) => setDetails({ ...details, note: e.target.value })}
                          className={`mt-1.5 font-normal ${INPUT_CLS}`}
                        />
                      </label>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <button type="button" onClick={() => setDetails(null)} className={BUTTON}>
                          Cancel
                        </button>
                        <button type="submit" disabled={saving} className={MAIN_BUTTON}>
                          {saving ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </form>
                  )}

                  {isAdmin && activeTerm !== 0 && currentTermData && (
                    <PartBook
                      key={`${activeYear}-${activeTerm}`}
                      weeks={currentTermData.weeks}
                      course={selectedCourse.title}
                      grade={String((curriculum.content.metadata as { grade_level?: string } | undefined)?.grade_level ?? "")}
                      part={unitLabel(currentTermData)}
                      onWrite={() => addPages({ year: activeYear, term: activeTerm })}
                    />
                  )}

                  {/* ── The weeks. One tap opens a week to read or change it. ── */}
                  {shownTerms.map((term) => {
                    const own = term.title?.trim();
                    const heading = activeTerm === 0 ? unitLabel(term) : "";
                    const name = own && own !== unitLabel(term) && !isCohortFormat ? own : "";
                    return (
                      <section key={`${activeYear}-${term.term}`} className="space-y-2">
                        {(heading || name) && (
                          <h2 className="px-1 text-base font-bold text-foreground">
                            {heading}
                            {heading && name ? ": " : ""}
                            {name}
                          </h2>
                        )}
                        {term.objectives?.length > 0 && activeTerm !== 0 && (
                          <details className="group px-1 text-sm">
                            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-muted-foreground [&::-webkit-details-marker]:hidden">
                              What learners gain this part{" "}
                              <span className="font-bold text-primary group-open:hidden">Show</span>
                              <span className="hidden font-bold text-primary group-open:inline">Hide</span>
                            </summary>
                            <ul className="mt-1.5 list-disc space-y-1 pl-5 leading-6 text-foreground/85">
                              {term.objectives.map((goal, i) => (
                                <li key={i}>{goal}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <ol className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                          {orderedWeeks
                            .filter((entry) => entry.term === term.term)
                            .map((entry) => {
                              const { week } = entry;
                              const kind = KIND_LABEL[weekKind(week as any, week.topic ?? "")];
                              const taught = taughtLabel(entry.term, week.week);
                              const points = week.subtopics ?? [];
                              return (
                                <li key={week.week}>
                                  <button
                                    type="button"
                                    onClick={() => goToWeekEntry(entry)}
                                    className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/60 sm:px-4 ${entry.isNow ? "bg-emerald-500/10" : ""}`}
                                  >
                                    <span
                                      aria-label={`Week ${week.week}`}
                                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold text-foreground"
                                    >
                                      {week.week}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-[15px] font-bold leading-5 text-foreground">{week.topic || "No topic yet"}</span>
                                      {points.length > 0 && (
                                        <span className="mt-0.5 line-clamp-2 text-sm leading-5 text-muted-foreground">{points.join(" · ")}</span>
                                      )}
                                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground empty:hidden">
                                        {entry.isNow && <strong className="text-emerald-700 dark:text-emerald-400">This week</strong>}
                                        {entry.dates && <span>{entry.dates}</span>}
                                        {kind && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-bold text-amber-950 dark:text-amber-100">{kind}</span>}
                                        {taught && (
                                          <span className={`font-bold ${taught === "Skipped" ? "text-amber-800 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400"}`}>{taught}</span>
                                        )}
                                        {!hasLesson(week) && <span className="font-bold text-amber-800 dark:text-amber-300">No lesson yet</span>}
                                      </span>
                                    </span>
                                    <ChevronRightIcon className="mt-2 h-4 w-4 shrink-0 text-muted-foreground" />
                                  </button>
                                </li>
                              );
                            })}
                        </ol>
                      </section>
                    );
                  })}

                  {(
                    <details className="group rounded-2xl border border-border bg-card">
                      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
                        About this course
                        <ChevronDownIcon className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="space-y-4 border-t border-border p-4 text-sm leading-6 text-foreground/85">
                        <p className="text-muted-foreground">
                          Saved {curriculum.version} {curriculum.version === 1 ? "time" : "times"}.
                          {curriculum.content.description && <> Office note: {curriculum.content.description}</>}
                        </p>
                        {curriculum.content.overview && <p className="whitespace-pre-line">{curriculum.content.overview}</p>}
                        {(
                          [
                            ["What learners will be able to do", curriculum.content.learning_outcomes],
                            ["Things needed", [...(curriculum.content.materials_required ?? []), ...(curriculum.content.recommended_tools ?? [])]],
                          ] as [string, string[] | undefined][]
                        ).map(
                          ([title, items]) =>
                            !!items?.length && (
                              <div key={title}>
                                <h3 className="font-bold text-foreground">{title}</h3>
                                <ul className="mt-1 list-disc space-y-1 pl-5">
                                  {Array.from(new Set(items)).map((item) => (
                                    <li key={item}>{item}</li>
                                  ))}
                                </ul>
                              </div>
                            )
                        )}
                      </div>
                    </details>
                  )}
                  </>
                  )}
                </div>
              )}
            </main>
          </div>
        )}

        {activeWeek && openWeek && activeWeekIndex >= 0 && view === "topics" && (() => {
          const entry = orderedWeeks[activeWeekIndex];
          const before = orderedWeeks[activeWeekIndex - 1];
          const after = orderedWeeks[activeWeekIndex + 1];
          const course = curriculum?.content.course_title || selectedCourse?.title || "Course";
          return (
            <WeekWindow
              week={activeWeek}
              where={placeName(entry)}
              taught={taughtLabel(entry.term, activeWeek.week)}
              canEdit={isAdmin}
              onSave={(draft) => saveWeek(openWeek, draft)}
              onAskAI={(draft, ask) => askForWeek(openWeek, draft, ask)}
              onWritePage={() => addPages(openWeek)}
              start={weekStart}
              onWriteTerm={() => {
                setOpenWeek(null);
                setWeekStart(null);
                openGenerateModal();
                setSelectedTerms([entry.term]);
                setProgrammeYear(activeYear as 1 | 2 | 3);
              }}
              onClose={() => {
                setOpenWeek(null);
                setWeekStart(null);
              }}
              onPrint={() => printHtml(weekSheetHTML({ course, where: placeName(entry), week: activeWeek }))}
              onPdf={() => void exportCurriculumPdf("week")}
              pdfBusy={exportingPdf}
              previous={before ? { label: placeName(before, false), topic: before.week.topic } : null}
              next={after ? { label: placeName(after, false), topic: after.week.topic, draft: weekDraft(after.week) } : null}
              onStep={(direction) => goToWeekEntry(direction === "next" ? after : before)}
            />
          );
        })()}

        {copyFor !== null && curriculum && (
          <BodyPortal>
            <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 sm:items-center print:hidden">
              <div className="absolute inset-0" onClick={() => !saving && setCopyFor(null)} />
              <div role="dialog" aria-modal="true" aria-label="Make a copy for one school" className="relative w-full space-y-4 rounded-t-2xl border border-border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl">
                <h2 className="text-base font-bold text-foreground">Make a copy for one school</h2>
                <p className="text-sm leading-6 text-muted-foreground">
                  Only when a school needs different topics. The copy stays separate, so later changes to the shared topics do not reach it.
                </p>
                <select autoFocus aria-label="School" value={copyFor} onChange={(e) => setCopyFor(e.target.value)} className={`min-h-11 ${SELECT_CLS}`}>
                  <option value="">Choose the school</option>
                  {assignedSchools.map((school) => (
                    <option key={school.id} value={school.id}>
                      {school.name}
                      {curriculumList.some((c) => c.school_id === school.id) ? " (has its own copy)" : ""}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={saving} onClick={() => setCopyFor(null)} className={BUTTON}>
                    Cancel
                  </button>
                  <button type="button" disabled={saving || !copyFor} onClick={() => void makeCopy()} className={MAIN_BUTTON}>
                    {curriculumList.some((c) => c.school_id === copyFor) ? "Open its copy" : saving ? "Copying…" : "Make the copy"}
                  </button>
                </div>
              </div>
            </div>
          </BodyPortal>
        )}

        {/* ── Generate Modal — bottom-sheet on mobile, centered on sm+ ── */}
        {showGenerate && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4">
            <div role="dialog" aria-modal="true" className="bg-card border border-border w-full sm:max-w-lg sm:rounded-xl rounded-t-2xl flex flex-col max-h-[92dvh]">
              <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
                <div>
                  <h2 className="font-black flex items-center gap-2">
                    <SparklesIcon className="w-4 h-4 text-primary" />
                    {writeDone ? "Written and saved" : generating ? "Writing…" : generationTargetCurriculum ? "Write more topics" : "Write the curriculum"}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {selectedCourse?.title}
                  </p>
                </div>
                <button
                  onClick={() => setShowGenerate(false)}
                  disabled={generating}
                  aria-label="Close"
                  className="p-1.5 hover:bg-muted rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <XMarkIcon className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>
              {(generating || writeDone) && (
                <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
                  {writeDone ? (
                    <>
                      <p className="flex gap-2 text-sm leading-6 text-foreground">
                        <CheckCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          <strong>{writeDone.written.join(" and ")}</strong> {writeDone.written.length === 1 ? "is" : "are"} written.
                          {writeDone.canRelease ? " Read the topics and change what you like. Schools get them only when you release them." : " Read the topics and change what you like."}
                        </span>
                      </p>
                      {writeDone.attention.length > 0 && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6 text-amber-800 dark:text-amber-200">
                          <strong>Please look at {writeDone.attention.length === 1 ? "this" : "these"}:</strong>
                          <ul className="mt-1 list-disc space-y-1 pl-5">
                            {writeDone.attention.slice(0, 6).map((message) => (
                              <li key={message}>{message}</li>
                            ))}
                          </ul>
                          {writeDone.attention.length > 6 && <p className="mt-1">And {writeDone.attention.length - 6} more small things.</p>}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {writeSteps.length > 0 ? (
                        <ul className="space-y-2">
                          {writeSteps.map((step) => (
                            <li key={step.term} className="flex min-h-12 items-center gap-3 rounded-xl border border-border px-3 text-sm">
                              {step.state === "written" ? (
                                <CheckCircleIcon className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              ) : step.state === "writing" || step.state === "pages" ? (
                                <ArrowPathIcon className="h-5 w-5 shrink-0 animate-spin text-primary" />
                              ) : (
                                <ClockIcon className="h-5 w-5 shrink-0 text-muted-foreground" />
                              )}
                              <span className="flex-1 font-bold text-foreground">{TERM_LABEL[step.term]}</span>
                              <span className="text-muted-foreground">
                                {step.state === "written" ? "Saved" : step.state === "writing" ? "Writing the lessons" : step.state === "pages" ? "Writing the activity book" : "Next"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="flex items-center gap-2 text-sm text-foreground">
                          <ArrowPathIcon className="h-5 w-5 shrink-0 animate-spin text-primary" />
                          {genProgress || "Writing the course…"}
                        </p>
                      )}
                      <p className="text-sm leading-6 text-muted-foreground">
                        {writeSteps.length > 0
                          ? "Each part can take two or three minutes. It is checked for missing weeks and repeated topics, then saved. Please keep this page open."
                          : "This can take a few minutes. Please keep this page open."}
                      </p>
                    </>
                  )}
                </div>
              )}
              {/* Scrollable body */}
              <div className={`p-5 space-y-5 overflow-y-auto flex-1 ${generating || writeDone ? "hidden" : ""}`}>
                {/* What this will do, in one line, before any choice. */}
                <p className="text-sm leading-6 text-foreground">
                  {curriculumFormat === "school" ? (
                    <>
                      Writes <strong>{writePlan.terms}</strong>, {form.weeks_per_term} weeks{selectedTerms.length > 1 ? " each" : ""}, for {form.grade_level}.
                      {writePlan.kept.length > 0 && <> {writePlan.kept.join(" and ")} {writePlan.kept.length === 1 ? "stays" : "stay"} as {writePlan.kept.length === 1 ? "it is" : "they are"}.</>}
                    </>
                  ) : (
                    <>Writes a full {curriculumFormat === "bootcamp" ? "bootcamp" : curriculumFormat === "online" ? "online" : "self-paced"} course for {form.grade_level}.</>
                  )}
                </p>
                {writePlan.replaced.length > 0 && (
                  <div role="alert" className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6 text-amber-800 dark:text-amber-200">
                    <ExclamationTriangleIcon className="mt-1 h-4 w-4 shrink-0" />
                    <span>
                      <strong>{writePlan.replaced.join(" and ")}</strong> {writePlan.replaced.length === 1 ? "is" : "are"} already written. This writes over {writePlan.replaced.length === 1 ? "it" : "them"}. Classes keep the copy they are using.
                    </span>
                  </div>
                )}
                {/* ── Format-specific options ── */}
                {curriculumFormat === "school" && (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-semibold text-foreground">
                          Which terms?
                        </label>
                      </div>
                      <div className="flex gap-2">
                        {([1, 2, 3] as const).map((t) => {
                          const isCurrentCalendarTerm = t === getCurrentTerm();
                          const isSelected = selectedTerms.includes(t);
                          return (
                            <button
                              key={t}
                              type="button"
                              onClick={() => toggleTerm(t)}
                              aria-pressed={isSelected}
                              className={`min-h-[4.5rem] flex-1 rounded-xl border px-2 py-2.5 text-center transition-colors ${
                                isSelected
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background text-foreground border-border hover:border-primary/40"
                              }`}
                            >
                              <span className="block text-sm font-bold">{TERM_LABEL[t]}</span>
                              <span className="mt-0.5 block text-xs opacity-80">
                                {generationTargetCurriculum?.content?.terms?.some(
                                  (row) => row.term === t && (row.year ?? 1) === programmeYear && row.weeks?.length
                                )
                                  ? "Written"
                                  : "Not written"}
                                {isCurrentCalendarTerm ? ", now" : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {curriculumFormat === "bootcamp" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Duration
                        </label>
                        <select
                          value={bootcampDurationWeeks}
                          onChange={(e) =>
                            setBootcampDurationWeeks(e.target.value)
                          }
                          className={SELECT_CLS}
                        >
                          {["1", "2", "3", "4", "6", "8", "10", "12"].map(
                            (w) => (
                              <option key={w} value={w}>
                                {w} week{Number(w) > 1 ? "s" : ""}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Schedule
                        </label>
                        <select
                          value={bootcampSchedule}
                          onChange={(e) =>
                            setBootcampSchedule(e.target.value as any)
                          }
                          className={SELECT_CLS}
                        >
                          <option value="fulltime">
                            Full-time (5 days/week)
                          </option>
                          <option value="parttime">
                            Part-time (3 days/week)
                          </option>
                          <option value="weekend">
                            Weekend only (Sat + Sun)
                          </option>
                          <option value="evening">
                            Evening (3 evenings/week)
                          </option>
                        </select>
                      </div>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {bootcampDurationWeeks} week
                      {Number(bootcampDurationWeeks) > 1 ? "s" : ""} ·{" "}
                      {bootcampSchedule === "fulltime"
                        ? "5 lessons a week"
                        : bootcampSchedule === "parttime"
                        ? "3 lessons a week"
                        : bootcampSchedule === "weekend"
                        ? "2 lessons a week"
                        : "3 evenings a week"}{" "}
                      ·{" "}
                      <strong className="text-foreground">
                        {Number(bootcampDurationWeeks) *
                          (bootcampSchedule === "fulltime"
                            ? 5
                            : bootcampSchedule === "parttime" ||
                              bootcampSchedule === "evening"
                            ? 3
                            : 2)}{" "}
                        lessons in all
                      </strong>
                      . Learners build something every time.
                    </p>
                  </div>
                )}

                {curriculumFormat === "online" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Duration
                        </label>
                        <select
                          value={onlineDurationWeeks}
                          onChange={(e) =>
                            setOnlineDurationWeeks(e.target.value)
                          }
                          className={SELECT_CLS}
                        >
                          {["4", "6", "8", "10", "12", "16", "20", "24"].map(
                            (w) => (
                              <option key={w} value={w}>
                                {w} weeks
                              </option>
                            )
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Lessons a week
                        </label>
                        <select
                          value={onlineSessionsPerWeek}
                          onChange={(e) =>
                            setOnlineSessionsPerWeek(e.target.value)
                          }
                          className={SELECT_CLS}
                        >
                          {["1", "2", "3", "4", "5"].map((n) => (
                            <option key={n} value={n}>
                              {n} lesson{Number(n) > 1 ? "s" : ""} a week
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {onlineDurationWeeks} weeks × {onlineSessionsPerWeek}{" "}
                      lessons ={" "}
                      <strong className="text-foreground">
                        {Number(onlineDurationWeeks) *
                          Number(onlineSessionsPerWeek)}{" "}
                        lessons in all
                      </strong>
                      .
                    </p>
                  </div>
                )}

                {curriculumFormat === "selfpaced" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Number of parts
                        </label>
                        <select
                          value={selfpacedModules}
                          onChange={(e) => setSelfpacedModules(e.target.value)}
                          className={SELECT_CLS}
                        >
                          {["3", "4", "5", "6", "8", "10", "12"].map((n) => (
                            <option key={n} value={n}>
                              {n} parts
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Hours for each part
                        </label>
                        <select
                          value={selfpacedHoursPerModule}
                          onChange={(e) =>
                            setSelfpacedHoursPerModule(e.target.value)
                          }
                          className={SELECT_CLS}
                        >
                          {["1", "2", "3", "4", "6", "8"].map((h) => (
                            <option key={h} value={h}>
                              {h} hour{Number(h) > 1 ? "s" : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {selfpacedModules} parts × {selfpacedHoursPerModule} hours
                      ={" "}
                      <strong className="text-foreground">
                        {Number(selfpacedModules) *
                          Number(selfpacedHoursPerModule)}{" "}
                        total hours
                      </strong>
                      . Learners go at their own speed.
                    </p>
                  </div>
                )}

                {/* ── Common: grade + topic ── */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-sm font-semibold text-foreground block mb-1.5">
                      {curriculumFormat === "bootcamp" ||
                      curriculumFormat === "online" ||
                      curriculumFormat === "selfpaced"
                        ? "Who is it for?"
                        : "Class"}
                    </label>
                    <select
                      value={form.grade_level}
                      onChange={(e) => setGradeForCurrentScope(e.target.value)}
                      className={SELECT_CLS}
                    >
                      <option value="General">General audience</option>
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                      {GRADE_LEVEL_OPTIONS.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-foreground block mb-1.5">
                      Main focus{" "}
                      <span className="font-normal text-muted-foreground">
                        (optional)
                      </span>
                    </label>
                    <input
                      value={form.subject_area}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, subject_area: e.target.value }))
                      }
                      placeholder="e.g. Python, Robotics, Web dev, AI basics"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                {/* ── Notes ── */}
                <div>
                  <label className="text-sm font-semibold text-foreground block mb-1.5">
                    Anything to keep in mind{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <textarea
                    value={form.notes}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, notes: e.target.value }))
                    }
                    placeholder={
                      curriculumFormat === "bootcamp"
                        ? "For example: learners bring laptops, parents come on the last day"
                        : curriculumFormat === "online"
                        ? "For example: many learners join with a phone"
                        : curriculumFormat === "selfpaced"
                        ? "For example: learners are adults who work, add short quizzes"
                        : "For example: learners share 10 laptops, no lesson in week 5"
                    }
                    rows={2}
                    className={INPUT_CLS + " resize-none"}
                  />
                </div>

                {/* ── Where the topics come from ── */}
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-foreground">Where should the topics come from?</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ["assistant", "The assistant"],
                        ["ready", "Our ready topics"],
                        ["pdf", "My document"],
                      ] as const
                    )
                      .filter(([key]) => key !== "ready" || curriculumFormat === "school")
                      .map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={startFrom === key}
                          onClick={() => {
                            setStartFrom(key);
                            setGenError("");
                          }}
                          className={`min-h-12 rounded-xl border px-2 text-sm font-bold leading-5 transition-colors ${
                            startFrom === key
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:border-primary/40"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                  </div>
                  {startFrom === "ready" && curriculumFormat === "school" && (
                    <ReadyTopics
                      track={track}
                      onTrack={(next) => {
                        setTrack(next);
                        setGenError("");
                      }}
                      terms={readyTerms}
                      loading={!readyRows.rows && !readyRows.failed && track !== null}
                      failed={readyRows.failed}
                      onRetry={readyRows.retry}
                      onUse={() => void generate(true)}
                    />
                  )}
                  {startFrom === "pdf" && (sourceName ? (
                    <div className="flex items-center gap-2 px-3 py-2 bg-violet-500/10 border border-violet-500/25 rounded-xl">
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
                        className="min-h-11 px-2 text-sm font-bold text-primary hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <label
                      className={`flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-dashed rounded-xl cursor-pointer transition-all text-center ${
                        extractingPdf
                          ? "border-violet-500/30 bg-violet-500/5"
                          : "border-border hover:border-violet-500/40 hover:bg-violet-500/5"
                      }`}
                    >
                      <span className="text-sm">📄</span>
                      <span className="text-xs font-bold text-muted-foreground">
                        {extractingPdf
                          ? extractMsg || "Reading…"
                          : "Choose a file or photos. The course will follow it."}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        accept={ACCEPTED_DOCUMENT_EXTENSIONS}
                        multiple
                        disabled={extractingPdf}
                        onChange={(e) => {
                          void readSource([...(e.target.files ?? [])]);
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                  ))}
                  {startFrom === "pdf" && !sourceName && (
                    <p className="text-sm leading-6 text-muted-foreground">
                      A Word, PDF, PowerPoint or Excel file, a scan, or photos of a book. It works for any subject.
                    </p>
                  )}
                </div>

                <details open={showSchoolScopeException || undefined} className="rounded-xl border border-border">
                  <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-bold text-foreground">
                    More options
                  </summary>
                  <div className="space-y-4 border-t border-border p-4">
                {/* ── Delivery format ── */}
                <div>
                  <label className="text-sm font-semibold text-foreground block mb-1.5">
                    Kind of course
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        {
                          key: "school",
                          label: "School",
                          sub: "Follows the school terms",
                        },
                        {
                          key: "bootcamp",
                          label: "Bootcamp",
                          sub: "Short holiday course",
                        },
                        {
                          key: "online",
                          label: "Online",
                          sub: "Live classes on the internet",
                        },
                        {
                          key: "selfpaced",
                          label: "Self-paced",
                          sub: "Learners study alone",
                        },
                      ] as const
                    ).map(({ key, label, sub }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCurriculumFormat(key)}
                        aria-pressed={curriculumFormat === key}
                        className={`min-h-11 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          curriculumFormat === key
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-primary/40 hover:text-foreground"
                        }`}
                      >
                        <div className="text-sm font-bold">{label}</div>
                        <div className="mt-0.5 text-xs leading-snug opacity-80">
                          {sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                    {curriculumFormat === "school" && (
                      <div className="space-y-3">
                    {/* Programme Year */}
                    <div>
                      <label className="text-sm font-semibold text-foreground block mb-1.5">
                        Which year of the course?
                      </label>
                      <select
                        value={programmeYear}
                        onChange={(e) =>
                          setProgrammeYear(Number(e.target.value) as 1 | 2 | 3)
                        }
                        className={SELECT_CLS}
                      >
                        <option value={1}>
                          First year: starting out
                        </option>
                        <option value={2}>
                          Second year: builds on the first
                        </option>
                        <option value={3}>
                          Third year: advanced
                        </option>
                      </select>
                      {programmeYear > 1 && (
                        <p className="mt-1.5 text-xs leading-5 text-amber-700 dark:text-amber-300">
                          Year {programmeYear} builds on what learners did before. The
                          earlier terms stay as they are.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-sm font-semibold text-foreground block mb-1.5">
                          Weeks in a term
                        </label>
                        <select
                          value={form.weeks_per_term}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              weeks_per_term: e.target.value,
                            }))
                          }
                          className={SELECT_CLS}
                        >
                          {["8", "10", "12"].map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col justify-end">
                        <p className="text-xs leading-5 text-muted-foreground">
                          Tests in weeks 3 and 6. Project and exam in week {form.weeks_per_term}.
                        </p>
                      </div>
                    </div>
                      </div>
                    )}
                {isAdmin && (
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-foreground">
                      Who is it for?
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => syncScopeToCurriculum("platform")}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          generateScope === "platform"
                            ? "border-primary/50 bg-primary/10"
                            : "border-border bg-background hover:bg-muted/40"
                        }`}
                      >
                        <span className="block text-sm font-bold text-foreground">
                          For all schools
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                          The usual choice. Release it once and every school
                          gets it.
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (showSchoolScopeException)
                            syncScopeToCurriculum("platform");
                          else setShowSchoolScopeException(true);
                        }}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          showSchoolScopeException
                            ? "border-amber-500/40 bg-amber-500/5"
                            : "border-border bg-background hover:bg-muted/40"
                        }`}
                      >
                        <span className="block text-sm font-bold text-foreground">
                          For one school only
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                          Only when that school needs different topics.
                        </span>
                      </button>
                    </div>
                    <select
                      value={generateScope}
                      onChange={(e) => {
                        if (e.target.value)
                          syncScopeToCurriculum(
                            e.target.value === "platform"
                              ? "platform"
                              : e.target.value
                          );
                      }}
                      className={`${SELECT_CLS} ${
                        showSchoolScopeException ? "" : "hidden"
                      }`}
                    >
                      <option value="" disabled>
                        — Select an option —
                      </option>
                      {isAdmin && (
                        <option value="platform">
                          All schools
                        </option>
                      )}
                      {assignedSchools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} (this school only)
                        </option>
                      ))}
                    </select>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {generateScope === "platform"
                        ? isAdmin
                          ? // "Visible to all schools" was untrue: a master
                            // curriculum reaches a school only once it has been
                            // certified and assigned in the Academic Office.
                            "Schools get it only when you release it. Writing it here does not release it."
                          : "Choose a school to write a copy for that school."
                        : `Saved privately for ${scopeLabel}. It stays with this school and is never released to others.`}
                    </p>
                  </div>
                )}

                  </div>
                </details>

                {genError && (
                  <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm leading-6 text-rose-700 dark:text-rose-300">{genError}</p>
                )}
              </div>

              {/* Sticky footer */}
              <div className={`flex gap-3 p-4 sm:p-5 border-t border-border shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] ${generating && !writeSteps.some((step) => step.state === "waiting") ? "hidden" : ""}`}>
                {writeDone ? (
                  <>
                    <button type="button" onClick={() => setShowGenerate(false)} className="min-h-12 flex-1 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50">
                      Read the topics
                    </button>
                    {writeDone.canRelease && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowGenerate(false);
                          openRelease();
                        }}
                        className="min-h-12 flex-1 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center">
                        Look and release
                      </button>
                    )}
                  </>
                ) : generating ? (
                  writeSteps.some((step) => step.state === "waiting") ? (
                    <button
                      type="button"
                      disabled={stopAsked}
                      onClick={() => {
                        stopWriting.current = true;
                        setStopAsked(true);
                      }}
                      className="min-h-12 flex-1 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      {stopAsked ? "Stopping after this term" : "Stop after this term"}
                    </button>
                  ) : null
                ) : (
                  <>
                <button
                  type="button"
                  onClick={() => setShowGenerate(false)}
                  className="min-h-12 flex-1 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void generate()}
                  disabled={generating}
                  className="min-h-12 flex-1 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {writePlan.replaced.length
                    ? "Write over and save"
                    : "Write it"}
                </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
