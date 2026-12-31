/**
 * Every Scratch block of the Playground, in one table. The drag-and-drop editor, the saved words and
 * the live stage all read it, so a block always looks, saves and works the same way.
 *
 * Work is kept as plain lines, two spaces for each step inside, the way a teacher would write it:
 *   sprite [Cat] look [cat] at x: (0) y: (-60) size (100)
 *   when green flag clicked
 *   repeat (4)
 *     move (100) steps
 */
export type Value = string | Block;
export type Block = { op: string; a: Value[]; inside?: Block[]; otherwise?: Block[]; id?: string };
export type Script = Block[];
export type Sprite = { name: string; look: string; x: number; y: number; size: number; scripts: Script[] };
export type Project = { backdrop: string; sprites: Sprite[] };

/** n = number, t = words, b = yes or no, or a list to pick from. A name starting with $ comes from the project. */
export type Slot = { kind: 'n' | 't'; first: string } | { kind: 'b' } | { kind: 'pick'; from: string | readonly string[]; first: string };
export type Shape = 'hat' | 'stack' | 'holds' | 'last' | 'value' | 'yesno';
export type BlockDef = { op: string; group: string; text: string; slots: Slot[]; shape: Shape; /** It ends a stack even though it holds blocks. */ ends?: boolean; also?: boolean };

export const GROUPS = [
  { name: 'Motion', color: '#2f6fde' }, { name: 'Looks', color: '#8a4fe0' }, { name: 'Sound', color: '#b8399f' }, { name: 'Events', color: '#b98500' },
  { name: 'Control', color: '#c96f0c' }, { name: 'Sensing', color: '#1f86a8' }, { name: 'Maths', color: '#2f8a3a' }, { name: 'Numbers', color: '#cf5b12' },
  { name: 'Pen', color: '#0b8a6a' }, { name: 'My blocks', color: '#d6405f' },
] as const;

export const KEYS = ['space', 'up arrow', 'down arrow', 'left arrow', 'right arrow', 'any', ...'abcdefghijklmnopqrstuvwxyz0123456789'];
export const SOUNDS = ['pop', 'jump', 'win', 'lose', 'laser', 'bell', 'clap', 'whistle', 'drum', 'coin'] as const;
export const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'black', 'white'] as const;
export const BACKDROPS = ['Plain', 'Grid', 'Sky', 'Grass', 'Beach', 'City', 'Night', 'Space', 'Under water', 'Classroom'] as const;

const n = (first: number | string): Slot => ({ kind: 'n', first: String(first) });
const t = (first: string): Slot => ({ kind: 't', first });
const yes: Slot = { kind: 'b' };
const pick = (from: string | readonly string[], first: string): Slot => ({ kind: 'pick', from, first });
const def = (group: string, shape: Shape, op: string, text: string, ...slots: Slot[]): BlockDef => ({ op, group, text, slots, shape });

