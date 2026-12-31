import { stripBracketedScores } from '@/lib/reports/clarity';

/**
 * Curriculum-aware module & milestone suggestions and comment compacting helpers
 * used by Result Builder. Extracted from builder/page.tsx for maintainability
 * and clean separation of concerns.
 */

export const MODULE_SUGGESTIONS: Record<string, { modules: string[]; next: string[] }> = {
  python: {
    modules: ['Variables & Data Types', 'Control Flow & Loops', 'Functions & Scope', 'Lists & Dictionaries', 'OOP Basics', 'File Handling', 'APIs & Libraries', 'Final Project'],
    next: ['Control Flow & Loops', 'Functions & Scope', 'Lists & Dictionaries', 'OOP Basics', 'File Handling', 'APIs & Libraries', 'Final Project', 'Course Complete'],
  },
  javascript: {
    modules: ['Variables & Data Types', 'Control Flow & Conditionals', 'Functions & Scope', 'Arrays & Objects', 'DOM Manipulation', 'Events & Listeners', 'Async JS & Fetch API', 'Final JS Project'],
    next: ['Control Flow & Conditionals', 'Functions & Scope', 'Arrays & Objects', 'DOM Manipulation', 'Events & Listeners', 'Async JS & Fetch API', 'Final JS Project', 'Course Complete'],
  },
  html: {
    modules: ['HTML Structure & Tags', 'Text, Links & Media', 'Tables & Forms', 'Semantic HTML5', 'CSS Selectors & Properties', 'Box Model & Layout', 'Flexbox & Grid', 'Final Webpage Project'],
    next: ['Text, Links & Media', 'Tables & Forms', 'Semantic HTML5', 'CSS Selectors & Properties', 'Box Model & Layout', 'Flexbox & Grid', 'Final Webpage Project', 'Course Complete'],
  },
  web: {
    modules: ['HTML Fundamentals', 'CSS Styling & Layout', 'Flexbox & Grid', 'JavaScript Basics', 'DOM Manipulation', 'Forms & Validation', 'Responsive Design', 'Deployment'],
    next: ['CSS Styling & Layout', 'Flexbox & Grid', 'JavaScript Basics', 'DOM Manipulation', 'Forms & Validation', 'Responsive Design', 'Deployment', 'Course Complete'],
  },
  ai: {
    modules: ['Intro to AI & ML', 'Data Collection & Cleaning', 'Supervised Learning', 'Model Training', 'Evaluation & Metrics', 'Neural Networks Basics', 'Real-world Projects', 'AI Ethics'],
    next: ['Data Collection & Cleaning', 'Supervised Learning', 'Model Training', 'Evaluation & Metrics', 'Neural Networks Basics', 'Real-world Projects', 'AI Ethics', 'Course Complete'],
  },
  robotics: {
    modules: ['Circuit Fundamentals', 'Arduino Setup', 'Sensors & Actuators', 'Motor Control', 'LED & Display Programming', 'Line Follower Build', 'Autonomous Systems', 'Final Robot Project'],
    next: ['Arduino Setup', 'Sensors & Actuators', 'Motor Control', 'LED & Display Programming', 'Line Follower Build', 'Autonomous Systems', 'Final Robot Project', 'Course Complete'],
  },
  scratch: {
    modules: ['Scratch Interface & Sprites', 'Motion & Events', 'Loops & Conditions', 'Variables & Operators', 'Interactive Stories', 'Game Design', 'Animation Project', 'Sharing & Publishing'],
    next: ['Motion & Events', 'Loops & Conditions', 'Variables & Operators', 'Interactive Stories', 'Game Design', 'Animation Project', 'Sharing & Publishing', 'Course Complete'],
  },
  game: {
    modules: ['Game Design Principles', 'Engine Setup (Unity/GDevelop)', 'Player Movement', 'Collision & Physics', 'Score & UI', 'Levels & Progression', 'Sound & Effects', 'Publish & Share'],
    next: ['Engine Setup (Unity/GDevelop)', 'Player Movement', 'Collision & Physics', 'Score & UI', 'Levels & Progression', 'Sound & Effects', 'Publish & Share', 'Course Complete'],
  },
  default: {
    modules: ['Introduction & Setup', 'Core Concepts Week 1-2', 'Practical Skills Week 3-4', 'Mid-term Assessment', 'Advanced Topics Week 5-6', 'Project Development', 'Final Assessment', 'Course Review'],
    next: ['Core Concepts Week 1-2', 'Practical Skills Week 3-4', 'Mid-term Assessment', 'Advanced Topics Week 5-6', 'Project Development', 'Final Assessment', 'Course Review', 'Course Complete'],
  },
};

