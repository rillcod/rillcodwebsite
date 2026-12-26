/** Blocks that open a thought. They are shown with what comes next, never alone on a screen. */
const LEADS = new Set(['heading', 'text', 'quote', 'callout', 'image', 'illustration', 'lottie', 'motion-graphics']);
const MOST_LEADS = 3;

/** A long lesson as small steps. Each step is a list of block positions. */
export function lessonSteps(blocks: Array<{ type?: unknown }>): number[][] {
  const steps: number[][] = [];
  let step: number[] = [];
  blocks.forEach((block, index) => {
    step.push(index);
    if (!LEADS.has(String(block?.type)) || step.length > MOST_LEADS) { steps.push(step); step = []; }
  });
  // Closing words belong to the last thing done.
  if (step.length) { if (steps.length) steps[steps.length - 1].push(...step); else steps.push(step); }
  return steps;
}

export function stepsProgress(step: number, total: number): number {
  return total > 0 ? Math.min(100, Math.max(0, Math.round(((step + 1) / total) * 100))) : 0;
}