/** Exact ones stand before general ones, because the first that fits a line is used. */
export const BLOCKS: BlockDef[] = [
  def('Motion', 'stack', 'move', 'move %1 steps', n(10)),
  def('Motion', 'stack', 'right', 'turn right %1 degrees', n(15)),
  def('Motion', 'stack', 'left', 'turn left %1 degrees', n(15)),
  def('Motion', 'stack', 'goto', 'go to x: %1 y: %2', n(0), n(0)),
  def('Motion', 'stack', 'goplace', 'go to %1', pick('$places', 'random position')),
  def('Motion', 'stack', 'glide', 'glide %1 secs to x: %2 y: %3', n(1), n(100), n(0)),
  def('Motion', 'stack', 'glideplace', 'glide %1 secs to %2', n(1), pick('$places', 'random position')),
  def('Motion', 'stack', 'point', 'point in direction %1', n(90)),
  def('Motion', 'stack', 'towards', 'point towards %1', pick('$places', 'mouse pointer')),
  def('Motion', 'stack', 'changex', 'change x by %1', n(10)),
  def('Motion', 'stack', 'setx', 'set x to %1', n(0)),
  def('Motion', 'stack', 'changey', 'change y by %1', n(10)),
  def('Motion', 'stack', 'sety', 'set y to %1', n(0)),
  def('Motion', 'stack', 'bounce', 'if on edge, bounce'),
  def('Motion', 'stack', 'rotation', 'set rotation style %1', pick(['left-right', 'all around', "don't rotate"], 'left-right')),
  def('Motion', 'value', 'xpos', 'x position'),
  def('Motion', 'value', 'ypos', 'y position'),
  def('Motion', 'value', 'dir', 'direction'),

  def('Looks', 'stack', 'sayfor', 'say %1 for %2 seconds', t('Hello!'), n(2)),
  def('Looks', 'stack', 'say', 'say %1', t('Hello!')),
  def('Looks', 'stack', 'thinkfor', 'think %1 for %2 seconds', t('Hmm...'), n(2)),
  def('Looks', 'stack', 'think', 'think %1', t('Hmm...')),
  def('Looks', 'stack', 'next', 'next costume'),
  def('Looks', 'stack', 'costume', 'switch costume to %1', n(1)),
  def('Looks', 'stack', 'backdrop', 'switch backdrop to %1', pick(BACKDROPS, 'Beach')),
  def('Looks', 'stack', 'changesize', 'change size by %1', n(10)),
  def('Looks', 'stack', 'setsize', 'set size to %1 %', n(100)),
  def('Looks', 'stack', 'changeeffect', 'change %1 effect by %2', pick(['color', 'ghost'], 'color'), n(25)),
  def('Looks', 'stack', 'seteffect', 'set %1 effect to %2', pick(['color', 'ghost'], 'color'), n(0)),
  def('Looks', 'stack', 'cleareffects', 'clear graphic effects'),
  def('Looks', 'stack', 'show', 'show'),
  def('Looks', 'stack', 'hide', 'hide'),
  def('Looks', 'stack', 'front', 'go to front'),
  def('Looks', 'value', 'costumeno', 'costume number'),
  def('Looks', 'value', 'size', 'size'),

  def('Sound', 'stack', 'playuntil', 'play sound %1 until done', pick(SOUNDS, 'pop')),
  def('Sound', 'stack', 'play', 'start sound %1', pick(SOUNDS, 'pop')),
  def('Sound', 'stack', 'tone', 'play note %1 for %2 beats', n(60), n(0.5)),
  def('Sound', 'stack', 'tempo', 'set tempo to %1', n(120)),
  def('Sound', 'stack', 'quiet', 'stop all sounds'),

  def('Events', 'hat', 'flag', 'when green flag clicked'),
  def('Events', 'hat', 'key', 'when %1 key pressed', pick(KEYS, 'space')),
  def('Events', 'hat', 'clicked', 'when this sprite clicked'),
  def('Events', 'hat', 'receive', 'when I receive %1', pick('$messages', 'start')),
  def('Events', 'stack', 'sendwait', 'broadcast %1 and wait', pick('$messages', 'start')),
  def('Events', 'stack', 'send', 'broadcast %1', pick('$messages', 'start')),

  def('Control', 'stack', 'wait', 'wait %1 seconds', n(1)),
  def('Control', 'stack', 'waituntil', 'wait until %1', yes),
  def('Control', 'holds', 'until', 'repeat until %1', yes),
  def('Control', 'holds', 'repeat', 'repeat %1', n(10)),
  { ...def('Control', 'holds', 'forever', 'forever'), ends: true },
  def('Control', 'holds', 'if', 'if %1 then', yes),
  { ...def('Control', 'holds', 'ifelse', 'if %1 then, else', yes), also: true },
  def('Control', 'stack', 'stopothers', 'stop other scripts in sprite'),
  def('Control', 'last', 'stop', 'stop %1', pick(['all', 'this script'], 'all')),
  def('Control', 'hat', 'cloned', 'when I start as a clone'),
  def('Control', 'stack', 'clone', 'create clone of myself'),
  def('Control', 'last', 'unclone', 'delete this clone'),

  def('Sensing', 'stack', 'ask', 'ask %1 and wait', t('What is your name?')),
  def('Sensing', 'value', 'answer', 'answer'),
  def('Sensing', 'yesno', 'touching', 'touching %1 ?', pick('$touch', 'edge')),
  def('Sensing', 'yesno', 'keydown', 'key %1 pressed?', pick(KEYS, 'space')),
  def('Sensing', 'yesno', 'mousedown', 'mouse down?'),
  def('Sensing', 'value', 'mousex', 'mouse x'),
  def('Sensing', 'value', 'mousey', 'mouse y'),
  def('Sensing', 'value', 'distance', 'distance to %1', pick('$places', 'mouse pointer')),
  def('Sensing', 'value', 'timer', 'timer'),
  def('Sensing', 'stack', 'resettimer', 'reset timer'),

  def('Maths', 'value', 'random', 'pick random %1 to %2', n(1), n(10)),
  def('Maths', 'value', 'join', 'join %1 %2', t('Hello '), t('world')),
  def('Maths', 'value', 'letter', 'letter %1 of %2', n(1), t('world')),
  def('Maths', 'value', 'length', 'length of %1', t('world')),
  def('Maths', 'value', 'round', 'round %1', n(2.6)),
  def('Maths', 'yesno', 'and', '%1 and %2', yes, yes),
  def('Maths', 'yesno', 'or', '%1 or %2', yes, yes),
  def('Maths', 'yesno', 'not', 'not %1', yes),
  def('Maths', 'yesno', 'more', '%1 > %2', n(5), n(50)),
  def('Maths', 'yesno', 'less', '%1 < %2', n(5), n(50)),
  def('Maths', 'yesno', 'equals', '%1 = %2', n(5), n(50)),
  def('Maths', 'value', 'mod', '%1 mod %2', n(10), n(3)),
  def('Maths', 'value', 'add', '%1 + %2', n(1), n(1)),
  def('Maths', 'value', 'minus', '%1 - %2', n(5), n(1)),
  def('Maths', 'value', 'times', '%1 * %2', n(2), n(5)),
  def('Maths', 'value', 'divide', '%1 / %2', n(10), n(2)),

  def('Pen', 'stack', 'erase', 'erase all'),
  def('Pen', 'stack', 'pendown', 'pen down'),
  def('Pen', 'stack', 'penup', 'pen up'),
  def('Pen', 'stack', 'pencolor', 'set pen color to %1', pick(COLORS, 'blue')),
  def('Pen', 'stack', 'pennext', 'change pen color by %1', n(10)),
  def('Pen', 'stack', 'pensize', 'set pen size to %1', n(4)),
  def('Pen', 'stack', 'stamp', 'stamp'),

  def('My blocks', 'hat', 'define', 'define %1', pick('$mine', 'jump')),
  def('My blocks', 'stack', 'do', 'do %1', pick('$mine', 'jump')),

  // The most general shapes come last.
  def('Numbers', 'stack', 'set', 'set %1 to %2', pick('$names', 'score'), t('0')),
  def('Numbers', 'stack', 'change', 'change %1 by %2', pick('$names', 'score'), n(1)),
  def('Numbers', 'value', 'var', '%1', pick('$names', 'score')),
];
/** A line nobody understands. It is kept and shown, and does nothing. */
export const NOTE: BlockDef = def('Control', 'stack', 'note', '%1', t(''));
const BY_OP = new Map([...BLOCKS, NOTE].map((one) => [one.op, one]));
export const defOf = (op: string): BlockDef => BY_OP.get(op) ?? NOTE;
export const NUMERIC = /^-?(\d+\.?\d*|\.\d+)$/;

