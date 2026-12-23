/**
 * Large-scale intelligent comment & growth warehouse for report cards.
 * Provides high-speed, predictive, pedagogical narrative assembly with
 * zero network delay, domain-specific contextualization, pronoun handling,
 * diverse sentence architectures, and deep profile differentiation.
 */

export type PerformanceBand = 'distinction' | 'merit' | 'pass' | 'support';
export type ComponentType = 'theory' | 'practical' | 'classwork' | 'assignments' | 'attendance' | 'assessment';
export type Gender = 'male' | 'female' | string | null | undefined;
export type CommentTone = 'comprehensive' | 'analytical' | 'creative' | 'collaborative';
export type StudentArchetype = 'tinkerer' | 'theorist' | 'diligent' | 'creative' | 'balanced';

export interface WarehouseStudentInput {
  studentName?: string;
  gender?: Gender;
  topic?: string;
  courseName?: string;
  overallScore?: number;
  theoryScore?: number;
  classworkScore?: number;
  practicalScore?: number;
  attendanceScore?: number;
  participationScore?: number;
  assessmentScore?: number;
  tone?: CommentTone;
  qualifiers?: {
    classwork?: string;
    projects?: string;
    homework?: string;
  };
  recommendations?: string[];
}

export interface Pronouns {
  subject: string;      // he / she / they
  Subject: string;      // He / She / They
  object: string;       // him / her / them
  Object: string;       // Him / Her / Them
  possessive: string;   // his / her / their
  Possessive: string;   // His / Her / Their
  possessiveNoun: string; // his / hers / theirs
}

export function resolvePronouns(gender: Gender, studentName?: string): Pronouns {
  const g = String(gender || '').trim().toLowerCase();
  if (g === 'male' || g === 'm' || g === 'boy') {
    return {
      subject: 'he', Subject: 'He',
      object: 'him', Object: 'Him',
      possessive: 'his', Possessive: 'His',
      possessiveNoun: 'his',
    };
  }
  if (g === 'female' || g === 'f' || g === 'girl') {
    return {
      subject: 'she', Subject: 'She',
      object: 'her', Object: 'Her',
      possessive: 'her', Possessive: 'Her',
      possessiveNoun: 'hers',
    };
  }
  const firstName = (studentName || 'The student').trim().split(/\s+/)[0] || 'The student';
  return {
    subject: firstName, Subject: firstName,
    object: firstName, Object: firstName,
    possessive: firstName + "'s", Possessive: firstName + "'s",
    possessiveNoun: firstName + "'s",
  };
}

export function formatStudentFirstName(fullName?: string): string {
  if (!fullName?.trim()) return 'The student';
  const parts = fullName.trim().split(/\s+/);
  return parts[0];
}

export function cleanTopic(topic?: string, courseName?: string): string {
  const t = topic?.trim() || courseName?.trim() || 'practical computing';
  return t.replace(/^module\s*\d*[:\--]\s*/i, '').trim();
}

export function determinePerformanceBand(score: number): PerformanceBand {
  if (score >= 80) return 'distinction';
  if (score >= 65) return 'merit';
  if (score >= 48) return 'pass';
  return 'support';
}

export type DomainType = 'python' | 'scratch' | 'web' | 'robotics' | 'design' | 'general';

export function detectDomain(topic: string, course: string): DomainType {
  const combined = (topic + ' ' + course).toLowerCase();
  if (/python|backend|django|flask|data science|numpy|pandas/.test(combined)) return 'python';
  if (/scratch|block|sprite|animation|game maker|roblox/.test(combined)) return 'scratch';
  if (/web|html|css|frontend|ui|ux|website|javascript|react/.test(combined)) return 'web';
  if (/robot|micro:?bit|arduino|sensor|hardware|circuit|iot|stem|electronics/.test(combined)) return 'robotics';
  if (/design|figma|graphics|photoshop|illustrator|canva|creative/.test(combined)) return 'design';
  return 'general';
}

