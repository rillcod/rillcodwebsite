/**
 * Central registration → programme mapping (DRY).
 * One map used by the public form, payment API, approvals, and ensureDefaultEnrollment.
 */

export type RegistrationEnrollmentType = 'school' | 'online' | 'in_person' | 'special' | '';

/** @deprecated Use RegistrationEnrollmentType; bootcamp was UI-only legacy for special handoff. */
export type LegacyRegistrationEnrollmentType = RegistrationEnrollmentType | 'bootcamp';

/** Canonical programme picks shown on the public form (labels must stay stable). */
export const SCHOOL_PROGRAMME_OPTIONS = [
  { value: 'Young Innovators', label: 'Young Innovators (ages 6 to 12): Scratch, games and first steps in AI', match: ['young innovator'] },
  { value: 'Teen Developers', label: 'Teen Developers (ages 12 to 18): Python, websites and AI', match: ['teen developer'] },
] as const;

export const SPECIALIST_PROGRAMME_OPTIONS = [
  { value: 'Python Programming', label: 'Python programming', match: ['python'] },
  { value: 'Web Development', label: 'Making websites', match: ['web development', 'web dev', 'full-stack', 'full stack'] },
  { value: 'AI & Data Science', label: 'AI and data', match: ['ai engineering', 'data analysis', 'ai &', 'machine learning'] },
  { value: 'Robotics & IoT', label: 'Robotics and smart devices', match: ['robotics', 'iot'] },
  { value: 'Scratch & Game Design', label: 'Scratch and making games', match: ['young innovator', 'scratch'] },
  { value: 'UI/UX Design', label: 'Designing apps and screens (UI/UX)', match: ['ui/ux', 'ui ux', 'design mastery'] },
  { value: 'Full-Stack Development', label: 'Full-stack development (advanced)', match: ['full-stack', 'full stack'] },
  { value: 'Digital Skills & Entrepreneurship', label: 'Digital skills and business', match: ['entrepreneur', 'digital skills'] },
  { value: 'Teen Developers', label: 'Teen Developers', match: ['teen developer'] },
] as const;

/** Substrings to find an active `programs.name` from a form course_interest value. */
export function courseInterestMatchNeedles(courseInterest?: string | null): string[] {
  const interest = (courseInterest || '').trim();
  if (!interest) return [];
  const lower = interest.toLowerCase();
  const needles = new Set<string>([lower]);

  for (const opt of [...SCHOOL_PROGRAMME_OPTIONS, ...SPECIALIST_PROGRAMME_OPTIONS]) {
    if (opt.value.toLowerCase() === lower || lower.includes(opt.value.toLowerCase())) {
      opt.match.forEach((m) => needles.add(m));
    }
  }

  // Extra aliases marketing copy often uses
  if (lower.includes('ai') && lower.includes('data')) {
    needles.add('ai engineering');
    needles.add('data analysis');
  }
  if (lower.includes('scratch') || lower.includes('game design')) needles.add('young innovator');
  if (lower.includes('cyber')) needles.add('teen developer');

  return [...needles];
}

export function resolveProgramFromInterest(
  programs: Array<{ id: string; name: string }>,
  courseInterest?: string | null,
): { id: string; name: string } | null {
  const needles = courseInterestMatchNeedles(courseInterest);
  if (!needles.length) return null;

  for (const needle of needles) {
    const hit = programs.find((p) => {
      const n = p.name.toLowerCase();
      return n === needle || n.includes(needle) || needle.includes(n);
    });
    if (hit) return hit;
  }
  return null;
}

/** The programme a school class belongs to, so a parent is not asked something the class already answers. */
export function programmeForClass(grade?: string | null): 'Young Innovators' | 'Teen Developers' | '' {
  const g = (grade || '').trim();
  if (/^(nursery|basic|primary)\b/i.test(g)) return 'Young Innovators';
  if (/^(jss|sss?)\b/i.test(g)) return 'Teen Developers';
  return '';
}

export function isAdultOrIndividualGrade(grade?: string | null): boolean {
  const g = (grade || '').toLowerCase();
  return /\b(adult|individual|professional|university|nysc|working)\b/.test(g);
}

/** Partner-school path may only sell flagship programmes at subsidised fee. */
export function isAllowedSchoolCourseInterest(courseInterest?: string | null): boolean {
  const v = (courseInterest || '').trim();
  return SCHOOL_PROGRAMME_OPTIONS.some((o) => o.value === v);
}

export const REGISTRATION_HEAR_ABOUT_OPTIONS = [
  { value: 'Social Media', label: 'Social Media' },
  { value: 'School Announcement', label: 'School / Teacher' },
  { value: 'Friend/Family', label: 'Friend or Family' },
  { value: 'Website', label: 'Website' },
  { value: 'Flyer/Poster', label: 'Flyer or Poster' },
  { value: 'Other', label: 'Other' },
] as const;
