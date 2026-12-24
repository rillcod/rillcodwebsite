'use client';

/**
 * Approve & assign: release what was written, and see exactly who gets it.
 *
 * One curriculum is chosen at the top. The card works out the rest from the live records: which
 * term is next, what schools already have, what changed, and which classes will follow. Session,
 * term and level can still be changed, but nobody has to know them to release correctly.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@/lib/icons';
import { ConfirmModal } from '@/components/ui/Modal';
import { ReleasePlanCard, type QualityReport } from '@/components/curriculum/ReleasePlanCard';
import { buildCurriculumHref } from '@/lib/curriculum/href';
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

interface Draft {
  id: string;
  course_id: string;
  version?: number;
  courses?: Rel<{ title?: string; program_id?: string; programs?: Rel<{ name?: string }> }>;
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

/** useSearchParams needs a Suspense boundary or static generation fails at build. */
export default function RolloutPage() {
  return (
    <Suspense fallback={null}>
      <RolloutWorkspace />
    </Suspense>
  );
}

function RolloutWorkspace() {
  const searchParams = useSearchParams();
  const linkedCourseId = searchParams.get('course_id') ?? '';
  const linkedCurriculumId = searchParams.get('curriculum_id') ?? '';

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [curriculumId, setCurriculumId] = useState('');
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Step 1 — review and publish
  const [plan, setPlan] = useState<{ overview: ReleaseOverview; quality: QualityReport } | null>(null);
  const [planError, setPlanError] = useState('');
  /** What a person chose instead of the suggested session and term. */
  const [choice, setChoice] = useState<{ session: string; term: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const planRequest = useRef(0);
  const [publishing, setPublishing] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [repairNote, setRepairNote] = useState('');
  const [assigningCourse, setAssigningCourse] = useState(false);
  const [courseNote, setCourseNote] = useState('');
  const [coursePlan, setCoursePlan] = useState<{
    to_assign: number;
    already_set: number;
    assign: Array<{ id: string; name: string | null }>;
    refused: Array<{ id: string; name: string | null; reason: string }>;
  } | null>(null);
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
  const [showTiming, setShowTiming] = useState(false);

  // The Timing stage in lanes.ts points at #timing. The anchor scrolled here
  // correctly and then showed a collapsed header, so arriving from the stepper
  // looked like the stage had no content. Asking for it counts as opening it.
  useEffect(() => {
    if (window.location.hash === '#timing') setShowTiming(true);
  }, []);

  const selected = useMemo(() => drafts.find((d) => d.id === curriculumId) ?? null, [drafts, curriculumId]);
  const course = relation(selected?.courses);
  const programme = relation(course?.programs);
  const courseAssignments = useMemo(
    () => assignments.filter((assignment) => assignment.course_id === selected?.course_id),
    [assignments, selected?.course_id],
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
      const [releasesRes, directionsRes, timingRes, strandedRes] = await Promise.all([
        fetch('/api/curriculum-governance/releases', { cache: 'no-store' }),
        fetch('/api/curriculum-studio/official-directions', { cache: 'no-store' }),
        fetch('/api/curriculum-studio/timing-options', { cache: 'no-store' }),
        fetch('/api/curriculum-governance/stranded', { cache: 'no-store' }),
      ]);

      const releases = await releasesRes.json();
      if (!releasesRes.ok) throw new Error(releases.error || 'Could not open the rollout workspace.');
      const nextDrafts: Draft[] = Array.isArray(releases.curricula) ? releases.curricula : [];
      setDrafts(nextDrafts);
      setCurriculumId((current) => {
        if (current && nextDrafts.some((d) => d.id === current)) return current;
        if (linkedCurriculumId && nextDrafts.some((d) => d.id === linkedCurriculumId)) return linkedCurriculumId;
        const byCourse = nextDrafts.find((d) => d.course_id === linkedCourseId);
        return byCourse?.id ?? nextDrafts[0]?.id ?? '';
      });

      if (directionsRes.ok) {
        const payload = await directionsRes.json();
        setIsAdmin(!!payload?.data?.is_admin);
        setDirections(payload?.data?.official_directions ?? []);
      }
      if (timingRes.ok) {
        const payload = await timingRes.json();
        const items: TimingAssignment[] = payload?.data?.assignments ?? payload?.assignments ?? [];
        setAssignments(items);
        setClasses(payload?.data?.classes ?? []);
        setSchedules(payload?.data?.schedules ?? []);
        setAssignmentId((current) => items.some((item) => item.id === current) ? current : (items[0]?.id ?? ''));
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
      setError(reason instanceof Error ? reason.message : 'Could not open the rollout workspace.');
    } finally {
      setLoading(false);
    }
  }, [linkedCourseId, linkedCurriculumId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (window.location.hash === '#timing') setShowTiming(true);
  }, []);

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
    if (!curriculumId || !isAdmin) { setPlan(null); return; }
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
   * to the builder to write them by hand. The server refuses any repair that loses a term or a
   * week, or that does not actually reduce the faults, so the worst case is "nothing changed".
   * Re-runs the review afterwards so the decision to publish is made on a fresh report.
   */
  async function repairWithAi() {
    if (!curriculumId) return;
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
        const before = Number(payload.must_fix_before ?? 0) + Number(payload.improvements_before ?? 0);
        const after = Number(payload.must_fix_after ?? 0) + Number(payload.improvements_after ?? 0);
        const closed = Math.max(0, before - after);
        setRepairNote(
          `Closed ${closed} of ${before} ${before === 1 ? 'finding' : 'findings'}. ` +
          `Quality score ${payload.score_before} → ${payload.score_after}. ` +
          (after === 0
            ? 'Nothing is left outstanding.'
            : `${after} still need a person — the review below shows which.`),
        );
      } else if (payload.status === 'not_needed') {
        setRepairNote('Nothing to strengthen — every week already has a topic, focus points, an activity and a way to check learning.');
      } else if (payload.status === 'unavailable') {
        setRepairNote('The AI service did not respond. Your curriculum is unchanged; try again shortly.');
      } else {
        // Rejected: the guard refused the model's version and kept the original.
        setRepairNote(`Left unchanged — ${payload.reason ?? 'the suggested repair was not safe to apply.'}`);
      }
      await loadPlan();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not repair this curriculum.');
    } finally { setRepairing(false); }
  }

  /**
   * Set this edition's course on every class in the same programme that has none.
   *
   * `preview` first, so the exceptions are visible before anything is written. The server only
   * ever targets classes with no course set, and refuses any class from another programme — a
   * class cannot be quietly switched to material it does not teach.
   */
  async function assignCourseToClasses(preview: boolean) {
    const targetCourseId = selected?.course_id;
    const targetProgramId = course?.program_id;
    if (!targetCourseId || !targetProgramId) {
      setCourseNote('This edition has no course and programme attached, so classes cannot be matched to it.');
      return;
    }
    setAssigningCourse(true); setError(''); setCourseNote('');
    try {
      const response = await fetch('/api/classes/bulk-course', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course_id: targetCourseId, program_id: targetProgramId, preview }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not set the course on these classes.');

      setCoursePlan({
        to_assign: Number(payload.to_assign ?? 0),
        already_set: Number(payload.already_set ?? 0),
        assign: payload.assign ?? [],
        refused: payload.refusals ?? [],
      });

      if (!preview) {
        void loadPlan();
        const n = Number(payload.updated ?? 0);
        setCourseNote(
          n > 0
            // Not "pick up the edition on the next readiness run" — that named
            // two internal things and left a teacher wondering whether they had
            // to do something. The sweep is daily, so say daily.
            ? `${n} class${n === 1 ? '' : 'es'} now teach this course. Their class plans are set up automatically on the next daily run — nothing else to do.`
            : 'No class needed changing.',
        );
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not set the course on these classes.');
    } finally { setAssigningCourse(false); }
  }

  /** Releasing protects this copy and gives it to every approved school in one action. */
  async function publish() {
    if (!curriculumId || !plan) return;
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
      await Promise.all([load(), loadPlan()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This could not be released.');
    } finally { setPublishing(false); }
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
      await Promise.all([load(), loadPlan()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The schools could not be given this curriculum.');
    } finally { setPublishing(false); }
  }

  /** Dry-run: which schools this edition reaches, and which plans stay protected. */
  async function checkImpact(releaseId: string) {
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
  }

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
    if (mode === 'clear' && !window.confirm('Remove these school assignments? The course will read as not distributed until a new edition is assigned.')) return;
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
        ? `Moved ${payload.assignment?.applied_count ?? payload.requestedSchools} school(s) onto edition #${payload.movedTo?.release_number ?? ''}.`
        : `Cleared ${payload.removedAdoptions} stale assignment(s).`);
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
          schedule.course_id === selected?.course_id &&
          (!timingAssignment || schedule.school_id === timingAssignment.school_id),
      ),
    [schedules, selected?.course_id, timingAssignment],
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
      setMessage(payload?.data?.message || 'Saved — this school now starts where you set it.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this timing.');
    } finally { setSavingTiming(false); }
  }

  const publishedForCourse = directions.filter((d) => d.course_id === selected?.course_id && d.status !== 'retired');

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8 mobile-page-root">
        <div className="h-40 animate-pulse rounded-3xl border border-border bg-card" />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8 mobile-page-root">
      {/* Unified Rollout Header + Active Draft Selector */}
      <header className={`${SECTION} mb-5`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[11px] font-black uppercase tracking-widest text-primary">
              Approve &amp; assign
            </p>
            <h1 className="mt-1 text-2xl font-black text-foreground sm:text-3xl">Release to schools</h1>
            <p className="mt-1.5 max-w-xl text-sm leading-6 text-muted-foreground">
              See what is new, who gets it, and release it. Class plans already made never change.
            </p>
          </div>

          <div className="w-full lg:max-w-md">
            <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
              Curriculum
              <select
                value={curriculumId}
                onChange={(event) => { setCurriculumId(event.target.value); setPlan(null); setChoice(null); setPreview(null); setCoursePlan(null); setCourseNote(''); setRepairNote(''); setMessage(''); }}
                className="mt-1.5 w-full rounded-xl border border-border bg-background p-2.5 text-sm font-bold text-foreground"
              >
                {drafts.length === 0 && <option value="">No curriculum drafts yet</option>}
                {drafts.map((draft) => {
                  const c = relation(draft.courses);
                  return <option key={draft.id} value={draft.id}>{c?.title ?? 'Course'}</option>;
                })}
              </select>
            </label>
            {selected && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {programme?.name ? `${programme.name} · ` : ''}
                <Link href={buildCurriculumHref({ courseId: selected.course_id })} className="font-bold text-primary hover:underline">
                  Edit the topics
                </Link>
              </p>
            )}
          </div>
        </div>
      </header>

      {message && <p className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm font-bold text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-bold text-destructive">{error}</p>}

      {drafts.length === 0 ? (
        <section className={SECTION}>
          <p className="text-sm text-muted-foreground">
            Nothing to release yet. Write a curriculum first, then return here.{' '}
            <Link href="/dashboard/academic/build" className="font-bold text-primary hover:underline">Open the builder</Link>
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          <section id="review" className={SECTION}>
            {plan && selected ? (
              <ReleasePlanCard
                key={curriculumId}
                plan={plan.overview}
                quality={plan.quality}
                courseId={selected.course_id}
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

          {plan && plan.overview.classes.noCourse.length > 0 && isAdmin && (
            <p className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm leading-6 text-foreground">
              <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{plan.overview.classes.noCourse.map((row) => row.name).join(', ')} {plan.overview.classes.noCourse.length === 1 ? 'has' : 'have'} no course yet, so no topics can reach {plan.overview.classes.noCourse.length === 1 ? 'it' : 'them'}. Set the course under “Schools and classes” below.</span>
            </p>
          )}

          {/* 2 — Where it went, and anything left behind on a dead edition. */}
          <section id="schools" className={SECTION}>
            <div className="mb-3 flex items-start gap-3">
              <CheckCircleIcon className="h-7 w-7 shrink-0 text-primary" />
              <div>
                <h2 className="text-lg font-black">Schools and classes</h2>
                <p className="text-sm text-muted-foreground">
                  Set this course on classes without one, let a school wait, or move a school off an old copy.
                </p>
              </div>
            </div>

            {publishedForCourse.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing to do here until this course is live.</p>
            ) : (
            <details className="rounded-2xl border border-border bg-muted/10 p-4">
              <summary className="cursor-pointer text-sm font-black text-foreground">
                Open schools and classes
              </summary>
              <div className="mt-4 space-y-4">
            {/* Publishing reaches the schools, but a class only picks the edition up once this
                course is set on it. Where a programme offers several courses nothing can infer
                which one a class teaches, so without this they sit unassigned indefinitely. */}
            {isAdmin && selected && (
              <div className="rounded-2xl border border-border bg-muted/20 p-4">
                <p className="text-sm font-black text-foreground">Classes teaching this course</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  A class only follows this edition once it is set to teach{' '}
                  <span className="font-bold text-foreground">{course?.title ?? 'this course'}</span>.
                  Classes in this programme that have no course yet can all be set at once.
                </p>

                {coursePlan && (
                  <div className="mt-3 rounded-xl border border-border bg-card p-3 text-sm">
                    {coursePlan.to_assign > 0 ? (
                      <p className="font-bold text-foreground">
                        {coursePlan.to_assign} class{coursePlan.to_assign === 1 ? '' : 'es'} would be set to this course.
                      </p>
                    ) : (
                      <p className="text-muted-foreground">No class is waiting for a course in this programme.</p>
                    )}
                    {coursePlan.refused?.length > 0 && (
                      <>
                        <ul className="mt-2 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                          {coursePlan.refused.slice(0, 5).map((r) => (
                            <li key={r.id}>{r.name}: {r.reason}</li>
                          ))}
                        </ul>
                        {coursePlan.refused.length > 5 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            and {coursePlan.refused.length - 5} more refused for the same kinds of reason.
                          </p>
                        )}
                      </>
                    )}
                    {coursePlan.assign?.length > 0 && (
                      <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
                        {coursePlan.assign.map((c) => <li key={c.id}>{c.name}</li>)}
                      </ul>
                    )}
                  </div>
                )}

                {courseNote && (
                  <p className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">{courseNote}</p>
                )}

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => void assignCourseToClasses(true)}
                    disabled={assigningCourse}
                    className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-black text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {assigningCourse ? 'Checking…' : 'Show which classes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void assignCourseToClasses(false)}
                    disabled={assigningCourse || !coursePlan || coursePlan.to_assign === 0}
                    className="rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {coursePlan?.to_assign
                      ? `Set this course on ${coursePlan.to_assign} class${coursePlan.to_assign === 1 ? '' : 'es'}`
                      : 'Set this course on the waiting classes'}
                  </button>
                </div>
              </div>
            )}

            <button
                type="button"
                onClick={() => void checkImpact(plan?.overview.inUse?.id ?? publishedForCourse[0].id)}
                disabled={previewing}
                className="inline-flex items-center gap-2 rounded-xl border border-primary/40 px-4 py-2 text-xs font-black text-primary disabled:opacity-50"
              >
                {previewing ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : null}
                {previewing ? 'Checking…' : 'See each school'}
              </button>

            {preview && (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-4">
                <p className="text-sm font-black text-foreground">
                  {preview.summary.eligible} ready · {preview.summary.skipped} skipped · {preview.summary.conflict} need attention · {preview.summary.protected_active_plans} class plans unchanged
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Automatic updates choose the approved edition for future class-term plans only. Existing plans, lessons, submissions and scores never change here.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {preview.schools.map((school) => (
                    <div key={school.school_id} className="rounded-lg border border-border bg-card p-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="truncate text-sm font-bold text-foreground">{school.school_name}</p>
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-black">
                          {school.rollout_status === 'eligible' ? 'Ready' : school.rollout_status === 'skipped' ? 'Paused' : 'Needs attention'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {school.active_plan_count > 0
                          ? `${school.active_plan_count} current class plan(s) will remain unchanged.`
                          : 'No current class plan will be affected.'}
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
                              ? 'Future editions update automatically'
                              : 'Future editions need approval'}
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

            {stranded && stranded.groups.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <div className="flex items-start gap-2">
                  <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-sm font-black text-foreground">
                    {stranded.totals.schools} school{stranded.totals.schools === 1 ? '' : 's'} still sit on a retired edition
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
                          {group.schools.length} school{group.schools.length === 1 ? '' : 's'} on “{group.retiredEdition.title}”
                          {group.liveEdition ? ` · live edition #${group.liveEdition.release_number ?? '—'} available` : ' · no live edition exists'}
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
                                  {school.adoptedBy ? `Adopted by ${school.adoptedBy}` : 'Adopted automatically on publish'}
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
                                {busy ? 'Working…' : `Move to live edition #${group.liveEdition?.release_number ?? ''}`}
                              </button>
                            )}
                            <button onClick={() => void fixStranded(group.courseId, 'clear')} disabled={busy}
                              className="rounded-xl border border-rose-500/40 px-4 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50">
                              {busy ? 'Working…' : 'Clear old assignment'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
              </div>
            </details>
            )}
          </section>

          {/* 3 — When teaching actually starts. */}
          <section id="timing" className={SECTION}>
            <button
              type="button"
              onClick={() => setShowTiming((current) => !current)}
              aria-expanded={showTiming}
              className="flex min-h-11 w-full items-start justify-between gap-4 text-left"
            >
              {/* min-w-0 at both levels: without it the long description below
                  sets this row's minimum width and pushes the page sideways on
                  a phone. */}
              <span className="flex min-w-0 items-start gap-3">
                <CalendarDaysIcon className="h-7 w-7 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-black">Start point</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Optional</span>
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    Most schools need nothing here. Open only if a school starts mid-programme or at a different pace.
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-xs font-black text-primary">{showTiming ? 'Hide' : 'Adjust'}</span>
            </button>

            {showTiming && (courseAssignments.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">No school assignments yet. Release above, then set a different start point here.</p>
            ) : (
              <div className="mt-4 space-y-4">
                {savedTiming && (
                  <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                    Saved timing loaded. Changes update this setting instead of replacing it with defaults.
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
                  <p className="mt-1 text-xs text-muted-foreground">Usually Year 1, First Term, Week 1. Change this only when learners are joining an existing programme.</p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-xs font-bold">Year
                      <input type="number" min={1} max={MAX_CURRICULUM_YEARS} value={programmeYear} onChange={(e) => setProgrammeYear(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2" />
                    </label>
                    <label className="text-xs font-bold">Term
                      <select value={programmeTerm} onChange={(e) => setProgrammeTerm(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2">
                        <option value={1}>First</option><option value={2}>Second</option><option value={3}>Third</option>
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
                          {item.sessions_per_week} session(s) weekly · {item.pacing_mode} pace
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
    </main>
  );
}
