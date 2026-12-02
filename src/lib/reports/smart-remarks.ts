/**
 * Instant, honest, zero-latency teacher remark composer.
 *
 * Uses the student's actual score band, course/module context, and ONLY the
 * assessments actually recorded (e.g. Exam only, 1st Test only, 1st Test + Exam,
 * or full term) so remarks never mention unassessed activities.
 */

export interface SmartRemarksInput {
  studentName?: string | null;
  courseName?: string | null;
  currentModule?: string | null;
  nextModule?: string | null;
  overallScore: number;
  recordedLabels?: string[];
}

export interface SmartRemarksOutput {
  keyStrengths: string;
  areasForGrowth: string;
}

function firstNameOf(fullName?: string | null): string {
  const clean = String(fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'The learner';
  return clean.split(' ')[0] || 'The learner';
}

function stableVariant(seed: string, count: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % Math.max(1, count);
}

function formatBasis(labels?: string[]): string {
  const clean = (labels ?? []).map((x) => x.trim()).filter(Boolean);
  if (clean.length === 0) return 'term assessment';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')}, and ${clean[clean.length - 1]}`;
}

export function buildSmartStudentRemarks(input: SmartRemarksInput): SmartRemarksOutput {
  const name = firstNameOf(input.studentName);
  const course = String(input.courseName ?? '').trim() || 'the programme';
  const curMod = String(input.currentModule ?? '').trim();
  const nextMod = String(input.nextModule ?? '').trim();
  const score = Math.max(0, Math.min(100, Math.round(Number(input.overallScore) || 0)));
  const basis = formatBasis(input.recordedLabels);
  const topicRef = curMod ? `${curMod} in ${course}` : course;
  const nextRef = nextMod ? `as we advance into ${nextMod}` : `in upcoming ${course} lessons`;
  const v = stableVariant(`${name}|${course}|${score}`, 3);

  if (score >= 85) {
    const strengths = [
      `${name} achieved an outstanding ${score}% across ${basis}, showing strong command of ${topicRef} and clear analytical thinking.`,
      `${name} delivered exceptional results (${score}%) in ${basis}, demonstrating mastery of core concepts in ${topicRef}.`,
      `${name} excelled with ${score}% in ${basis}, consistently applying problem-solving skills with accuracy in ${topicRef}.`,
    ];
    const growth = [
      `Continue stretching problem-solving depth through independent challenges ${nextRef}.`,
      `Maintain this high standard and take on deeper applied tasks ${nextRef}.`,
      `Keep refining speed and technical precision while exploring advanced exercises ${nextRef}.`,
    ];
    return { keyStrengths: strengths[v], areasForGrowth: growth[v] };
  }

  if (score >= 70) {
    const strengths = [
      `${name} performed strongly with ${score}% in ${basis}, demonstrating solid understanding of ${topicRef}.`,
      `${name} earned a commendable ${score}% in ${basis}, showing reliable grasp of key concepts in ${topicRef}.`,
      `${name} showed steady confidence and strong recall (${score}%) across ${basis} in ${topicRef}.`,
    ];
    const growth = [
      `Focus on reviewing finer details and practicing higher-order questions to push into top distinction ${nextRef}.`,
      `Strengthen consistency on multi-step problems and review worked examples regularly ${nextRef}.`,
      `Keep building accuracy under timed conditions to sustain distinction-level performance ${nextRef}.`,
    ];
    return { keyStrengths: strengths[v], areasForGrowth: growth[v] };
  }

  if (score >= 55) {
    const strengths = [
      `${name} achieved a creditable ${score}% in ${basis}, demonstrating functional understanding of foundational ideas in ${topicRef}.`,
      `${name} showed encouraging progress with ${score}% across ${basis}, grasping core principles in ${topicRef}.`,
      `${name} earned ${score}% in ${basis}, showing steady effort and growing familiarity with ${topicRef}.`,
    ];
    const growth = [
      `Dedicate regular revision time to tricky topics and practice step-by-step exercises to move into the distinction band ${nextRef}.`,
      `Review class notes weekly and ask targeted questions during lessons to boost confidence ${nextRef}.`,
      `Practice applying concepts to unfamiliar questions to turn solid understanding into higher marks ${nextRef}.`,
    ];
    return { keyStrengths: strengths[v], areasForGrowth: growth[v] };
  }

  if (score >= 40) {
    const strengths = [
      `${name} attained a pass mark of ${score}% in ${basis}, showing emerging grasp of basic concepts in ${topicRef}.`,
      `${name} demonstrated foundational familiarity (${score}%) in ${basis} and is beginning to connect key ideas in ${topicRef}.`,
      `${name} recorded ${score}% in ${basis}, showing willingness to engage with the fundamentals of ${topicRef}.`,
    ];
    const growth = [
      `Schedule guided revision on foundational topics and complete regular practice drills before assessments ${nextRef}.`,
      `Focus on mastering core definitions and step-by-step examples with teacher support ${nextRef}.`,
      `Increase structured home practice and seek early clarification on difficult steps ${nextRef}.`,
    ];
    return { keyStrengths: strengths[v], areasForGrowth: growth[v] };
  }

  const strengths = [
    `${name} participated in ${basis} (${score}%) and has a clear starting baseline to build core foundations in ${topicRef}.`,
    `${name} completed ${basis} (${score}%), giving us clear visibility into the foundational skills to reinforce in ${topicRef}.`,
    `${name} attempted ${basis} (${score}%) and will benefit from structured, step-by-step reinforcement in ${topicRef}.`,
  ];
  const growth = [
    `Prioritize one-on-one guided revision on core fundamentals and short daily practice tasks to build steady confidence ${nextRef}.`,
    `Revisit foundational lessons step by step with close teacher check-ins and regular home review ${nextRef}.`,
    `Focus on mastering one core concept at a time with structured practice exercises ${nextRef}.`,
  ];
  return { keyStrengths: strengths[v], areasForGrowth: growth[v] };
}