export function getModuleSuggestions(courseName: string): { modules: string[]; next: string[] } {
  const lower = (courseName || '').toLowerCase();
  if (lower.includes('python')) return MODULE_SUGGESTIONS.python;
  if (lower.includes('javascript') || lower.includes('js ') || lower === 'js') return MODULE_SUGGESTIONS.javascript;
  if (lower.startsWith('html') || lower.startsWith('css') || (lower.includes('html') && lower.includes('css') && !lower.includes('javascript'))) return MODULE_SUGGESTIONS.html;
  if (lower.includes('web') || lower.includes('html') || lower.includes('css')) return MODULE_SUGGESTIONS.web;
  if (lower.includes('ai') || lower.includes('machine') || lower.includes('ml')) return MODULE_SUGGESTIONS.ai;
  if (lower.includes('robot') || lower.includes('arduino')) return MODULE_SUGGESTIONS.robotics;
  if (lower.includes('scratch')) return MODULE_SUGGESTIONS.scratch;
  if (lower.includes('game')) return MODULE_SUGGESTIONS.game;
  return MODULE_SUGGESTIONS.default;
}

export const MILESTONE_SUGGESTIONS: Record<string, string[]> = {
  default: [
    'Completed all assigned coursework for the term',
    'Demonstrated strong problem-solving skills',
    'Successfully built and submitted a project',
    'Showed consistent attendance and participation',
    'Improved coding speed and accuracy significantly',
    'Passed all assessments above the pass mark',
  ],
  python: [
    'Mastered Python syntax: variables, loops, and functions',
    'Built a working Python project (calculator / quiz / game)',
    'Understood object-oriented programming concepts',
    'Successfully used Python libraries (e.g. math, random)',
    'Debugged and fixed at least 3 real code errors',
    'Completed Python exercises with 80%+ accuracy',
  ],
  javascript: [
    'Mastered JS fundamentals: variables, functions, and arrays',
    'Built interactive web features using DOM manipulation',
    'Handled user events with event listeners and callbacks',
    'Fetched and displayed live data from a public API',
    'Debugged JavaScript errors using the browser console',
    'Completed a final JavaScript project with real functionality',
  ],
  html: [
    'Built well-structured HTML pages using semantic tags',
    'Styled layouts using CSS properties and the box model',
    'Created responsive designs with Flexbox or Grid',
    'Built working forms with labels, validation, and inputs',
    'Understood the difference between block and inline elements',
    'Delivered a final multi-page styled HTML/CSS website',
  ],
  web: [
    'Built a fully styled HTML/CSS webpage from scratch',
    'Applied responsive design using Flexbox or Grid',
    'Added interactivity to a page using JavaScript',
    'Deployed a live website (GitHub Pages or Netlify)',
    'Understood DOM manipulation and event handling',
    'Created a personal portfolio website',
  ],
  ai: [
    'Understood core concepts of Artificial Intelligence',
    'Trained a basic classification model using real data',
    'Explored AI tools and their real-world applications',
    'Completed a machine learning project end-to-end',
    'Understood bias, fairness, and ethics in AI systems',
    'Applied AI techniques to solve a local problem',
  ],
  robotics: [
    'Assembled and programmed an Arduino-based circuit',
    'Controlled LEDs, motors, and sensors using code',
    'Built a functional robot prototype for a real task',
    'Understood basic electronics: voltage, current, resistance',
    'Completed wiring and debugging of a hardware project',
    'Demonstrated safe and proper use of lab equipment',
  ],
  scratch: [
    'Created an interactive Scratch animation story',
    'Built a working game using Scratch sprites and blocks',
    'Used loops, conditions, and events correctly in Scratch',
    'Recorded and shared a Scratch project with the class',
    'Demonstrated computational thinking through block logic',
    'Helped a classmate fix their Scratch project',
  ],
  game: [
    'Designed and built a playable 2D game',
    'Applied game logic: score, lives, levels, and collision',
    'Used a game engine or framework to develop the project',
    'Created original game art or used free assets ethically',
    'Playtested and improved game based on peer feedback',
    'Wrote a brief game design document (GDD)',
  ],
};

