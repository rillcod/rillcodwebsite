export type GrowthCategory = 'concepts' | 'classwork' | 'practical' | 'assignments' | 'attendance' | 'assessment';

export type GrowthRecommendation = {
  id: string;
  category: GrowthCategory;
  label: string;
  text: string;
  priority: number;
  evidence: string;
};

export type GrowthRecommendationInput = {
  studentName?: string;
  courseName?: string;
  currentModule?: string;
  nextModule?: string;
  /** Null or left out means no score was recorded, which is not the same as zero. */
  theory?: number | null;
  classwork?: number | null;
  practical?: number | null;
  assignments?: number | null;
  attendance?: number | null;
  assessment?: number | null;
  assignmentCompletion?: number;
};

const cleanScore = (value: number | null | undefined) => Number.isFinite(value) ? Math.max(0, Math.min(100, Number(value))) : 0;
const context = (value: string | undefined, fallback: string) => value?.trim() || fallback;

export function buildGrowthRecommendations(input: GrowthRecommendationInput): GrowthRecommendation[] {
  const course = context(input.courseName, 'the course');
  const current = context(input.currentModule, course);
  const next = context(input.nextModule, 'the next module');
  const completion = cleanScore(input.assignmentCompletion ?? input.assignments);

  const candidates: GrowthRecommendation[] = [
    {
      id: 'understanding', category: 'concepts', label: 'Understanding the Lesson',
      priority: 100 - cleanScore(input.theory), evidence: `Written work: ${cleanScore(input.theory)}%`,
      text: `The student should go over ${current} again in small steps, and explain each step in their own words.`,
    },
    {
      id: 'class-participation', category: 'classwork', label: 'Class Participation',
      priority: 100 - cleanScore(input.classwork), evidence: `Class activities: ${cleanScore(input.classwork)}%`,
      text: `The student should take a more active part in class and ask for help as soon as something is not clear.`,
    },
    {
      id: 'practical-confidence', category: 'practical', label: 'Practical Confidence',
      priority: 100 - cleanScore(input.practical), evidence: `Practical work: ${cleanScore(input.practical)}%`,
      text: `The student should practise one task at a time and check each step before moving on.`,
    },
    {
      id: 'work-completion', category: 'assignments', label: 'Completing Assigned Work',
      priority: 100 - (input.assignments != null ? Math.min(cleanScore(input.assignments), completion) : completion), evidence: `Work completed: ${completion}%`,
      text: `The student should finish and hand in assignments more regularly, because steady practice makes new lessons easier.`,
    },
    {
      id: 'attendance-focus', category: 'attendance', label: 'Attendance and Focus',
      priority: 100 - cleanScore(input.attendance), evidence: `Attendance and participation: ${cleanScore(input.attendance)}%`,
      text: `Coming to every lesson will help the student keep up, and any missed work should be caught up quickly.`,
    },
    {
      id: 'independent-practice', category: 'assessment', label: 'Independent Practice',
      priority: 100 - cleanScore(input.assessment), evidence: `Independent assessment: ${cleanScore(input.assessment)}%`,
      text: `The student should try one ${current} activity again without help, to be ready for ${next}.`,
    },
  ];

  // Never advise on work nobody recorded: a blank attendance box is not poor attendance.
  const recorded: Record<GrowthCategory, boolean> = {
    concepts: input.theory != null,
    classwork: input.classwork != null,
    practical: input.practical != null,
    assignments: input.assignments != null || input.assignmentCompletion != null,
    attendance: input.attendance != null,
    assessment: input.assessment != null,
  };
  const known = candidates.filter((item) => recorded[item.category]);

  return (known.length ? known : candidates.filter((item) => item.category === 'concepts' || item.category === 'assessment'))
    .sort((a, b) => b.priority - a.priority || a.label.localeCompare(b.label)).slice(0, 6);
}

export function composeGrowthRecommendations(recommendations: GrowthRecommendation[], maxSentences = 2): string {
  return recommendations
    .filter((item, index, all) => all.findIndex(other => other.category === item.category) === index)
    .slice(0, Math.max(1, maxSentences))
    .map(item => item.text)
    .join(' ');
}