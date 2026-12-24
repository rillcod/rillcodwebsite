import { describe, expect, it } from "vitest";
import {
  findScheduleForTimingScope,
  timingValuesFromSchedule,
  validateCurriculumTiming,
} from "./rollout-workflow";

describe("curriculum rollout workflow", () => {
  it("prefills the exact school or class timing instead of overwriting it with defaults", () => {
    const schedules = [
      {
        id: "school",
        school_id: "school-1",
        class_id: null,
        course_id: "course-1",
        release_id: "release-1",
        status: "active",
        entry_term_number: 3,
        entry_week_number: 4,
        curriculum_year_number: 2,
        curriculum_term_number: 2,
        curriculum_week_number: 5,
        sessions_per_week: 2,
        pacing_mode: "extended",
      },
      {
        id: "class",
        school_id: "school-1",
        class_id: "class-1",
        course_id: "course-1",
        release_id: "release-1",
        status: "active",
      },
    ];
    const assignment = {
      school_id: "school-1",
      course_id: "course-1",
      release_id: "release-1",
    };

    const schoolSchedule = findScheduleForTimingScope(schedules, assignment, "");
    expect(schoolSchedule?.id).toBe("school");
    expect(timingValuesFromSchedule(schoolSchedule)).toMatchObject({
      entryTerm: 3,
      entryWeek: 4,
      programmeYear: 2,
      programmeTerm: 2,
      programmeWeek: 5,
      sessionsPerWeek: 2,
      pacing: "extended",
    });
    expect(findScheduleForTimingScope(schedules, assignment, "class-1")?.id).toBe("class");
  });

  it("rejects out-of-range timing before it reaches the database", () => {
    expect(
      validateCurriculumTiming({
        entryTerm: 1,
        entryWeek: 1,
        programmeYear: 1,
        programmeTerm: 1,
        programmeWeek: 1,
        sessionsPerWeek: 2,
      })
    ).toEqual({ ok: true });
    expect(
      validateCurriculumTiming({
        entryTerm: 1,
        entryWeek: 13,
        programmeYear: 0,
        programmeTerm: 1,
        programmeWeek: 1,
        sessionsPerWeek: 2,
      })
    ).toMatchObject({ ok: false });
  });
});
