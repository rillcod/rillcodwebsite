/** The Scratch blocks a learner can put together here. Kept as plain lines, two spaces for each step inside. */
export type BlockLine = { depth: number; text: string };
export type ScratchPart = { name: string; look: string; is: RegExp; blocks: string[] };

export const SCRATCH_PARTS: ScratchPart[] = [
  { name: 'Events', look: 'border-yellow-600 bg-yellow-400 text-slate-900', is: /^(when|define)\b/i, blocks: ['when green flag clicked', 'when [space] key pressed', 'when this sprite clicked'] },
  { name: 'Motion', look: 'border-blue-800 bg-blue-600 text-white', is: /^(move|turn|go to|glide|point|change [xy] by|set [xy] to|if on edge)\b/i, blocks: ['move (10) steps', 'turn right (15) degrees', 'turn left (15) degrees', 'go to x: (0) y: (0)', 'glide (1) secs to x: (100) y: (0)', 'change x by (10)', 'change y by (10)', 'point in direction (90)', 'if on edge, bounce'] },
  { name: 'Looks', look: 'border-purple-800 bg-purple-600 text-white', is: /^(say|think|next costume|switch costume|set size|change size|show|hide)\b/i, blocks: ['say [Hello!] for (2) seconds', 'say [Hello!]', 'say [join Hello answer] for (2) seconds', 'think [Hmm] for (2) seconds', 'next costume', 'set size to (100)', 'change size by (10)', 'show', 'hide'] },
  { name: 'Sound', look: 'border-fuchsia-900 bg-fuchsia-700 text-white', is: /^(play|start sound|stop all sounds|set volume)\b/i, blocks: ['play sound [pop] until done', 'stop all sounds'] },
  { name: 'Control', look: 'border-orange-700 bg-orange-400 text-slate-900', is: /^(wait|repeat|forever|if|else|stop|end)\b/i, blocks: ['wait (1) seconds', 'repeat (10)', 'forever', 'repeat until <[score] = (10)>', 'if <[score] > (5)> then', 'else', 'stop all'] },
  { name: 'Questions', look: 'border-sky-800 bg-sky-700 text-white', is: /^ask\b/i, blocks: ['ask [What is your name?] and wait'] },
  { name: 'Numbers', look: 'border-orange-900 bg-orange-700 text-white', is: /^(set|change)\b/i, blocks: ['set [score] to (0)', 'change [score] by (1)', 'set [number] to (pick random 1 to 10)'] },
];
export const partOf = (text: string): ScratchPart => SCRATCH_PARTS.find((part) => part.is.test(text.trim())) ?? SCRATCH_PARTS[4];

const HOLDS = /^(repeat|forever|if(?! on edge)|else)\b/i;
const STARTS = /^(when|define)\b/i;
export const holds = (text: string) => HOLDS.test(text.trim());

/** Reads saved work back, older work too. */
export function blockLines(code: string): BlockLine[] {
  return code.split('\n').filter((line) => line.trim() && !/^\s*end\s*$/i.test(line)).map((line) => ({
    depth: Math.floor((/^\s*/.exec(line)![0].replace(/\t/g, '  ').length) / 2),
    text: line.trim().replace(/🚩/g, 'green flag').replace(/↻/g, 'right').replace(/↺/g, 'left').replace(/\s+/g, ' '),
  }));
}

/** What the stage needs: an empty loop must not swallow the blocks after it. */
export const linesForStage = (lines: BlockLine[]): string[] => lines.map((line, i) => {
  const shown = '  '.repeat(line.depth) + line.text;
  return holds(line.text) && (lines[i + 1]?.depth ?? 0) <= line.depth ? `${shown}\n${'  '.repeat(line.depth)}end` : shown;
});

/** The last line that belongs to the block at `at`, counting everything inside it. */
const endOf = (lines: BlockLine[], at: number) => { let end = at + 1; while (end < lines.length && lines[end].depth > lines[at].depth) end += 1; return end; };

/** Adds a block after the chosen one: inside a loop, beside anything else, and a new script for an event. */
export function placeBlock(lines: BlockLine[], at: number, text: string): { lines: BlockLine[]; at: number } {
  if (STARTS.test(text) || at < 0) return { lines: [...lines, { depth: 0, text }], at: lines.length };
  const before = lines[at];
  if (/^else\b/i.test(text)) {
    // "else" goes with the nearest "if" above it.
    for (let i = at; i >= 0; i -= 1) if (/^if (?!on edge)/i.test(lines[i].text)) { const to = endOf(lines, i); return { lines: [...lines.slice(0, to), { depth: lines[i].depth, text }, ...lines.slice(to)], at: to }; }
    return { lines, at };
  }
  const depth = holds(before.text) ? before.depth + 1 : before.depth;
  return { lines: [...lines.slice(0, at + 1), { depth, text }, ...lines.slice(at + 1)], at: at + 1 };
}

/** Null when the block cannot go there. A loop moves with everything inside it. */
export function moveBlock(lines: BlockLine[], at: number, how: 'up' | 'down' | 'in' | 'out'): { lines: BlockLine[]; at: number } | null {
  const line = lines[at];
  if (!line) return null;
  const end = endOf(lines, at), group = lines.slice(at, end);
  if (how === 'in' || how === 'out') {
    if (STARTS.test(line.text)) return null;
    const above = lines[at - 1];
    if (how === 'in' && !(above && (above.depth > line.depth || (above.depth === line.depth && holds(above.text))))) return null;
    if (how === 'out' && !line.depth) return null;
    const by = how === 'in' ? 1 : -1;
    return { lines: [...lines.slice(0, at), ...group.map((one) => ({ ...one, depth: one.depth + by })), ...lines.slice(end)], at };
  }
  if (how === 'up') {
    if (!at) return null;
    let to = at - 1;
    while (to > 0 && lines[to].depth > line.depth) to -= 1;
    if (lines[to].depth !== line.depth) return null;
    return { lines: [...lines.slice(0, to), ...group, ...lines.slice(to, at), ...lines.slice(end)], at: to };
  }
  if (end >= lines.length || lines[end].depth !== line.depth) return null;
  const after = endOf(lines, end);
  return { lines: [...lines.slice(0, at), ...lines.slice(end, after), ...group, ...lines.slice(after)], at: at + after - end };
}