// ---- From blocks to words ----

const safe = (words: string) => words.replace(/[[\]\n\r]/g, '');
function showValue(value: Value | undefined, slot: Slot): string {
  if (slot.kind === 'b') return typeof value === 'object' ? `<${lineOf(value)}>` : '<>';
  if (typeof value === 'object') return defOf(value.op).shape === 'yesno' ? `<${lineOf(value)}>` : `(${lineOf(value)})`;
  const words = safe(value ?? '');
  return NUMERIC.test(words) || (slot.kind === 'n' && !words) ? `(${words})` : `[${words}]`;
}
/** One block as a line of words, with nothing it holds. */
export function lineOf(block: Block): string {
  if (block.op === 'note') return String(block.a[0] ?? '');
  // The name of a number stands by itself: (score).
  if (block.op === 'var') return safe(String(block.a[0] ?? ''));
  const one = defOf(block.op);
  const text = block.op === 'ifelse' ? 'if %1 then' : one.text;
  return text.replace(/%(\d)/g, (_, at) => showValue(block.a[Number(at) - 1], one.slots[Number(at) - 1]));
}
function linesOf(blocks: Block[], depth: number): string[] {
  const pad = '  '.repeat(depth);
  return blocks.flatMap((block) => [pad + lineOf(block), ...linesOf(block.inside ?? [], depth + 1), ...(block.op === 'ifelse' ? [`${pad}else`, ...linesOf(block.otherwise ?? [], depth + 1)] : [])]);
}
const APART = '// not joined yet';
const PLAIN: Pick<Sprite, 'name' | 'look' | 'x' | 'y' | 'size'> = { name: 'Robot', look: 'robot', x: 0, y: 0, size: 100 };
export const isHat = (block: Block | undefined) => !!block && defOf(block.op).shape === 'hat';

