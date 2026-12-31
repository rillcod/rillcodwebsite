/**
 * Follows a list of Scratch blocks one by one, so a learner can watch what each block does before
 * building it. Blocks it cannot act out, such as sounds, are still shown in their turn.
 */
export type ScratchStep = {
  /** Position of the block in the list. */
  at: number;
  x: number; y: number; dir: number; size: number; shown: boolean; costume: number;
  say: string; vars: Array<[string, string]>; trail: Array<[number, number]>;
  /** What the learner does here, or what cannot be shown. */
  note?: string;
};
type Line = { at: number; indent: number; words: string };
type Node = Line & { inside: Node[]; otherwise: Node[] };

const MOST = 400;
const HAT = /^(when|define)\b/i;
const HOLDS = /^(repeat|forever|if(?! on edge)|else)\b/i;

/** "say [Hello!] for (2) seconds" and 'say "Hello!" for 2 secs' are the same block. */
const clean = (words: string): string => words.trim().replace(/\s+v\]/g, "]").replace(/^[•\-*]\s+/, "").replace(/[[\]"“”]/g, "").replace(/\s+/g, " ").trim();

function tree(lines: Line[]): Node[] {
  const nodes: Node[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^end\b/i.test(line.words)) continue;
    const node: Node = { ...line, inside: [], otherwise: [] };
    if (HOLDS.test(line.words)) {
      let end = i + 1;
      // Some lists are written with no spaces at the front. Then the loop holds what follows, up to "end".
      const flat = lines[end] && lines[end].indent <= line.indent;
      while (end < lines.length && (flat ? !/^(end|else)\b/i.test(lines[end].words) : lines[end].indent > line.indent)) end += 1;
      node.inside = tree(lines.slice(i + 1, end));
      i = end - 1;
    }
    const last = nodes.at(-1);
    if (/^else\b/i.test(line.words) && last && /^if\b/i.test(last.words)) last.otherwise = node.inside;
    else nodes.push(node);
  }
  return nodes;
}

export function scratchSteps(blocks: string[], answers: string[] = []): ScratchStep[] {
  const lines: Line[] = blocks.flatMap((raw, at) => raw.split('\n').map((words) => ({ at, indent: /^\s*/.exec(words)![0].replace(/\t/g, '  ').length, words: clean(words) }))).filter((line) => line.words);
  const scripts: Line[][] = [];
  for (const line of lines) if (HAT.test(line.words) || !scripts.length) scripts.push([line]); else scripts.at(-1)!.push(line);

  const steps: ScratchStep[] = [];
  const vars = new Map<string, string>();
  const made = new Map<string, Node[]>();
  const sprite = { x: 0, y: 0, dir: 90, size: 100, shown: true, costume: 1, say: '' };
  const left = [...answers];
  let trail: Array<[number, number]> = [[0, 0]];
  let answer = '';

  const value = (words: string): string => {
    const said = words.trim().replace(/^\((.*)\)$/, '$1').trim();
    if (/^answer$/i.test(said)) return answer;
    for (const [name, held] of vars) if (name.toLowerCase() === said.toLowerCase()) return held;
    const random = /^pick random (-?\d+) to (-?\d+)$/i.exec(said);
    if (random) return String(Math.round((Number(random[1]) + Number(random[2])) / 2));
    const join = /^join (.+?) ?\((.+)\)$/i.exec(said) ?? /^join (\S+) (.+)$/i.exec(said);
    if (join) return `${value(join[1])} ${value(join[2])}`.replace(/\s+/g, ' ').trim();
    const sum = /^(.+?)\s*([+\-*/])\s*(.+)$/.exec(said);
    if (sum) {
      const [a, b] = [Number(value(sum[1])), Number(value(sum[3]))];
      if (Number.isFinite(a) && Number.isFinite(b)) return String(sum[2] === '+' ? a + b : sum[2] === '-' ? a - b : sum[2] === '*' ? a * b : a / b);
    }
    return said;
  };
  const number = (words: string | undefined, other = 0): number => { const n = Number(value(words ?? '')); return Number.isFinite(n) ? n : other; };
  /** Null when only a real project could say, such as "touching edge?". */
  const isTrue = (words: string): boolean | null => {
    const said = words.replace(/\bthen\b.*$/i, '').replace(/^<\s*/, '').replace(/\s*>\s*$/, '').trim();
    const test = /^(.+?)\s*(>|<|=)\s*(.+)$/.exec(said);
    if (!test) return null;
    const [a, b] = [value(test[1]), value(test[3])];
    if (test[2] === '=') return a.toLowerCase() === b.toLowerCase() || Number(a) === Number(b);
    return test[2] === '>' ? Number(a) > Number(b) : Number(a) < Number(b);
  };
  const add = (at: number, note?: string) => {
    const spot = trail.at(-1)!;
    if (spot[0] !== sprite.x || spot[1] !== sprite.y) trail = [...trail, [sprite.x, sprite.y]];
    steps.push({ at, ...sprite, vars: [...vars], trail, ...(note && { note }) });
  };
  const keep = () => { sprite.x = Math.max(-230, Math.min(230, sprite.x)); sprite.y = Math.max(-170, Math.min(170, sprite.y)); };

  const run = (nodes: Node[]): void => {
    for (const node of nodes) {
      if (steps.length >= MOST) return;
      const { words, at } = node;
      const is = (shape: RegExp) => shape.exec(words);
      let m: RegExpExecArray | null;
      if ((m = is(/^repeat until (.+)$/i))) {
        for (let i = 0; i < 20 && steps.length < MOST; i += 1) { const now = isTrue(m[1]); add(at, now === null ? 'It repeats until this happens.' : undefined); if (now !== false) break; run(node.inside); }
      } else if ((m = is(/^repeat \(?(.+?)\)?(?: times)?$/i))) {
        const times = Math.min(50, Math.max(0, number(m[1], 3)));
        for (let i = 0; i < times && steps.length < MOST; i += 1) { add(at, `Round ${i + 1} of ${times}`); run(node.inside); }
      } else if (is(/^forever/i)) {
        for (let i = 0; i < 4 && steps.length < MOST; i += 1) { add(at, i === 3 ? 'It goes on until you press the red stop sign.' : `Round ${i + 1}`); run(node.inside); }
        return;
      } else if ((m = is(/^if (?!on edge)(.+)$/i))) {
        const now = isTrue(m[1]);
        add(at, now === null ? 'If this is true, it does the blocks inside.' : now ? 'This is true.' : 'This is not true.');
        run(now === false ? node.otherwise : node.inside);
      } else if ((m = is(/^move (.+?) steps?/i))) { const far = number(m[1], 10), turn = ((90 - sprite.dir) * Math.PI) / 180; sprite.x = Math.round(sprite.x + far * Math.cos(turn)); sprite.y = Math.round(sprite.y + far * Math.sin(turn)); keep(); add(at); }
      else if ((m = is(/^turn (?:(right|left|clockwise|anticlockwise|counterclockwise|cw|ccw|↻|↺|⟳|⟲) )?\(?(-?[\d.]+)\)?(?: degrees)?/i))) { sprite.dir = (((sprite.dir + Number(m[2]) * (/left|anti|counter|ccw|↺|⟲/i.test(m[1] ?? '') ? -1 : 1)) % 360) + 360) % 360; add(at); }
      else if ((m = is(/^point in direction (.+)$/i))) { sprite.dir = number(m[1], 90); add(at); }
      else if ((m = is(/^(?:go to|glide .+? to) x:? ?\(?(-?[\w.]+)\)? y:? ?\(?(-?[\w.]+)\)?/i))) { sprite.x = number(m[1]); sprite.y = number(m[2]); keep(); add(at); }
      else if ((m = is(/^(change|set) ([xy]) (?:by|to) (.+)$/i))) { const axis = m[2].toLowerCase() as 'x' | 'y'; sprite[axis] = (m[1].toLowerCase() === 'set' ? 0 : sprite[axis]) + number(m[3]); keep(); add(at); }
      else if ((m = is(/^(change|set) size (?:by|to) \(?(-?[\d.]+)/i))) { sprite.size = Math.max(20, Math.min(300, (m[1].toLowerCase() === 'set' ? 0 : sprite.size) + Number(m[2]))); add(at); }
      else if ((m = is(/^(?:say|think) (.+?) for .+$/i))) { sprite.say = value(m[1].replace(/^'(.*)'$/, '$1')); add(at); sprite.say = ''; }
      else if ((m = is(/^(?:say|think) ?(.*)$/i))) { sprite.say = value(m[1].replace(/^'(.*)'$/, '$1')); add(at); }
      else if ((m = is(/^ask (.+?)(?: and wait)?$/i))) { answer = left.shift() ?? 'Ada'; sprite.say = m[1].replace(/^'(.*)'$/, '$1'); add(at, `You type: ${answer}`); sprite.say = ''; }
      else if ((m = is(/^(set|change) (.+?) (to|by) (.+)$/i)) && !/effect|volume|tempo|pen/i.test(m[2])) { const name = [...vars.keys()].find((item) => item.toLowerCase() === m![2].toLowerCase()) ?? m[2]; vars.set(name, m[1].toLowerCase() === 'set' ? value(m[4]) : String(number(vars.get(name)) + number(m[4], 1))); add(at); }
      else if (is(/^(show|hide)$/i)) { sprite.shown = /show/i.test(words); add(at); }
      else if (is(/costume/i)) { sprite.costume += 1; add(at); }
      else if (is(/^stop\b/i)) { add(at); return; }
      else if (made.has(words.toLowerCase())) { add(at, 'It does the blocks you defined.'); run(made.get(words.toLowerCase())!); }
      else add(at, /sound|play|drum|note/i.test(words) ? 'You hear the sound in Scratch.' : undefined);
    }
  };

  for (const [first, ...rest] of scripts) if (/^define\b/i.test(first.words)) made.set(first.words.replace(/^define\s+/i, '').toLowerCase(), tree(rest));
  for (const script of scripts) {
    const [first, ...rest] = script;
    if (/^define\b/i.test(first.words)) continue;
    if (!HAT.test(first.words)) { run(tree(script)); continue; }
    const does = /flag/i.test(first.words) ? 'You press the green flag.' : /key/i.test(first.words) ? `You press the ${/when (.+?) key/i.exec(first.words)?.[1] ?? ''} key.` : /clicked/i.test(first.words) ? 'You click the sprite.' : undefined;
    add(first.at, does);
    run(tree(rest));
  }
  return steps;
}
