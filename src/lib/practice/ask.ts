/** The small pieces every practice question is made from. */
export type Random = () => number;
/** `step` is the rung the question tests. The first question, about the week's idea, has none. */
export type Round = { say: string; show: string; options: string[]; answer: number; step?: 1 | 2 | 3 };
export type Maker = (r: Random) => Round;

/** Small and repeatable, so a test can play every game. */
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const between = (r: Random, low: number, high: number) => low + Math.floor(r() * (high - low + 1));
export const shuffle = <T,>(r: Random, list: readonly T[]): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};
export function ask(r: Random, say: string, show: string, right: string, wrong: readonly string[]): Round {
  const options = shuffle(r, [right, ...[...new Set(wrong)].filter((item) => item !== right).slice(0, 2)]);
  return { say, show, options, answer: options.indexOf(right) };
}
export const numbers = (r: Random, say: string, show: string, right: number) =>
  ask(r, say, show, String(right), shuffle(r, [right + 1, right - 1, right + 2, right + 3].filter((n) => n >= 0)).map(String));