export function writeProject(project: Project): string {
  const only = project.sprites.length === 1 && project.backdrop === 'Plain' && (Object.keys(PLAIN) as Array<keyof typeof PLAIN>).every((key) => project.sprites[0][key] === PLAIN[key]);
  const parts = project.sprites.map((sprite) => {
    const scripts = sprite.scripts.filter((script) => script.length).map((script) => [...(isHat(script[0]) ? [] : [APART]), ...linesOf(script, 0)].join('\n'));
    return [...(only ? [] : [`sprite [${safe(sprite.name)}] look [${sprite.look}] at x: (${sprite.x}) y: (${sprite.y}) size (${sprite.size})`]), scripts.join('\n\n')].join('\n');
  });
  return `${project.backdrop === 'Plain' ? '' : `backdrop [${project.backdrop}]\n\n`}${parts.join('\n\n')}`;
}

// ---- From words to blocks ----

const OPENS: Record<string, string> = { '(': ')', '[': ']', '<': '>' };
/** The bracket that begins at `from`, whole, or null. */
function bracket(text: string, from: number): string | null {
  const open = text[from], close = OPENS[open];
  if (!close || (open === '<' && /[\s=]/.test(text[from + 1] ?? ' '))) return null;
  for (let at = from + 1; at < text.length; at += 1) {
    if (text[at] === close && !(close === '>' && /\s/.test(text[at - 1]))) return text.slice(from, at + 1);
    // Inside [ ] are only words.
    if (open !== '[' && OPENS[text[at]]) { const inner = bracket(text, at); if (inner) at += inner.length - 1; }
  }
  return null;
}
type Names = Set<string>;

/** What each slot of `one` holds in this line, or null when the line is another block. */
function fit(one: BlockDef, line: string): string[] | null {
  const parts = one.text.split(/%(\d)/);
  const found: string[] = [];
  let at = 0;
  const skip = () => { while (line[at] === ' ') at += 1; };
  for (let i = 0; i < parts.length; i += 1) {
    if (i % 2 === 0) {
      const words = parts[i].trim();
      if (!words) continue;
      skip();
      if (line.slice(at, at + words.length).toLowerCase() !== words.toLowerCase()) return null;
      at += words.length;
      if (/\w$/.test(words) && /\w/.test(line[at] ?? '')) return null;
      continue;
    }
    skip();
    const whole = bracket(line, at);
    const after = (parts[i + 1] ?? '').trim();
    const rest = whole ? line.slice(at + whole.length).trim().toLowerCase() : '';
    if (whole && (after ? rest.startsWith(after.toLowerCase()) : i + 2 < parts.length || !rest)) { found.push(whole); at += whole.length; continue; }
    // Written by hand, with no brackets: up to the next words of the block.
    let end = line.length;
    if (after) { end = line.toLowerCase().indexOf(` ${after.toLowerCase()}`, at); if (end < 0) return null; }
    else if (i + 2 < parts.length) { end = line.indexOf(' ', at); if (end < 0) return null; }
    const said = line.slice(at, end).trim();
    if (!said) return null;
    found.push(said);
    at = end;
  }
  return line.slice(at).trim() ? null : found;
}
/** A block of words only is tried before one with a space to fill: "go to front" is not a place. */
const TO_READ = [...BLOCKS].sort((a, b) => Number(a.slots.length > 0) - Number(b.slots.length > 0));
const read = (line: string, shapes: Shape[], names: Names): Block | null => {
  for (const one of TO_READ) {
    if (!shapes.includes(one.shape) || one.op === 'var') continue;
    const held = fit(one, line);
    if (!held) continue;
    const comparing = one.group === 'Maths';
    return { op: one.op, a: held.map((raw, i) => valueOf(raw, one.slots[i], names, comparing)) };
  }
  return null;
};
const known = (words: string, names: Names) => [...names].find((name) => name.toLowerCase() === words.toLowerCase());
const EASY = /^(join|pick random|answer$|letter|length of)\b/i;

