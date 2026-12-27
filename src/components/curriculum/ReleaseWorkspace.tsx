'use client';

/**
 * The release part of a course: what is new, who gets it, and one button.
 *
 * It opens beside the topics in the curriculum builder, for the course already on the page. The
 * card works out the rest from the live records: which term is next, what schools already have,
 * what changed, and which classes will follow. Session, term and level can still be changed.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { partName } from '@/lib/academic/course-part';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@/lib/icons';
import { ConfirmModal } from '@/components/ui/Modal';
import { ReleasePlanCard, type QualityReport } from '@/components/curriculum/ReleasePlanCard';
import { humanDeliveryStart } from '@/lib/curriculum/humanLabels';
// The same limits the schedule maths uses, so the form cannot offer a week the
// engine would clamp, nor refuse one it can represent.
import { MAX_CURRICULUM_YEARS, TERM_WEEK_STRIDE } from '@/lib/curriculum/deliverySchedule';
import {
  findScheduleForTimingScope,
  timingValuesFromSchedule,
  type CurriculumDirectionSummary,
  type CurriculumTimingSchedule,
} from '@/lib/curriculum/rollout-workflow';
import type { ReleaseOverview } from '@/lib/server/release-overview';

type Rel<T> = T | T[] | null | undefined;
function relation<T>(value: Rel<T>): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

type OfficialDirection = CurriculumDirectionSummary;

interface TimingSchedule extends CurriculumTimingSchedule {
  schools?: Rel<{ name?: string }>;
  classes?: Rel<{ name?: string }>;
  courses?: Rel<{ title?: string }>;
}

interface TimingAssignment {
  id: string;
  school_id: string;
  course_id: string;
  release_id: string;
  academic_session?: string | null;
  effective_term_number?: number | null;
  schools?: Rel<{ name?: string }>;
  courses?: Rel<{ title?: string; program_id?: string }>;
}

interface StrandedGroup {
  courseId: string;
  courseTitle: string;
  retiredEdition: { id: string; title: string; release_number: number | null };
  liveEdition: { id: string; title: string; release_number: number | null } | null;
  schools: Array<{ id: string; name: string; adoptedBy: string | null; adoptedAt: string | null }>;
  resolvable: boolean;
}

const SECTION = 'rounded-3xl border border-border bg-card p-5 sm:p-6';

/**
 * Who stands behind the curriculum. The quality engine reads this, so review,
 * repair and publish must all send the same thing — three inline copies meant a
 * repair could be judged against different provenance than the review beside it.
 */
const SOURCE_METADATA = {
  name: 'Rillcod Academic Office',
  framework: 'Rillcod Coding and Robotics Academic Standard',
} as const;
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background p-2 text-sm';
const TERM_LABELS: Record<number, string> = { 1: 'First Term', 2: 'Second Term', 3: 'Third Term' };
/**
 * The audience every edition is published to unless a narrower one is chosen.
 *
 * This string is identity, not decoration: it is written into the release title
 * and into the key that matches a draft to its live edition, so it has to be
 * chosen from a list rather than typed. Its wording is also frozen for that
 * reason — every live edition already carries this exact text, and rewording it
 * would leave those editions unmatched and invite a duplicate alongside them.
 * The screen shows friendlier wording; the stored value stays as it is.
 */
const DEFAULT_AUDIENCE_LABEL = 'All assigned learner levels';

/**
 * Audiences an edition can be published to, in the level vocabulary this
 * school actually uses — Nursery, KG, Basic, JSS, SS — rather than invented
 * groupings. `value` is what gets stored and matched; `label` is what a person
 * reads.
 */
const AUDIENCE_CHOICES: Array<{ value: string; label: string }> = [
  { value: DEFAULT_AUDIENCE_LABEL, label: 'Every level this course is assigned to' },
  { value: 'Nursery 1-3', label: 'Nursery 1–3' },
  { value: 'KG 1-3', label: 'KG 1–3' },
  { value: 'Basic 1-3', label: 'Basic 1–3 (lower primary)' },
  { value: 'Basic 4-6', label: 'Basic 4–6 (upper primary)' },
  { value: 'Basic 1-6', label: 'Basic 1–6 (all primary)' },
  { value: 'JSS 1-3', label: 'JSS 1–3 (junior secondary)' },
  { value: 'SS 1-3', label: 'SS 1–3 (senior secondary)' },
];

type AutoState = { held: boolean; canHold: boolean; words: string | null };

export type ReleaseStart = 'release' | 'schools' | 'timing';