export function detectArchetype(input: WarehouseStudentInput): StudentArchetype {
  // A part with no score is unknown, not weak: never compare against a guess.
  const { theoryScore: theory, practicalScore: practical, attendanceScore: homework, classworkScore: classwork } = input;

  if (theory != null && practical != null) {
    if (practical >= theory + 10) return 'tinkerer';
    if (theory >= practical + 10) return 'theorist';
  }
  if (homework != null && classwork != null && homework >= 85 && classwork >= 80) return 'diligent';
  if (input.qualifiers?.projects && /creative|innovative|unique|ambitious/i.test(input.qualifiers.projects)) return 'creative';
  return 'balanced';
}

/** Strongest and weakest recorded parts. Null when there is nothing to compare. */
export function findKeyComponents(input: WarehouseStudentInput): { strongest: ComponentType | null; weakest: ComponentType | null } {
  const scores = ([
    ['theory', input.theoryScore],
    ['practical', input.practicalScore],
    ['classwork', input.classworkScore],
    ['assignments', input.attendanceScore],
    ['attendance', input.participationScore],
    ['assessment', input.assessmentScore],
  ] as Array<[ComponentType, number | null | undefined]>)
    .filter((entry): entry is [ComponentType, number] => entry[1] != null)
    .sort((a, b) => b[1] - a[1]);
  if (scores.length < 2 || scores[0][1] === scores[scores.length - 1][1]) return { strongest: null, weakest: null };
  // Only call something a strength when the score really is good.
  return { strongest: scores[0][1] >= 60 ? scores[0][0] : null, weakest: scores[scores.length - 1][0] };
}

/** Turns a saved recommendation into a sentence about this learner. */
function recommendationSentence(raw: string, name: string, p: Pronouns): string {
  const text = raw.trim().replace(/\.+$/, '');
  if (!text) return '';
  if (/^the student\b/i.test(text)) return `${text.replace(/^the student\b/i, p.Subject).replace(/\bthe student\b/gi, p.object).replace(/\btheir\b/g, p.possessive)}.`;
  if (/^[a-z]/.test(text)) return `A good next step is to ${text}.`;
  return `${text.replace(/\bthe student\b/gi, name)}.`;
}