function valueOf(raw: string, slot: Slot, names: Names, comparing: boolean): Value {
  const whole = bracket(raw, 0) === raw;
  const inner = whole ? raw.slice(1, -1) : raw.replace(/^(["'“])(.*)(["'”])$/, '$2');
  const said = inner.trim();
  if (slot.kind === 'pick') return said || slot.first;
  if (slot.kind === 'b') return said ? read(said, ['yesno'], names) ?? { op: 'note', a: [said] } : '';
  if (raw[0] === '<' && whole) return read(said, ['yesno'], names) ?? said;
  if (NUMERIC.test(said)) return said;
  const quoted = !whole && inner !== raw;
  const name = known(said, names);
  if (raw[0] === '[' && whole) {
    if (comparing && name) return { op: 'var', a: [name] };
    if (/^answer$/i.test(said) || /^join\s+\S+\s+\(?\w+\)?$/i.test(said)) return spaced(read(said, ['value'], names)) ?? inner;
    return inner;
  }
  if (quoted) return inner;
  if (name) return { op: 'var', a: [name] };
  if (whole || slot.kind === 'n' || comparing || EASY.test(said)) { const found = read(said, ['value'], names); if (found) return whole && raw[0] === '(' && /[[(]/.test(said) ? found : spaced(found)!; }
  return inner;
}
/** Older work wrote "join Hello answer" and meant a space between. */
const spaced = (block: Block | null): Block | null => (block?.op === 'join' && typeof block.a[0] === 'string' && !/\s$/.test(block.a[0]) ? { ...block, a: [`${block.a[0]} `, block.a[1]] } : block);

/** The same block has been written in many ways in lessons and older work. */
const plain = (line: string): string => line.replace(/^[•\-*]\s+/, '').replace(/🚩|⚑/g, 'green flag').replace(/\s+v\]/g, ']')
  .replace(/^when (?:the )?(?:green )?flag (?:is )?(?:clicked|pressed)$/i, 'when green flag clicked')
  .replace(/^turn (?:↻|⟳|clockwise|cw) ?/i, 'turn right ').replace(/^turn (?:↺|⟲|anti-?clockwise|counter-?clockwise|ccw) ?/i, 'turn left ')
  .replace(/^turn (?=[(\d-])/i, 'turn right ').replace(/^(turn (?:right|left) [^ ]+)$/i, '$1 degrees').replace(/^(move \S+)( step)?$/i, '$1 steps')
  .replace(/\b(for|wait) (\S+|\(.*\)) secs?(?:onds?)?$/i, '$1 $2 seconds').replace(/^(wait \S+)$/i, '$1 seconds').replace(/^(glide \S+) seconds?/i, '$1 secs')
  .replace(/^(repeat (?!until)\S+) times$/i, '$1').replace(/^(if (?!on edge).*?)(?: then)?:?$/i, '$1 then').replace(/^if on edge,? bounce$/i, 'if on edge, bounce')
  .replace(/^(set size to [^ %]+)%?$/i, '$1 %').replace(/^(set|change) (.*)\bcolour\b/i, '$1 $2color').replace(/^switch costume to \[?[a-z][^\]]*\]?$/i, 'next costume');

const SPRITE = /^sprite \[([^\]]*)\](?: look \[([^\]]*)\])?(?: at x: \((-?[\d.]+)\) y: \((-?[\d.]+)\))?(?: size \(([\d.]+)\))?/i;

export function readProject(code: string): Project {
  const lines = code.replace(/\r/g, '').split('\n').map((line) => ({ depth: Math.floor(/^\s*/.exec(line)![0].replace(/\t/g, '  ').length / 2), words: plain(line.trim()) })).filter((line) => line.words);
  const names: Names = new Set();
  for (const { words } of lines) { const set = /^(?:set|change) (.+?) (?:to|by) /i.exec(words); if (set && !/^\[?(x|y|size|rotation style|tempo|pen .*|.* effect)\]?$/i.test(set[1])) names.add(set[1].replace(/^\[(.*)\]$/, '$1').trim()); }

  const project: Project = { backdrop: 'Plain', sprites: [] };
  let sprite: Sprite | null = null, script: Array<{ depth: number; words: string }> = [];
  const finish = () => { if (script.length) { (sprite ??= addSprite()).scripts.push(nest(script, names)); } script = []; };
  const addSprite = (): Sprite => { const next: Sprite = { ...PLAIN, scripts: [] }; project.sprites.push(next); return next; };
  for (const line of lines) {
    const scene = /^backdrop \[([^\]]*)\]$/i.exec(line.words), who = SPRITE.exec(line.words);
    if (scene) { project.backdrop = BACKDROPS.find((one) => one.toLowerCase() === scene[1].toLowerCase()) ?? 'Plain'; continue; }
    if (who) { finish(); sprite = addSprite(); Object.assign(sprite, { name: who[1] || 'Sprite', look: who[2] || 'robot', x: Number(who[3] ?? 0), y: Number(who[4] ?? 0), size: Number(who[5] ?? 100) }); continue; }
    if (line.words.startsWith('//')) { if (line.words === APART) finish(); continue; }
    if (/^(when|define)\b/i.test(line.words)) finish();
    script.push(line);
  }
  finish();
  if (!project.sprites.length) addSprite();
  // "jump" by itself means: do the block called jump.
  const mine = new Set(project.sprites.flatMap((one) => one.scripts.flatMap((each) => (each[0]?.op === 'define' ? [String(each[0].a[0]).toLowerCase()] : []))));
  const fix = (blocks: Block[]) => { for (const block of blocks) { if (block.op === 'note' && mine.has(String(block.a[0]).toLowerCase())) { block.op = 'do'; } fix(block.inside ?? []); fix(block.otherwise ?? []); } };
  if (mine.size) for (const one of project.sprites) one.scripts.forEach(fix);
  return project;
}

function nest(lines: Array<{ depth: number; words: string }>, names: Names): Block[] {
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const { depth, words } = lines[i];
    if (/^end$/i.test(words)) continue;
    const isElse = /^else$/i.test(words);
    const block = isElse ? null : read(words, ['hat', 'holds', 'stack', 'last'], names) ?? { op: 'note', a: [words] };
    let inside: Block[] | undefined;
    if (isElse || (block && defOf(block.op).shape === 'holds')) {
      let end = i + 1;
      // Some lists have no spaces at the front. Then the loop holds what follows, up to "end".
      const flat = lines[end] && lines[end].depth <= depth && !/^else$/i.test(lines[end].words) && lines.slice(end).some((one) => /^end$/i.test(one.words) && one.depth === depth);
      while (end < lines.length && (flat ? !/^(end|else)$/i.test(lines[end].words) : lines[end].depth > depth)) end += 1;
      inside = nest(lines.slice(i + 1, end), names);
      i = end - 1;
    }
    const last = blocks[blocks.length - 1];
    if (isElse) { if (last?.op === 'if') { last.op = 'ifelse'; last.otherwise = inside; } else blocks.push(...(inside ?? [])); } else blocks.push(inside ? { ...block!, inside } : block!);
  }
  return blocks;
}

