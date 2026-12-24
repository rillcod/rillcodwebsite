export type CurriculumDeliveryFormat =
  | "school"
  | "bootcamp"
  | "online"
  | "selfpaced";

export type BootcampSchedule = "fulltime" | "parttime" | "weekend" | "evening";

const FORMATS = new Set<CurriculumDeliveryFormat>([
  "school",
  "bootcamp",
  "online",
  "selfpaced",
]);

function positiveInteger(value: unknown, fallback: number): string {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0
    ? String(parsed)
    : String(fallback);
}

export function inferCurriculumFormat(input: {
  metadataFormat?: unknown;
  programmeName?: string | null;
}): CurriculumDeliveryFormat {
  if (
    typeof input.metadataFormat === "string" &&
    FORMATS.has(input.metadataFormat as CurriculumDeliveryFormat)
  ) {
    return input.metadataFormat as CurriculumDeliveryFormat;
  }

  const programme = (input.programmeName ?? "").toLowerCase();
  if (/self[ -]?paced|independent learning/.test(programme)) return "selfpaced";
  if (/online|virtual/.test(programme)) return "online";
  if (
    /summer|holiday|bootcamp|boot camp|special|short course|training/.test(
      programme
    )
  ) {
    return "bootcamp";
  }
  return "school";
}

export function getCurriculumGenerationDefaults(input: {
  content?: {
    metadata?: Record<string, unknown> | null;
    terms?: readonly { weeks?: readonly unknown[] | null }[] | null;
  } | null;
  programmeName?: string | null;
  courseTitle?: string | null;
  rememberedGrade?: string | null;
  officialAudience?: string | null;
}) {
  const metadata = input.content?.metadata ?? {};
  const format = inferCurriculumFormat({
    metadataFormat: metadata.format,
    programmeName: input.programmeName,
  });
  const savedGrade =
    typeof metadata.grade_level === "string" ? metadata.grade_level.trim() : "";
  const gradeLevel =
    savedGrade ||
    input.officialAudience?.trim() ||
    input.rememberedGrade?.trim() ||
    (format === "school" ? "JSS1" : "General audience");
  const savedSubject =
    typeof metadata.subject_area === "string"
      ? metadata.subject_area.trim()
      : "";
  const savedSchedule =
    typeof metadata.bootcamp_schedule === "string"
      ? metadata.bootcamp_schedule
      : "";
  const bootcampSchedule: BootcampSchedule = [
    "fulltime",
    "parttime",
    "weekend",
    "evening",
  ].includes(savedSchedule)
    ? (savedSchedule as BootcampSchedule)
    : "fulltime";

  const startTerm = Number(metadata.program_start_term);
  return {
    format,
    gradeLevel,
    subjectArea: savedSubject || input.courseTitle?.trim() || "",
    weeksPerTerm: weeksToWrite(metadata.weeks_per_term, input.content?.terms),
    programStartTerm: ([1, 2, 3].includes(startTerm) ? startTerm : 1) as
      | 1
      | 2
      | 3,
    bootcampDurationWeeks: positiveInteger(metadata.bootcamp_duration_weeks, 4),
    bootcampSchedule,
    onlineDurationWeeks: positiveInteger(metadata.online_duration_weeks, 8),
    onlineSessionsPerWeek: positiveInteger(
      metadata.online_sessions_per_week,
      2
    ),
    selfpacedModules: positiveInteger(metadata.selfpaced_modules, 6),
    selfpacedHoursPerModule: positiveInteger(
      metadata.selfpaced_hours_per_module,
      2
    ),
  };
}

/** New terms match the length of the ones already written, unless a length was saved. */
function weeksToWrite(
  saved: unknown,
  terms: readonly { weeks?: readonly unknown[] | null }[] | null | undefined
): string {
  const longest = Math.max(0, ...(terms ?? []).map((term) => term.weeks?.length ?? 0));
  const fits = [8, 10, 12].find((weeks) => weeks >= longest) ?? 12;
  return positiveInteger(saved, longest ? fits : 8);
}

/** Says which terms would be written, written over, or left alone, before it happens. */
export function describeWriting(input: {
  terms?: readonly { term: number; year?: number; weeks?: readonly unknown[] | null }[] | null;
  format: CurriculumDeliveryFormat;
  selected: readonly number[];
  year: number;
  labels: Record<number, string>;
}): { terms: string; replaced: string[]; kept: string[] } {
  const label = (year: number, term: number) =>
    `${year > 1 ? `Year ${year} ` : ""}${input.labels[term] ?? `Term ${term}`}`;
  const written = (input.terms ?? [])
    .filter((row) => (row.weeks?.length ?? 0) > 0)
    .map((row) => ({ year: row.year ?? 1, term: Number(row.term) }))
    .sort((a, b) => a.year - b.year || a.term - b.term);
  // Any other kind of course is saved whole, so it takes the place of everything there.
  const overwrites = (row: { year: number; term: number }) =>
    input.format !== "school" ||
    (row.year === input.year && input.selected.includes(row.term));
  const names = [...input.selected].sort((a, b) => a - b).map((term) => label(input.year, term));
  return {
    terms: names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "no term",
    replaced: written.filter(overwrites).map((row) => label(row.year, row.term)),
    kept: written.filter((row) => !overwrites(row)).map((row) => label(row.year, row.term)),
  };
}