function renderTemplate(
  template: string,
  name: string,
  p: Pronouns,
  topic: string
): string {
  return template
    .replace(/\{name\}/g, name)
    .replace(/\{He\}/g, p.Subject)
    .replace(/\{he\}/g, p.subject)
    .replace(/\{Him\}/g, p.Object)
    .replace(/\{him\}/g, p.object)
    .replace(/\{His\}/g, p.Possessive)
    .replace(/\{his\}/g, p.possessive)
    .replace(/\{topic\}/g, topic);
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

// ============================================================================
// DIVERSE OPENING ARCHITECTURES (Prevents all comments starting identically)
// ============================================================================

const OPENING_STRUCTURES: Record<PerformanceBand, {
  direct: string[];
  contextual: string[];
  possessive: string[];
  trait: string[];
}> = {
  "distinction": {
    "direct": [
      "{name} has had an excellent term in {topic}.",
      "{name} understands {topic} very well and works to a high standard.",
      "{name} is one of our strongest learners in {topic} this term."
    ],
    "contextual": [
      "All through our lessons on {topic}, {name} has done excellent work.",
      "From the first lesson on {topic} to the last, {name} has worked very well.",
      "We have really enjoyed watching {name} do so well in {topic} this term."
    ],
    "possessive": [
      "{name}'s work in {topic} has been excellent this term.",
      "{name}'s understanding of {topic} is very strong.",
      "{name}'s results in {topic} show careful thinking and real effort."
    ],
    "trait": [
      "{name} is a confident learner who enjoys a challenge in {topic}.",
      "Curious and careful, {name} has done very well in {topic}.",
      "{name} thinks things through and has done excellent work in {topic}."
    ]
  },
  "merit": {
    "direct": [
      "{name} has done well in {topic} this term.",
      "{name} has a good understanding of {topic}.",
      "{name} is making good progress in {topic}."
    ],
    "contextual": [
      "During our lessons on {topic}, {name} has worked well and kept improving.",
      "Over the term, {name} has become more confident in {topic}.",
      "It has been good to see {name} grow in {topic} this term."
    ],
    "possessive": [
      "{name}'s work in {topic} has been good this term.",
      "{name}'s understanding of {topic} has grown well.",
      "{name}'s effort in {topic} is showing in the results."
    ],
    "trait": [
      "{name} is a hardworking learner who has done well in {topic}.",
      "Focused and willing, {name} has made good progress in {topic}.",
      "{name} takes learning seriously and it shows in {topic}."
    ]
  },
  "pass": {
    "direct": [
      "{name} understands the basics of {topic} and is still building on them.",
      "{name} is making steady progress in {topic}.",
      "{name} has learnt the main starting points of {topic}."
    ],
    "contextual": [
      "With some guidance in class, {name} has learnt the basics of {topic}.",
      "Over the term, {name} has begun to feel more at home with {topic}.",
      "{name} has kept going with {topic}, even when it was not easy."
    ],
    "possessive": [
      "{name}'s understanding of {topic} is growing step by step.",
      "{name}'s work in {topic} is improving.",
      "{name}'s effort in {topic} is a good base to build on."
    ],
    "trait": [
      "{name} is willing to learn and has picked up the basics of {topic}.",
      "Polite and willing, {name} is making progress in {topic}.",
      "{name} responds well when shown how to do something in {topic}."
    ]
  },
  "support": {
    "direct": [
      "{name} is still finding {topic} difficult, but is willing to learn.",
      "{name} is at the early stage of learning {topic}.",
      "{name} has made a small start with {topic} and needs more support."
    ],
    "contextual": [
      "With close help from the teacher, {name} can follow the first steps of {topic}.",
      "{name} does better in {topic} when each step is shown slowly.",
      "This term, {name} has begun to learn the first ideas in {topic}."
    ],
    "possessive": [
      "{name}'s willingness to try is a good place to start in {topic}.",
      "{name}'s confidence in {topic} is still growing.",
      "{name}'s progress in {topic} is slow for now, but it can improve with help."
    ],
    "trait": [
      "{name} accepts help well and is beginning to learn {topic}.",
      "{name} is a pleasant learner who needs more time with {topic}.",
      "{name} listens when guided and is starting to learn {topic}."
    ]
  }
};

// ============================================================================
// DOMAIN-SPECIFIC TECHNICAL EVIDENCE CLAUSES
// ============================================================================

const DOMAIN_TECHNICAL_EVIDENCE: Record<DomainType, Record<PerformanceBand, string[]>> = {
  "python": {
    "distinction": [
      "{He} can plan a short program, write it and fix most mistakes without help.",
      "{His} code is neat and easy to follow.",
      "{He} explains clearly what each part of the code does."
    ],
    "merit": [
      "{He} can write short Python programs and use loops and conditions well.",
      "{He} reads error messages and usually finds the mistake.",
      "{His} code is getting neater with every lesson."
    ],
    "pass": [
      "{He} can write simple Python commands and follow a worked example.",
      "{He} is learning to use variables and run code step by step.",
      "With a little help, {he} can fix simple typing mistakes in code."
    ],
    "support": [
      "{He} can type a short program when shown each step.",
      "{He} is learning how a written instruction becomes something the computer does.",
      "{He} does best with a worked example to follow."
    ]
  },
  "scratch": {
    "distinction": [
      "{He} builds games and animations with many parts that work well together.",
      "{He} tries new blocks alone and works out what they do.",
      "{His} Scratch projects are creative and well planned."
    ],
    "merit": [
      "{He} uses loops, costumes and sensing blocks well in {his} projects.",
      "{His} projects tell a clear story and run smoothly.",
      "{He} tests {his} project and fixes what does not work."
    ],
    "pass": [
      "{He} can join movement and event blocks to make a simple animation.",
      "{He} can change costumes and backdrops and put actions in order.",
      "With a little help, {he} can add sound and movement to a project."
    ],
    "support": [
      "{He} enjoys making characters move when shown the blocks to use.",
      "{He} can start a project with the green flag and is learning what comes next.",
      "{He} is learning where to find each block and how they join together."
    ]
  },
  "web": {
    "distinction": [
      "{He} builds clean web pages that are easy to read and use.",
      "{His} pages are well arranged and look good on the screen.",
      "{He} chooses colours, text and layout with care."
    ],
    "merit": [
      "{He} uses HTML and CSS well to build a tidy page.",
      "{He} checks {his} page in the browser and fixes what looks wrong.",
      "{His} pages are getting better arranged each time."
    ],
    "pass": [
      "{He} can build a simple page with headings, text and pictures.",
      "{He} can change colours and fonts with CSS.",
      "With an example to follow, {he} can put together a neat page."
    ],
    "support": [
      "{He} can add headings and pictures when guided.",
      "{He} is learning how opening and closing tags work.",
      "{He} is beginning to see how a change in the code changes the page."
    ]
  },
  "robotics": {
    "distinction": [
      "{He} connects parts correctly and writes code that makes them respond as planned.",
      "When something does not work, {he} checks the wiring and code calmly and finds the fault.",
      "{He} handles the kit with care and tests every step."
    ],
    "merit": [
      "{He} can connect sensors and write code that reacts to them.",
      "{He} looks after the kit and keeps {his} work area tidy.",
      "{He} finds loose connections and fixes them well."
    ],
    "pass": [
      "{He} can connect simple parts and load a starter program.",
      "{He} understands how a button or sensor can switch something on.",
      "With guidance, {he} can follow a simple wiring picture."
    ],
    "support": [
      "{He} enjoys the practical lessons and handles the kit with care.",
      "{He} is learning the names of the parts and where each wire goes.",
      "{He} can build a simple circuit when guided step by step."
    ]
  },
  "design": {
    "distinction": [
      "{His} designs are well balanced, with good use of colour and text.",
      "{He} plans a design before starting and improves it after feedback.",
      "{He} uses the design tools with speed and confidence."
    ],
    "merit": [
      "{He} makes neat designs with a good choice of colours.",
      "{He} plans {his} work and follows the brief.",
      "{He} goes back to improve small details in {his} designs."
    ],
    "pass": [
      "{He} can use the main tools to make a simple poster.",
      "{He} is learning where to place text and pictures on a page.",
      "With an example to follow, {he} can make a neat design."
    ],
    "support": [
      "{He} enjoys trying out shapes and colours.",
      "{He} is learning where to find each tool.",
      "With help, {he} can arrange a simple design neatly."
    ]
  },
  "general": {
    "distinction": [
      "{He} works through hard tasks calmly and usually finds {his} own answer.",
      "{His} work is careful, complete and well presented.",
      "{He} often does more than the task asks for."
    ],
    "merit": [
      "{He} works with care and finishes tasks well.",
      "{He} asks good questions and uses the answers in {his} work.",
      "{He} can use what was taught in class in a new task."
    ],
    "pass": [
      "{He} can finish most tasks after seeing an example.",
      "{He} follows instructions better now than at the start.",
      "With encouragement, {he} completes the practical work."
    ],
    "support": [
      "{He} takes part when guided and does better one step at a time.",
      "{He} is trying to improve and needs regular support.",
      "{He} is learning the basics with help from the teacher."
    ]
  }
};

// ============================================================================
// ARCHETYPE-BASED SYNTHESIS CLAUSES
// ============================================================================

const ARCHETYPE_SYNTHESIS: Record<StudentArchetype, string[]> = {
  "tinkerer": [
    "{He} learns best by doing, and practical work is where {he} shines.",
    "{He} is strongest when building and testing things.",
    "Practical work is clearly {his} strong side."
  ],
  "theorist": [
    "{He} understands new ideas quickly and explains them well.",
    "{His} written work is a real strength.",
    "{He} thinks a problem through before starting."
  ],
  "diligent": [
    "{He} works hard and hands in good work regularly.",
    "{He} can be relied on to do {his} work and do it well.",
    "{His} steady effort sets a good example in class."
  ],
  "creative": [
    "{He} brings {his} own ideas to every project.",
    "{His} projects are original and fun to look at.",
    "{He} likes to try a different way of doing things."
  ],
  "balanced": [
    "{He} does equally well in written and practical work.",
    "{His} work is steady across the course.",
    "{He} keeps an even standard in all parts of the course."
  ]
};

// ============================================================================
// COMPONENT-AWARE GROWTH OPENINGS & TARGETS
// ============================================================================

const GROWTH_OPENING_ARCHITECTURES: Record<PerformanceBand, {
  forward: string[];
  methodical: string[];
  encouraging: string[];
}> = {
  "distinction": {
    "forward": [
      "{name} is ready for harder tasks in {topic}.",
      "The next step for {name} is a bigger project in {topic}.",
      "We would like {name} to try a {topic} project of {his} own."
    ],
    "methodical": [
      "{name} can grow further by explaining {his} work to others.",
      "{name} should test {his} work in more than one way before calling it finished.",
      "{name} can now start planning {his} work on paper before beginning."
    ],
    "encouraging": [
      "{name} has done so well that we want to keep {him} challenged.",
      "We would love to see {name} enter a coding or STEM competition.",
      "{name} should keep up the good work and keep asking questions."
    ]
  },
  "merit": {
    "forward": [
      "{name} is close to the top grades and can get there with more practice in {topic}.",
      "To move up, {name} should check {his} work carefully before handing it in.",
      "We encourage {name} to try hard questions alone before asking for help."
    ],
    "methodical": [
      "{name} will work faster by planning the steps before starting.",
      "Going back over finished work will help {name} spot small mistakes.",
      "{name} should speak up more in class and explain {his} thinking."
    ],
    "encouraging": [
      "{name} is doing well and can do even better next term.",
      "With a little more revision, {name} can reach the top grades.",
      "We are pleased with {name}'s progress and want to see it continue."
    ]
  },
  "pass": {
    "forward": [
      "{name} needs more regular practice in {topic}.",
      "{name} should ask for help as soon as something in {topic} is not clear.",
      "A little {topic} practice at home each week will help {name}."
    ],
    "methodical": [
      "Reading class notes the same day will help {name} remember more.",
      "{name} will find big tasks easier by doing one small part at a time.",
      "Keeping a list of new words and their meanings will help {name} in tests."
    ],
    "encouraging": [
      "{name} can do well in this subject with regular practice.",
      "{name} is capable of more than the result shows.",
      "{name} should not be afraid of mistakes, because they are part of learning."
    ]
  },
  "support": {
    "forward": [
      "{name} needs to go back over the basics of {topic}.",
      "{name} needs short, regular practice in {topic} at home.",
      "{name} needs extra help with {topic} next term."
    ],
    "methodical": [
      "{name} should take one step at a time and check each step with the teacher.",
      "Doing the class examples again at home will help {name}.",
      "{name} should finish one small task before starting another."
    ],
    "encouraging": [
      "With patience and regular practice, {name} can improve in {topic}.",
      "Please praise {name} for each small step forward at home.",
      "We will keep supporting {name}, and help at home will make a difference."
    ]
  }
};

const COMPONENT_GROWTH_TARGETS: Record<ComponentType, string[]> = {
  "practical": [
    "More hands-on practice will help.",
    "Building one small project at home would be good practice.",
    "Testing each part before moving to the next will make {his} work stronger."
  ],
  "theory": [
    "Reading the notes again before each lesson will help with written work.",
    "Explaining each idea in {his} own words will help {him} remember it.",
    "A few minutes of revision each evening will help in written tests."
  ],
  "classwork": [
    "Taking a more active part in class will help.",
    "Listening closely when the teacher shows an example will save time later.",
    "Asking questions during the lesson will help {him} keep up."
  ],
  "assignments": [
    "Handing in every assignment on time will help.",
    "Doing homework regularly will make new lessons easier.",
    "A set time for homework each week would help."
  ],
  "attendance": [
    "Coming to every lesson will help {him} keep up.",
    "Missing fewer lessons will make a real difference.",
    "Any missed lesson should be caught up quickly."
  ],
  "assessment": [
    "Practising past questions will help in the next test.",
    "Reading each question twice before answering will help in tests.",
    "Going over corrected tests will show {him} what to work on."
  ]
};

/** Used when no single part of the work stands out as the weak one. */
const GENERAL_GROWTH_TARGETS = [
  "A little practice at home each week will help.",
  "Going over class work again at home will help.",
  "Asking a question whenever something is not clear will help.",
];

const COMPONENT_STRENGTHS: Record<ComponentType, string[]> = {
  "practical": [
    "Practical work was {his} strongest area.",
    "{He} did best in the practical work."
  ],
  "theory": [
    "Written work was {his} strongest area.",
    "{He} did best in the written examination."
  ],
  "classwork": [
    "Class exercises were {his} strongest area.",
    "{He} did best in the class exercises."
  ],
  "assignments": [
    "Homework was {his} strongest area.",
    "{He} did best in the homework and assignments."
  ],
  "attendance": [
    "{He} came to lessons regularly.",
    "{His} attendance was good."
  ],
  "assessment": [
    "Class tests were {his} strongest area.",
    "{He} did best in the class tests."
  ]
};

// ============================================================================
// SMART PREDICTIVE ASSEMBLY ENGINE
// ============================================================================

export function generatePredictiveComments(input: WarehouseStudentInput): {
  key_strengths: string;
  areas_for_growth: string;
} {
  const name = formatStudentFirstName(input.studentName);
  const p = resolvePronouns(input.gender, name);
  const topic = cleanTopic(input.topic, input.courseName);
  const score = input.overallScore ?? (input.theoryScore ?? 70);
  const band = determinePerformanceBand(score);
  const domain = detectDomain(topic, input.courseName || '');
  const { strongest, weakest } = findKeyComponents(input);

  // Multi-tier deterministic seed so every student gets a stable, unique fingerprint
  const seed = hashString(
    String(input.studentName || 'student') + ':' +
    topic + ':' +
    score + ':' +
    (input.theoryScore || 0) + ':' +
    (input.practicalScore || 0)
  );

  // --------------------------------------------------------------------------
  // STRENGTH GENERATION (an opening, then what the scores show)
  // --------------------------------------------------------------------------

  const openingStyles: Array<keyof typeof OPENING_STRUCTURES['distinction']> = [
    'direct', 'contextual', 'possessive', 'trait'
  ];
  const chosenStyle = openingStyles[seed % openingStyles.length];
  const openLeads = OPENING_STRUCTURES[band][chosenStyle];
  const s1 = renderTemplate(openLeads[seed % openLeads.length], name, p, topic);

  // Only say what the recorded scores show. Without them, speak about the course.
  const s2List = strongest && band !== 'support' ? COMPONENT_STRENGTHS[strongest] : DOMAIN_TECHNICAL_EVIDENCE[domain][band];
  const s2 = renderTemplate(s2List[(seed + 1) % s2List.length], name, p, topic);

  const fullStrengths = [s1, s2].filter(Boolean).join(' ').trim();

  // --------------------------------------------------------------------------
  // GROWTH GENERATION (Constructive, domain-aware & targeted)
  // --------------------------------------------------------------------------

  const growthStyles: Array<keyof typeof GROWTH_OPENING_ARCHITECTURES['distinction']> = [
    'forward', 'methodical', 'encouraging'
  ];
  const chosenGrowthStyle = growthStyles[(seed + 3) % growthStyles.length];
  const gLeads = GROWTH_OPENING_ARCHITECTURES[band][chosenGrowthStyle];
  const g1 = renderTemplate(gLeads[(seed + 4) % gLeads.length], name, p, topic);

  let g2 = '';
  const recommendation = Array.isArray(input.recommendations) ? String(input.recommendations[0] ?? '') : '';
  if (recommendation.trim()) {
    g2 = recommendationSentence(recommendation, name, p);
  } else {
    const targetList = weakest ? COMPONENT_GROWTH_TARGETS[weakest] : GENERAL_GROWTH_TARGETS;
    g2 = renderTemplate(targetList[(seed + 5) % targetList.length], name, p, topic);
  }

  const fullGrowth = [g1, g2].filter(Boolean).join(' ').trim();

  return {
    key_strengths: fullStrengths,
    areas_for_growth: fullGrowth,
  };
}

// ============================================================================
// 1-CLICK BANK SUGGESTIONS (Diverse across styles & archetypes)
// ============================================================================

export function getStrengthBankSuggestions(input: WarehouseStudentInput): string[] {
  const name = formatStudentFirstName(input.studentName);
  const p = resolvePronouns(input.gender, name);
  const topic = cleanTopic(input.topic, input.courseName);
  const score = input.overallScore ?? (input.theoryScore ?? 70);
  const band = determinePerformanceBand(score);
  const domain = detectDomain(topic, input.courseName || '');
  const archetype = detectArchetype(input);

  const structures = OPENING_STRUCTURES[band];
  const domainEvidences = DOMAIN_TECHNICAL_EVIDENCE[domain][band];
  const archetypeSyn = ARCHETYPE_SYNTHESIS[archetype];

  const results: string[] = [];

  // 1. Technical / Analytical Variation
  const lead1 = renderTemplate(structures.direct[0] || structures.direct[0], name, p, topic);
  const ev1 = renderTemplate(domainEvidences[0] || domainEvidences[0], name, p, topic);
  results.push(`${lead1} ${ev1}`.trim());

  // 2. Creative / Practical Contextual Variation
  const lead2 = renderTemplate(structures.contextual[0] || structures.direct[1], name, p, topic);
  const ev2 = renderTemplate(domainEvidences[1 % domainEvidences.length], name, p, topic);
  results.push(`${lead2} ${ev2}`.trim());

  // 3. Trait & Character Variation
  const lead3 = renderTemplate(structures.trait[0] || structures.direct[2], name, p, topic);
  const syn3 = renderTemplate(archetypeSyn[0], name, p, topic);
  results.push(`${lead3} ${syn3}`.trim());

  // 4. Concise / High-Impact Variation
  const lead4 = renderTemplate(structures.possessive[0] || structures.direct[0], name, p, topic);
  const ev4 = renderTemplate(domainEvidences[2 % domainEvidences.length], name, p, topic);
  results.push(`${lead4} ${ev4}`.trim());

  return results;
}

export function getGrowthBankSuggestions(input: WarehouseStudentInput): string[] {
  const name = formatStudentFirstName(input.studentName);
  const p = resolvePronouns(input.gender, name);
  const topic = cleanTopic(input.topic, input.courseName);
  const score = input.overallScore ?? (input.theoryScore ?? 70);
  const band = determinePerformanceBand(score);
  const { weakest } = findKeyComponents(input);

  const architectures = GROWTH_OPENING_ARCHITECTURES[band];
  const targets = weakest ? COMPONENT_GROWTH_TARGETS[weakest] : GENERAL_GROWTH_TARGETS;

  const results: string[] = [];

  // 1. Forward Mastery / Extension Target
  const lead1 = renderTemplate(architectures.forward[0], name, p, topic);
  const target1 = renderTemplate(targets[0], name, p, topic);
  results.push(`${lead1} ${target1}`.trim());

  // 2. Methodical Strategy Target
  const lead2 = renderTemplate(architectures.methodical[0], name, p, topic);
  const target2 = renderTemplate(targets[1 % targets.length], name, p, topic);
  results.push(`${lead2} ${target2}`.trim());

  // 3. Encouraging / Confidence Target
  const lead3 = renderTemplate(architectures.encouraging[0], name, p, topic);
  const target3 = renderTemplate(targets[2 % targets.length], name, p, topic);
  results.push(`${lead3} ${target3}`.trim());

  // 4. Action-focused Direct Target
  const lead4 = renderTemplate(architectures.forward[1 % architectures.forward.length], name, p, topic);
  results.push(`${lead4} ${target1}`.trim());

  return results;
}