export function ReleaseWorkspace({ curriculumId, courseId, courseTitle, isAdmin, start = 'release', onOpenTopics, onReleased, onTopicsChanged }: {
  curriculumId: string;
  courseId: string;
  courseTitle: string;
  isAdmin: boolean;
  /** The part to show opened, for links that point at the schools or the start point. */
  start?: ReleaseStart;
  onOpenTopics: (place: { year?: number; term?: number }) => void;
  /** Schools now have something new, so the page around this one should look again. */
  onReleased: () => void;
  /** The assistant saved better topics, so the copy on the page is out of date. */
  onTopicsChanged: () => void;
}) {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [plan, setPlan] = useState<{ overview: ReleaseOverview; quality: QualityReport; auto?: AutoState } | null>(null);
  const [planError, setPlanError] = useState('');
  /** What a person chose instead of the suggested session and term. */
  const [choice, setChoice] = useState<{ session: string; term: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const planRequest = useRef(0);
  const [publishing, setPublishing] = useState(false);
  const [holding, setHolding] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [repairNote, setRepairNote] = useState('');
  const [assigningCourse, setAssigningCourse] = useState(false);
  const [courseNote, setCourseNote] = useState('');
  const [classForCourse, setClassForCourse] = useState<{ id: string; name: string } | null>(null);
  /**
   * The sessions an edition may be published for.
   *
   * Options come from academic_terms so they are the canonical sessions, not a
   * computed guess.
   */
  const [sessionOptions, setSessionOptions] = useState<string[]>([]);
  const [audience, setAudience] = useState(DEFAULT_AUDIENCE_LABEL);
  // Nothing is released until the real session is known: a release stamped with a guessed
  // year reaches no class, and looks completely normal.
  const session = choice?.session ?? plan?.overview.session ?? '';
  const termNumber = choice?.term ?? plan?.overview.term ?? 1;

  // Step 2 — where it landed
  const [directions, setDirections] = useState<OfficialDirection[]>([]);
  /** Dry-run of who an edition reaches, before or after it is assigned. */
  const [preview, setPreview] = useState<{
    summary: { eligible: number; skipped: number; conflict: number; protected_active_plans: number };
    schools: Array<{
      school_id: string;
      school_name: string;
      adoption_id: string | null;
      auto_update: boolean;
      rollout_status: string;
      active_plan_count: number;
    }>;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showSchools, setShowSchools] = useState(start === 'schools');
  const [savingUpdateChoice, setSavingUpdateChoice] = useState<string | null>(null);
  const [stranded, setStranded] = useState<{ groups: StrandedGroup[]; totals: { schools: number } } | null>(null);
  const [strandedOpen, setStrandedOpen] = useState<string | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  // Step 3 — timing. Every field the standalone page exposed is kept: defaulting the
  // programme position, sessions or pacing would silently overwrite a school's real
  // settings on save.
  const [assignments, setAssignments] = useState<TimingAssignment[]>([]);
  const [classes, setClasses] = useState<Array<{ id: string; name: string; school_id: string; program_id?: string | null }>>([]);
  const [schedules, setSchedules] = useState<TimingSchedule[]>([]);
  const [assignmentId, setAssignmentId] = useState('');
  const [classId, setClassId] = useState('');
  const [entryTerm, setEntryTerm] = useState(1);
  const [entryWeek, setEntryWeek] = useState(1);
  const [programmeYear, setProgrammeYear] = useState(1);
  const [programmeTerm, setProgrammeTerm] = useState(1);
  const [programmeWeek, setProgrammeWeek] = useState(1);
  const [sessionsPerWeek, setSessionsPerWeek] = useState(1);
  const [pacing, setPacing] = useState('standard');
  const [savingTiming, setSavingTiming] = useState(false);
  const [showTiming, setShowTiming] = useState(start === 'timing');

  const courseAssignments = useMemo(
    () => assignments.filter((assignment) => assignment.course_id === courseId),
    [assignments, courseId],
  );
  /**
   * Selectable audiences: the canonical label plus any already in use.
   *
   * Editions published before this was a fixed choice keep their exact label,
   * so the match key still finds them — dropping a label here would orphan a
   * live edition rather than tidy anything up.
   */
  const audienceOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [...AUDIENCE_CHOICES];
    const known = new Set(options.map((option) => option.value));
    // Anything a live edition already uses stays selectable even if it is not
    // in the list above — removing it would leave that edition unmatchable.
    for (const direction of directions) {
      const value = String(direction.audience_label ?? '').trim();
      if (value && !known.has(value)) {
        options.push({ value, label: `${value} (in use)` });
        known.add(value);
      }
    }
    if (audience.trim() && !known.has(audience.trim())) {
      options.push({ value: audience.trim(), label: audience.trim() });
    }
    return options;
  }, [audience, directions]);

  const load = useCallback(async () => {
    setError('');
    try {
      const [directionsRes, timingRes, strandedRes] = await Promise.all([
        fetch('/api/curriculum-studio/official-directions', { cache: 'no-store' }),
        fetch('/api/curriculum-studio/timing-options', { cache: 'no-store' }),
        fetch('/api/curriculum-governance/stranded', { cache: 'no-store' }),
      ]);

      if (directionsRes.ok) {
        const payload = await directionsRes.json();
        setDirections(payload?.data?.official_directions ?? []);
      }
      if (timingRes.ok) {
        const payload = await timingRes.json();
        const items: TimingAssignment[] = payload?.data?.assignments ?? payload?.assignments ?? [];
        setAssignments(items);
        setClasses(payload?.data?.classes ?? []);
        setSchedules(payload?.data?.schedules ?? []);
              }
      if (strandedRes.ok) setStranded(await strandedRes.json());

      // The sessions to choose from, when the suggested one is not what is wanted.
      fetch('/api/settings/academic-year')
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => {
          const years = ((payload?.terms ?? []) as Array<{ academic_year?: string }>).map((term) => String(term.academic_year ?? '')).filter(Boolean);
          setSessionOptions([...new Set([...years, String(payload?.effective ?? '')].filter(Boolean))].sort());
        })
        .catch(() => setSessionOptions([]));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The schools could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setAssignmentId((current) =>
      courseAssignments.some((assignment) => assignment.id === current)
        ? current
        : (courseAssignments[0]?.id ?? ''),
    );
  }, [courseAssignments]);

  useEffect(() => {
    setClassId('');
  }, [assignmentId]);

  const loadPlan = useCallback(async () => {
    const request = ++planRequest.current;
    if (!isAdmin) { setPlan(null); return; }
    setPlanError('');
    try {
      const params = new URLSearchParams({ curriculum_id: curriculumId, audience });
      if (choice) { params.set('session', choice.session); params.set('term', String(choice.term)); }
      const response = await fetch(`/api/curriculum-studio/official-directions?${params}`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'This curriculum could not be compared with what schools have.');
      // A slower answer for the curriculum chosen before must not replace this one.
      if (request === planRequest.current) setPlan(payload.data);
    } catch (reason) {
      if (request !== planRequest.current) return;
      setPlan(null);
      setPlanError(reason instanceof Error ? reason.message : 'This curriculum could not be compared with what schools have.');
    }
  }, [audience, choice, curriculumId, isAdmin]);

  useEffect(() => { void loadPlan(); }, [loadPlan]);

  /**
   * Ask the AI to close the gaps the review found, rather than sending the Academic Office back
   * to the topics to write them by hand. The server refuses any repair that loses a term or a
   * week, or that does not actually reduce the faults, so the worst case is "nothing changed".
   * Re-runs the review afterwards so the decision to publish is made on a fresh report.
   */
  async function repairWithAi() {
    setRepairing(true); setError(''); setMessage(''); setRepairNote('');
    try {
      const response = await fetch('/api/curriculum-governance/quality-repair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Same context the review uses, so repair works from the identical
        // findings the report on screen is showing.
        body: JSON.stringify({
          curriculum_id: curriculumId,
          save: true,
          academic_session: session,
          audience_label: audience,
          source_metadata: SOURCE_METADATA,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not repair this curriculum.');

      if (payload.status === 'repaired') {
        onTopicsChanged();
        const before = Number(payload.must_fix_before ?? 0) + Number(payload.improvements_before ?? 0);
        const after = Number(payload.must_fix_after ?? 0) + Number(payload.improvements_after ?? 0);
        const closed = Math.max(0, before - after);
        setRepairNote(
          `Fixed ${closed} of ${before}. ` +
          `Quality went from ${payload.score_before} to ${payload.score_after}. ` +
          (after === 0
            ? 'Nothing is left to fix.'
            : `${after} still ${after === 1 ? 'needs' : 'need'} a person. The list shows which.`),
        );
      } else if (payload.status === 'not_needed') {
        setRepairNote('Nothing to improve. Every week has a topic, points to teach, an activity and a way to check learning.');
      } else if (payload.status === 'unavailable') {
        setRepairNote('The assistant did not answer. Nothing was changed. Try again in a moment.');
      } else {
        // Rejected: the guard refused the model's version and kept the original.
        setRepairNote(`Nothing was changed. ${payload.reason ?? 'The suggestion was not safe to use.'}`);
      }
      await loadPlan();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not repair this curriculum.');
    } finally { setRepairing(false); }
  }

  /**
   * Set this course on one class that has none. The server refuses a class from another programme
   * or with a course already, so a class cannot be switched to material it does not teach.
   */
  async function giveCourse() {
    if (!classForCourse) return;
    setAssigningCourse(true); setError(''); setCourseNote('');
    try {
      const response = await fetch('/api/classes/bulk-course', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course_id: courseId, class_ids: [classForCourse.id] }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not set the course on this class.');
      const done = Number(payload.updated ?? 0);
      const refusal = (payload.refusals as Array<{ reason: string }> | undefined)?.[0]?.reason;
      setCourseNote(done > 0
        ? `${classForCourse.name} now teaches this course. Its plan is set up by itself within a day.`
        : `${classForCourse.name} was not changed. ${refusal ?? 'It may have a course already.'}`);
      onReleased();
      await loadPlan();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not set the course on this class.');
    } finally { setAssigningCourse(false); }
  }

  /** Releasing protects this copy and gives it to every approved school in one action. */
  async function publish() {
    if (!plan) return;
    if (!session) {
      setError('The academic year has not loaded yet, so there is no session to publish to.');
      return;
    }
    setPublishing(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/curriculum-studio/official-directions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curriculum_id: curriculumId,
          academic_session: session,
          audience_label: audience,
          grade_key: '',
          effective_term_number: termNumber,
          change_summary: plan.overview.note,
          source_metadata: SOURCE_METADATA,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'This could not be released.');
      setMessage(payload?.data?.message || 'Released to schools.');
      setPreview(null);
      onReleased();
      await Promise.all([load(), loadPlan()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This could not be released.');
    } finally { setPublishing(false); }
  }

  async function hold(held: boolean) {
    setHolding(true); setError('');
    try {
      const response = await fetch('/api/curriculum-studio/official-directions', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ curriculum_id: curriculumId, held }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'This could not be saved.');
      await loadPlan();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This could not be saved.');
    } finally { setHolding(false); }
  }

  /** The same released copy, for schools that do not have it yet. */
  async function shareWithSchools() {
    const release = plan?.overview.inUse;
    if (!release) return;
    setPublishing(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/curriculum-governance/rollouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ release_id: release.id, dry_run: false }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'The schools could not be given this curriculum.');
      setMessage(`${payload?.data?.applied_count ?? 0} schools now have this curriculum.`);
      setPreview(null);
      onReleased();
      await Promise.all([load(), loadPlan()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The schools could not be given this curriculum.');
    } finally { setPublishing(false); }
  }

  /** Dry-run: which schools this edition reaches, and which plans stay protected. */
  const checkImpact = useCallback(async (releaseId: string) => {
    setPreviewing(true); setError('');
    try {
      const response = await fetch('/api/curriculum-governance/rollouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ release_id: releaseId, dry_run: true }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'School assignment could not be checked.');
      setPreview(payload.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'School assignment could not be checked.');
    } finally { setPreviewing(false); }
  }, []);

  async function setSchoolUpdateChoice(school: {
    adoption_id: string | null;
    auto_update: boolean;
  }) {
    if (!school.adoption_id) return;
    const nextValue = school.auto_update === false;
    setSavingUpdateChoice(school.adoption_id);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/curriculum-governance/rollouts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adoption_id: school.adoption_id, auto_update: nextValue }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'The school update choice could not be saved.');
      setPreview((current) => {
        if (!current) return current;
        const schools = current.schools.map((item) => item.adoption_id === school.adoption_id
          ? {
              ...item,
              auto_update: nextValue,
              rollout_status: item.rollout_status === 'conflict'
                ? 'conflict'
                : nextValue ? 'eligible' : 'skipped',
            }
          : item);
        return {
          ...current,
          schools,
          summary: {
            ...current.summary,
            eligible: schools.filter((item) => item.rollout_status === 'eligible').length,
            skipped: schools.filter((item) => item.rollout_status === 'skipped').length,
            conflict: schools.filter((item) => item.rollout_status === 'conflict').length,
          },
        };
      });
      setMessage(payload.message || 'School curriculum update choice saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The school update choice could not be saved.');
    } finally {
      setSavingUpdateChoice(null);
    }
  }

  async function fixStranded(courseId: string, mode: 'move' | 'clear') {
    if (mode === 'clear' && !window.confirm('Take the old copy away from these schools? They will have no topics for this course until you release a new one.')) return;
    setFixing(courseId); setError('');
    try {
      const response = await fetch('/api/curriculum-governance/stranded', {
        method: mode === 'move' ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not update those assignments.');
      setMessage(mode === 'move'
        ? `Moved ${payload.assignment?.applied_count ?? payload.requestedSchools} ${Number(payload.assignment?.applied_count ?? payload.requestedSchools) === 1 ? 'school' : 'schools'} to the newer copy.`
        : `Taken away from ${payload.removedAdoptions} ${payload.removedAdoptions === 1 ? 'school' : 'schools'}.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update those assignments.');
    } finally { setFixing(null); }
  }

  const timingAssignment = courseAssignments.find((a) => a.id === assignmentId) ?? null;
  const savedTiming = useMemo(
    () => findScheduleForTimingScope(schedules, timingAssignment, classId),
    [classId, schedules, timingAssignment],
  );
  const relevantSchedules = useMemo(
    () =>
      schedules.filter(
        (schedule) =>
          schedule.course_id === courseId &&
          (!timingAssignment || schedule.school_id === timingAssignment.school_id),
      ),
    [schedules, courseId, timingAssignment],
  );

  useEffect(() => {
    const values = timingValuesFromSchedule(savedTiming);
    setEntryTerm(values.entryTerm);
    setEntryWeek(values.entryWeek);
    setProgrammeYear(values.programmeYear);
    setProgrammeTerm(values.programmeTerm);
    setProgrammeWeek(values.programmeWeek);
    setSessionsPerWeek(values.sessionsPerWeek);
    setPacing(values.pacing);
  }, [savedTiming]);

  /** Only classes in the chosen school that sit on the same programme as the course. */
  const availableClasses = useMemo(
    () => classes.filter((item) =>
      item.school_id === timingAssignment?.school_id
      && (!relation(timingAssignment?.courses)?.program_id || item.program_id === relation(timingAssignment?.courses)?.program_id)),
    [classes, timingAssignment],
  );

  async function saveTiming() {
    if (!timingAssignment) return;
    setSavingTiming(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/curriculum-governance/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: timingAssignment.school_id,
          class_id: classId || null,
          course_id: timingAssignment.course_id,
          release_id: timingAssignment.release_id,
          entry_term_number: entryTerm,
          entry_week_number: entryWeek,
          curriculum_year_number: programmeYear,
          curriculum_term_number: programmeTerm,
          curriculum_week_number: programmeWeek,
          sessions_per_week: sessionsPerWeek,
          pacing_mode: pacing,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save this timing.');
      setMessage(payload?.data?.message || 'Saved. This school now starts where you set it.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this timing.');
    } finally { setSavingTiming(false); }
  }

  const publishedForCourse = directions.filter((d) => d.course_id === courseId && d.status !== 'retired');
  // Opening the schools is the question, so the answer is fetched with it.
  const releaseShown = publishedForCourse.length ? (plan?.overview.inUse?.id ?? publishedForCourse[0].id) : null;
  useEffect(() => {
    if (showSchools && releaseShown && !preview) void checkImpact(releaseShown);
  }, [checkImpact, preview, releaseShown, showSchools]);

  return (
    <div className="space-y-4">
      {message && <p className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm font-bold text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-bold text-destructive">{error}</p>}

        <div className="space-y-4">
          <section id="review" className={SECTION}>
            {plan ? (
              <ReleasePlanCard
                key={curriculumId}
                plan={plan.overview}
                quality={plan.quality}
                onOpenTopics={onOpenTopics}
                isAdmin={isAdmin}
                busy={publishing}
                repairing={repairing}
                repairNote={repairNote}
                onRelease={() => setConfirming(true)}
                onShare={() => void shareWithSchools()}
                onRepair={() => void repairWithAi()}
                options={(
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="text-xs font-bold">Session
                      <select value={session} onChange={(e) => setChoice({ session: e.target.value, term: termNumber })} className={FIELD}>
                        {[...new Set([...sessionOptions, session].filter(Boolean))].sort().map((year) => <option key={year} value={year}>{year}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-bold">Starting from
                      <select value={termNumber} onChange={(e) => setChoice({ session, term: Number(e.target.value) })} className={FIELD}>
                        {[1, 2, 3].map((term) => <option key={term} value={term}>{TERM_LABELS[term]}</option>)}
                      </select>
                    </label>
                    {/* A fixed choice, not free text: the stored wording is part of what a release is. */}
                    <label className="text-xs font-bold">Learners
                      <select value={audience} onChange={(e) => setAudience(e.target.value)} className={FIELD}>
                        {audienceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    {choice && <button type="button" onClick={() => setChoice(null)} className="min-h-11 text-left text-xs font-black text-primary sm:col-span-3">Use the suggested term</button>}
                  </div>
                )}
              />
            ) : planError ? (
              <div role="alert" className="text-sm">
                <p className="font-bold text-destructive">{planError}</p>
                <button type="button" onClick={() => void loadPlan()} className="mt-2 min-h-11 rounded-xl border border-border px-4 text-sm font-bold">Try again</button>
              </div>
            ) : isAdmin ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><ArrowPathIcon className="h-4 w-4 animate-spin" /> Comparing with what schools have…</p>
            ) : (
              <p className="text-sm text-muted-foreground">The Academic Office releases the curriculum. Your classes receive it by themselves.</p>
            )}
          </section>

          {isAdmin && plan?.auto?.words && !choice && (
            <section aria-label="Release by itself" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <p className="leading-6 text-foreground">{plan.auto.words}</p>
              {plan.auto.canHold && (
                <button type="button" disabled={holding} onClick={() => void hold(!plan.auto!.held)} className="min-h-11 shrink-0 rounded-xl border border-border px-4 font-bold text-foreground disabled:opacity-50">
                  {holding ? 'Saving…' : plan.auto.held ? 'Let it go out by itself' : 'Hold it back'}
                </button>
              )}
            </section>
          )}

          {isAdmin && plan && plan.overview.classes.noCourse.length > 0 && (
            <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
              <p className="flex items-center gap-2 leading-6">
                <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                {plan.overview.classes.noCourse.length === 1 ? 'This class has no course, so it gets no topics.' : 'These classes have no course, so they get no topics.'}
              </p>
              <ul className="mt-1 divide-y divide-amber-500/25">
                {plan.overview.classes.noCourse.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-3">
                    <span className="min-w-0 py-1.5 font-bold">{row.name}{row.school && <span className="font-normal text-muted-foreground"> · {row.school}</span>}</span>
                    <button type="button" onClick={() => setClassForCourse(row)} disabled={assigningCourse} className="min-h-11 font-bold text-primary hover:underline disabled:opacity-50">Teach this course</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {courseNote && <p role="status" className="rounded-2xl border border-border bg-card p-4 text-sm leading-6">{courseNote}</p>}

          {/* 2 — Where it went, and anything left behind on a dead edition. */}
            {stranded && stranded.groups.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <div className="flex items-start gap-2">
                  <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-sm font-black text-foreground">
                    {stranded.totals.schools} school{stranded.totals.schools === 1 ? '' : 's'} still {stranded.totals.schools === 1 ? 'uses' : 'use'} an old copy that was replaced
                  </p>
                </div>
                <div className="mt-3 space-y-3">
                  {stranded.groups.map((group) => {
                    const open = strandedOpen === group.courseId;
                    const busy = fixing === group.courseId;
                    return (
                      <div key={group.courseId} className="rounded-lg border border-amber-500/30 bg-background/60 p-3">
                        <p className="text-sm font-black text-foreground">{group.courseTitle}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {group.schools.length} school{group.schools.length === 1 ? '' : 's'}. {group.liveEdition ? 'A newer copy is ready for them.' : 'There is no newer copy yet.'}
                        </p>
                        <button onClick={() => setStrandedOpen(open ? null : group.courseId)} className="mt-2 text-[11px] font-bold text-primary hover:underline">
                          {open ? 'Hide schools' : `Show the ${group.schools.length} school${group.schools.length === 1 ? '' : 's'}`}
                        </button>
                        {open && (
                          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                            {group.schools.map((school) => (
                              <li key={school.id} className="rounded-lg bg-muted px-2 py-1.5 text-[11px]">
                                <span className="block truncate font-bold text-foreground">{school.name}</span>
                                <span className="block truncate text-[10px] text-muted-foreground">
                                  {school.adoptedBy ? `Chosen by ${school.adoptedBy}` : 'Given by itself on release'}
                                  {school.adoptedAt ? ` · ${new Date(school.adoptedAt).toLocaleDateString()}` : ''}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {isAdmin && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {group.resolvable && (
                              <button onClick={() => void fixStranded(group.courseId, 'move')} disabled={busy}
                                className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground disabled:opacity-50">
                                {busy ? 'Working…' : 'Move them to the newer copy'}
                              </button>
                            )}
                            <button onClick={() => void fixStranded(group.courseId, 'clear')} disabled={busy}
                              className="rounded-xl border border-rose-500/40 px-4 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50">
                              {busy ? 'Working…' : 'Take the old copy away'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {publishedForCourse.length > 0 && (
          <div className="divide-y divide-border rounded-3xl border border-border bg-card">
          <section id="schools" className="px-5 py-3 sm:px-6">
            <button type="button" aria-expanded={showSchools} onClick={() => setShowSchools((current) => !current)} className="flex min-h-11 w-full items-start justify-between gap-4 text-left">
              <span className="min-w-0">
                <span className="block text-base font-bold">Schools</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">Each school takes a release by itself. Open this to make one wait.</span>
              </span>
              <span className="shrink-0 text-sm font-bold text-primary">{showSchools ? 'Hide' : 'Show'}</span>
            </button>
            {showSchools && (
              <div className="mt-4 space-y-4">
            {previewing && <p className="flex items-center gap-2 text-sm text-muted-foreground"><ArrowPathIcon className="h-4 w-4 animate-spin" /> Checking each school…</p>}

            {preview && (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-4">
                <p className="text-sm font-black text-foreground">
                  {preview.summary.eligible} up to date or ready, {preview.summary.skipped} waiting{preview.summary.conflict > 0 ? `, ${preview.summary.conflict} to look at` : ''}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  A change you release reaches new class plans only. Existing plans, lessons, submissions and scores never change here.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {preview.schools.map((school) => (
                    <div key={school.school_id} className="rounded-lg border border-border bg-card p-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="truncate text-sm font-bold text-foreground">{school.school_name}</p>
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-black">
                          {school.rollout_status === 'eligible' ? 'Ready' : school.rollout_status === 'skipped' ? 'Waiting' : 'Look at this'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {school.active_plan_count > 0
                          ? `${school.active_plan_count} class ${school.active_plan_count === 1 ? 'plan stays' : 'plans stay'} as ${school.active_plan_count === 1 ? 'it is' : 'they are'}.`
                          : 'No class plan yet.'}
                      </p>
                      {isAdmin && school.adoption_id && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={school.auto_update !== false}
                          disabled={savingUpdateChoice === school.adoption_id}
                          onClick={() => void setSchoolUpdateChoice(school)}
                          className="mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-left text-xs font-bold text-foreground disabled:opacity-50"
                        >
                          <span>
                            {school.auto_update !== false
                              ? 'Takes new releases by itself'
                              : 'Waits until you say yes'}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${school.auto_update !== false ? 'bg-primary' : 'bg-muted'}`}
                          >
                            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${school.auto_update !== false ? 'translate-x-6' : 'translate-x-1'}`} />
                          </span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

              </div>
            )}
          </section>

          {/* When a school does not start at the beginning. The daily job records the usual start by itself. */}
          <section id="timing" className="px-5 py-3 sm:px-6">
            <button
              type="button"
              onClick={() => setShowTiming((current) => !current)}
              aria-expanded={showTiming}
              className="flex min-h-11 w-full items-start justify-between gap-4 text-left"
            >
              <span className="min-w-0">
                <span className="block text-base font-bold">Start point</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  Worked out by itself. Open this only if a school starts part way through or goes at a different pace.
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold text-primary">{showTiming ? 'Hide' : 'Show'}</span>
            </button>

            {showTiming && (courseAssignments.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">No school has this course yet. Release it first, then set a different start point here.</p>
            ) : (
              <div className="mt-4 space-y-4">
                {savedTiming && (
                  <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                    These are the saved settings. Change what you need and save.
                  </p>
                )}
                <label className="block text-sm font-bold">School
                  <select value={assignmentId} onChange={(e) => { setAssignmentId(e.target.value); setClassId(''); }} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm">
                    {courseAssignments.map((item) => (
                      <option key={item.id} value={item.id}>
                        {relation(item.schools)?.name ?? 'School'} · from {TERM_LABELS[item.effective_term_number ?? 1]} {item.academic_session ?? ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm font-bold">Apply timing to
                  <select value={classId} onChange={(e) => setClassId(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm">
                    <option value="">Every class in this school taking this course</option>
                    {availableClasses.map((item) => <option key={item.id} value={item.id}>Only {item.name}</option>)}
                  </select>
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold">School begins in
                    <select value={entryTerm} onChange={(e) => setEntryTerm(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm">
                      <option value={1}>First Term</option><option value={2}>Second Term</option><option value={3}>Third Term</option>
                    </select>
                  </label>
                  <label className="text-sm font-bold">First teaching week
                    <select value={entryWeek} onChange={(e) => setEntryWeek(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm">
                      {/* Was a hardcoded 12, so a school whose term runs to 13
                          could not state its real first teaching week. */}
                      {Array.from({ length: TERM_WEEK_STRIDE }, (_, index) => <option key={index + 1} value={index + 1}>Week {index + 1}</option>)}
                    </select>
                  </label>
                </div>

                <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
                  <p className="text-sm font-black">Where should the programme continue from?</p>
                  <p className="mt-1 text-xs text-muted-foreground">Usually Part 1, Week 1: every new school starts at the beginning. Change this only for a school that must start somewhere else.</p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-xs font-bold">Year
                      <input type="number" min={1} max={MAX_CURRICULUM_YEARS} value={programmeYear} onChange={(e) => setProgrammeYear(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
                    </label>
                    <label className="text-xs font-bold">Part
                      <select value={programmeTerm} onChange={(e) => setProgrammeTerm(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2">
                        {[1, 2, 3].map((term) => <option key={term} value={term}>{partName(term, programmeYear)}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-bold">Week
                      <input type="number" min={1} max={TERM_WEEK_STRIDE} value={programmeWeek} onChange={(e) => setProgrammeWeek(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
                    </label>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold">Sessions each week
                    <input type="number" min={1} max={14} value={sessionsPerWeek} onChange={(e) => setSessionsPerWeek(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm" />
                  </label>
                  <label className="text-sm font-bold">Pacing
                    <select value={pacing} onChange={(e) => setPacing(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm">
                      <option value="standard">Standard pace</option>
                      <option value="accelerated">Faster pace</option>
                      <option value="extended">More time for mastery</option>
                      <option value="custom">Custom pace</option>
                    </select>
                  </label>
                </div>
                <button onClick={() => void saveTiming()} disabled={savingTiming || !timingAssignment}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-black text-primary-foreground disabled:opacity-50 sm:w-auto">
                  {savingTiming ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckCircleIcon className="h-4 w-4" />}
                  {savingTiming ? 'Saving…' : 'Save school timing'}
                </button>

                {/* What is already set — school defaults and class exceptions in one list. */}
                <div className="mt-2 border-t border-border pt-4">
                  <p className="text-sm font-black">Current timing</p>
                  <div className="mt-3 space-y-3">
                    {relevantSchedules.length === 0 && (
                      <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                        No school timing has been set yet.
                      </p>
                    )}
                    {relevantSchedules.map((item) => (
                      <article key={item.id} className="rounded-2xl border border-border p-4">
                        <h3 className="font-black">{relation(item.classes)?.name ?? relation(item.schools)?.name ?? 'School default'}</h3>
                        <p className="mt-1 text-sm text-muted-foreground">{relation(item.courses)?.title ?? 'Course'}</p>
                        {/* One sentence, because the relationship is the point: a
                            school joining in Third Term still starts the curriculum
                            at the beginning. Shown as two separate lines, that had
                            to be inferred from a pair of coordinates. */}
                        <p className="mt-3 text-sm font-bold">
                          {humanDeliveryStart({
                            entryTerm: item.entry_term_number,
                            entryWeek: item.entry_week_number,
                            curriculumYear: item.curriculum_year_number,
                            curriculumTerm: item.curriculum_term_number,
                            curriculumWeek: item.curriculum_week_number,
                          })}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.sessions_per_week} {item.sessions_per_week === 1 ? 'lesson' : 'lessons'} a week, {item.pacing_mode} pace
                        </p>
                      </article>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </section>
          </div>
          )}
        </div>
      {plan && (
        <ConfirmModal
          isOpen={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={publish}
          busy={publishing}
          title={`Release to schools from ${plan.overview.termLabel}?`}
          confirmText="Release"
          confirmingText="Releasing…"
          cancelText="Not yet"
          message={(
            <span className="block space-y-2">
              <span className="block">{plan.overview.note}</span>
              <span className="block">{plan.overview.schools.total - plan.overview.schools.waiting.length} schools will have it and {plan.overview.classes.willGet} {plan.overview.classes.willGet === 1 ? 'class' : 'classes'} will be set up from it. Plans already made stay as they are.</span>
              <span className="block">A released copy cannot be edited. To correct it later, change the topics and release again.</span>
            </span>
          )}
        />
      )}
      {classForCourse && (
        <ConfirmModal
          isOpen
          onClose={() => setClassForCourse(null)}
          onConfirm={giveCourse}
          busy={assigningCourse}
          title={`Teach ${courseTitle} in this class?`}
          confirmText="Yes"
          confirmingText="Saving…"
          cancelText="Not yet"
          message={classForCourse.name}
        />
      )}
    </div>
  );
}