/** Names the project already uses, for the lists inside blocks. */
export function namesIn(project: Project): { names: string[]; messages: string[]; mine: string[]; sprites: string[] } {
  const found = { names: new Set<string>(), messages: new Set<string>(), mine: new Set<string>() };
  const look = (value: Value) => {
    if (typeof value === 'string') return;
    const name = typeof value.a[0] === 'string' ? value.a[0] : '';
    if (name && ['set', 'change', 'var'].includes(value.op)) found.names.add(name);
    if (name && ['send', 'sendwait', 'receive'].includes(value.op)) found.messages.add(name);
    if (name && ['define', 'do'].includes(value.op)) found.mine.add(name);
    value.a.forEach(look); value.inside?.forEach(look); value.otherwise?.forEach(look);
  };
  for (const sprite of project.sprites) for (const script of sprite.scripts) script.forEach(look);
  return { names: [...found.names], messages: [...found.messages], mine: [...found.mine], sprites: project.sprites.map((one) => one.name) };
}
/** True when any block in the project passes the test. */
export const anyBlock = (project: Project, test: (block: Block) => boolean): boolean => {
  const look = (value: Value): boolean => typeof value !== 'string' && (test(value) || value.a.some(look) || !!value.inside?.some(look) || !!value.otherwise?.some(look));
  return project.sprites.some((sprite) => sprite.scripts.some((script) => script.some(look)));
};