export function getMilestoneSuggestions(courseName: string): string[] {
  const lower = (courseName || '').toLowerCase();
  if (lower.includes('python')) return MILESTONE_SUGGESTIONS.python;
  if (lower.includes('javascript') || lower.includes('js ') || lower === 'js') return MILESTONE_SUGGESTIONS.javascript;
  if (lower.startsWith('html') || lower.startsWith('css') || (lower.includes('html') && lower.includes('css') && !lower.includes('javascript'))) return MILESTONE_SUGGESTIONS.html;
  if (lower.includes('web') || lower.includes('html') || lower.includes('css')) return MILESTONE_SUGGESTIONS.web;
  if (lower.includes('ai') || lower.includes('machine') || lower.includes('ml')) return MILESTONE_SUGGESTIONS.ai;
  if (lower.includes('robot') || lower.includes('arduino') || lower.includes('iot')) return MILESTONE_SUGGESTIONS.robotics;
  if (lower.includes('scratch')) return MILESTONE_SUGGESTIONS.scratch;
  if (lower.includes('game')) return MILESTONE_SUGGESTIONS.game;
  return MILESTONE_SUGGESTIONS.default;
}

/** A comfortable length: about three short sentences, easy to read on every card. */
export const REPORT_COMMENT_LIMIT = 320;
/** The most the box accepts. The cards shrink the words slightly to keep one page. */
export const REPORT_COMMENT_MAX = 520;

/** A teacher says "Ada", not "Ada Obi" and never "the student". */
export function callByFirstName(value: string, studentName: string): string {
  const name = studentName.replace(/\s+/g, ' ').trim();
  const typed = name.split(' ')[0] ?? '';
  const first = typed.length > 2 && typed === typed.toUpperCase() ? typed[0] + typed.slice(1).toLowerCase() : typed;
  if (!first || !value.trim()) return value.trim();
  const full = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return value.replace(new RegExp(full, 'gi'), first).replace(/\b(?:the|this) (?:student|learner|pupil)\b/gi, first).trim();
}

export function growthSentences(value: string): string[] {
  return (value.trim().match(/[^.!?]+(?:[.!?]+|$)/g) || [])
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/**
 * Tidies suggested or AI-written words: no bracketed scores such as "(12%)", at
 * most three sentences, and never cut in the middle of a sentence. Only for
 * words the app wrote. What a teacher types goes through tidyTypedComment.
 */
function compactComment(value: string): string {
  const sentences = growthSentences(stripBracketedScores(value)).slice(0, 3);
  let result = '';
  for (const sentence of sentences) {
    const next = result ? `${result} ${sentence}` : sentence;
    if (next.length > REPORT_COMMENT_LIMIT) break;
    result = next;
  }
  if (!result && sentences.length) {
    const shortened = sentences[0].slice(0, REPORT_COMMENT_LIMIT - 1);
    result = shortened.slice(0, Math.max(shortened.lastIndexOf(' '), 0)).trim();
  }
  if (result && !/[.!?]$/.test(result)) result += '.';
  return result;
}

export function compactGrowthText(value: string): string {
  return compactComment(value);
}

export function compactStrengthText(value: string): string {
  return compactComment(value);
}

/** A teacher's own words are kept exactly; only stray spaces are cleaned. */
export function tidyTypedComment(value: string): string {
  return value.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}

/** Adds one ready sentence after what is already written. Never drops or repeats words. */
export function addCommentSentence(current: string, sentence: string): string {
  const text = tidyTypedComment(current);
  if (!text) return sentence;
  if (text.toLowerCase().includes(sentence.toLowerCase().replace(/[.!?]+$/, ''))) return text;
  return `${/[.!?]$/.test(text) ? text : `${text}.`} ${sentence}`;
}

export function smartMilestonesForModule(courseName: string, currentModule: string, nextModule: string): string[] {
  if (!currentModule) return [];
  const course = courseName || 'the course';
  const next = nextModule && nextModule !== 'Course Complete'
    ? `Prepared to progress to ${nextModule}`
    : `Consolidated the completed ${course} learning sequence`;
  return [
    `Explained the key concepts in ${currentModule}`,
    `Applied ${currentModule} through practical ${course} activities`,
    next,
  ];
}
