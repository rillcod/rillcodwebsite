/**
 * Runs a Scratch project live, thirty pictures a second, the way Scratch does: many scripts at once,
 * loops that really go on, keys, the mouse, messages, clones, the pen and sounds. It draws nothing
 * itself; the stage asks it for the next picture and shows what it finds.
 */
import { whyBlock } from './why';
import { isHat, lineOf, type Block, type Project, type Script, type Sprite, type Value } from './blocks';

export const WIDE = 480, HIGH = 360, FRAME = 1000 / 30;
/** How long a block stands still while it is explained. */
export const SLOW = 1400;
const MOST_CLONES = 200, MOST_LINES = 6000, MOST_STAMPS = 300, DEEP = 60;

export type Live = {
  id: number; name: string; look: string; x: number; y: number; dir: number; size: number; shown: boolean; costume: number;
  color: number; ghost: number; turning: 'left-right' | 'all around' | "don't rotate"; say: { words: string; think: boolean } | null;
  pen: boolean; penColor: string; penSize: number; clone: boolean; scripts: Script[]; gone: boolean;
};
export type PenLine = { x1: number; y1: number; x2: number; y2: number; color: string; size: number };
export type Doing = { who: string; line: string; why: string };
export type Stamp = Pick<Live, 'look' | 'x' | 'y' | 'dir' | 'size' | 'costume' | 'color' | 'turning'>;
type Thread = { who: Live; script: Script; go: Generator<number | void, boolean>; until: number; done: boolean };
export type Ears = { sound?: (name: string) => number; note?: (note: number, seconds: number) => void; hush?: () => void; random?: () => number; /** How far from its middle a look reaches. */ reach?: (look: string) => number };

const PEN: Record<string, string> = { red: '#e11d48', orange: '#f97316', yellow: '#eab308', green: '#16a34a', blue: '#2563eb', purple: '#9333ea', pink: '#ec4899', brown: '#92400e', black: '#111827', white: '#ffffff' };
const numberOf = (value: unknown): number => { const found = typeof value === 'boolean' ? Number(value) : Number(String(value).trim() || 0); return Number.isFinite(found) ? found : 0; };
/** 0.30000000000000004 is not something to show a child. */
export const shown = (value: unknown): string => (typeof value === 'number' ? String(Math.round(value * 100) / 100) : String(value));

export class ScratchRun {
  sprites: Live[] = [];
  vars = new Map<string, string | number>();
  backdrop: string;
  lines: PenLine[] = [];
  stamps: Stamp[] = [];
  asking: { words: string; who: Live } | null = null;
  keys = new Set<string>();
  mouse = { x: 0, y: 0, down: false };
  clock = 0;
  /** One block at a time, slowly, so a learner can follow it. */
  slow = false;
  /** Stands still before each block until `forward()` is pressed. */
  held = false;
  /** What each character is doing now and why, while it goes slowly. The newest is first. */
  doing: Doing[] = [];
  private pressed = 0;
  forward() { this.pressed += 1; }
  /** The blocks being done now, by their place in the editor, and when they began. */
  active = new Map<string, number>();
  private threads: Thread[] = [];
  private answer = '';
  private began = 0;
  private tempo = 120;
  private next = 1;

  constructor(private project: Project, private ears: Ears = {}) { this.backdrop = project.backdrop; this.place(); }

  get running() { return this.threads.length > 0; }

  /** Every sprite back where it starts. */
  private place() {
    this.sprites = this.project.sprites.map((one) => this.fresh(one));
    this.backdrop = this.project.backdrop;
    this.lines = []; this.stamps = []; this.asking = null; this.active.clear(); this.doing = []; this.answer = ''; this.tempo = 120;
  }
  private fresh(one: Sprite): Live {
    return { id: this.next++, name: one.name, look: one.look, x: one.x, y: one.y, dir: 90, size: one.size, shown: true, costume: 1, color: 0, ghost: 0, turning: 'all around', say: null, pen: false, penColor: PEN.blue, penSize: 3, clone: false, scripts: one.scripts, gone: false };
  }

  /** The green flag. */
  flag() {
    this.stop(); this.place(); this.vars.clear(); this.began = this.clock;
    const names = new Set<string>();
    const look = (value: Value) => { if (typeof value === 'string') return; if (['set', 'change', 'var'].includes(value.op)) names.add(String(value.a[0])); value.a.forEach(look); value.inside?.forEach(look); value.otherwise?.forEach(look); };
    for (const sprite of this.sprites) for (const script of sprite.scripts) script.forEach(look);
    for (const name of names) this.vars.set(name, 0);
    this.fire('flag');
    // Loose blocks with no "when" anywhere still do something when the flag is pressed.
    if (!this.sprites.some((sprite) => sprite.scripts.some((script) => isHat(script[0])))) for (const sprite of this.sprites) if (sprite.scripts[0]) this.begin(sprite, sprite.scripts[0]);
  }
  stop() {
    this.threads = []; this.asking = null; this.active.clear(); this.keys.clear();
    this.sprites = this.sprites.filter((one) => !one.clone);
    for (const one of this.sprites) one.say = null;
    this.ears.hush?.();
  }
  press(key: string) { this.keys.add(key); this.fire('key', (words) => words === key || words === 'any', false); }
  release(key: string) { this.keys.delete(key); }
  click(id: number) { const who = this.sprites.find((one) => one.id === id); if (who) this.fire('clicked', undefined, true, who); }
  /** One stack, pressed in the editor. */
  runStack(sprite: number, script: Script) { const who = this.sprites[sprite]; if (who) this.begin(who, script); }
  reply(words: string) { this.answer = words; if (this.asking) this.asking.who.say = null; this.asking = null; }

  private fire(op: string, test?: (words: string) => boolean, again = true, only?: Live): Thread[] {
    const begun: Thread[] = [];
    for (const who of only ? [only] : [...this.sprites]) for (const script of who.scripts) {
      if (script[0]?.op !== op || (test && !test(String(script[0].a[0])))) continue;
      if (!again && this.threads.some((one) => one.who === who && one.script === script && !one.done)) continue;
      begun.push(this.begin(who, script));
    }
    return begun;
  }
  private begin(who: Live, script: Script): Thread {
    for (const old of this.threads) if (old.who === who && old.script === script) old.done = true;
    const thread: Thread = { who, script, go: this.doAll(isHat(script[0]) ? script.slice(1) : script, who, 0), until: 0, done: false };
    this.threads.push(thread);
    return thread;
  }

  /** One picture later. */
  tick(ms = FRAME) {
    this.clock += ms;
    for (const thread of [...this.threads]) {
      if (thread.done || thread.who.gone || thread.until > this.clock) continue;
      const { value, done } = thread.go.next();
      if (done) thread.done = true;
      else if (typeof value === 'number') thread.until = this.clock + value;
    }
    this.threads = this.threads.filter((one) => !one.done && !one.who.gone);
    this.sprites = this.sprites.filter((one) => !one.gone);
    for (const [id, at] of this.active) if (this.clock - at > (this.slow ? 700 : 180)) this.active.delete(id);
  }

  // ---- What blocks say ----

  private value(value: Value | undefined, who: Live): string | number | boolean {
    if (value === undefined) return '';
    if (typeof value === 'string') return value;
    const { op, a } = value;
    const num = (i: number) => numberOf(this.value(a[i], who)), word = (i: number) => shown(this.value(a[i], who));
    switch (op) {
      case 'var': { const held = this.vars.get(String(a[0])); return held ?? 0; }
      case 'xpos': return who.x; case 'ypos': return who.y; case 'dir': return who.dir; case 'size': return who.size; case 'costumeno': return who.costume;
      case 'answer': return this.answer; case 'mousex': return Math.round(this.mouse.x); case 'mousey': return Math.round(this.mouse.y);
      case 'timer': return Math.round((this.clock - this.began) / 100) / 10;
      case 'distance': { const to = this.spot(String(a[0]), who); return to ? Math.round(Math.hypot(to.x - who.x, to.y - who.y)) : 10000; }
      case 'random': { const [low, high] = [num(0), num(1)].sort((p, q) => p - q), dice = (this.ears.random ?? Math.random)(); return Number.isInteger(low) && Number.isInteger(high) ? low + Math.floor(dice * (high - low + 1)) : low + dice * (high - low); }
      case 'join': return word(0) + word(1); case 'letter': return [...word(1)][num(0) - 1] ?? ''; case 'length': return [...word(0)].length; case 'round': return Math.round(num(0));
      case 'add': return num(0) + num(1); case 'minus': return num(0) - num(1); case 'times': return num(0) * num(1);
      case 'divide': return num(1) ? num(0) / num(1) : 0; case 'mod': return num(1) ? ((num(0) % num(1)) + num(1)) % num(1) : 0;
      case 'and': return this.yes(a[0], who) && this.yes(a[1], who); case 'or': return this.yes(a[0], who) || this.yes(a[1], who); case 'not': return !this.yes(a[0], who);
      case 'more': case 'less': case 'equals': {
        const [p, q] = [word(0), word(1)], both = p.trim() !== '' && q.trim() !== '' && Number.isFinite(Number(p)) && Number.isFinite(Number(q));
        const by = both ? Number(p) - Number(q) : p.toLowerCase().localeCompare(q.toLowerCase());
        return op === 'more' ? by > 0 : op === 'less' ? by < 0 : by === 0;
      }
      case 'touching': return this.touches(String(a[0]), who);
      case 'keydown': return a[0] === 'any' ? this.keys.size > 0 : this.keys.has(String(a[0]));
      case 'mousedown': return this.mouse.down;
      default: return '';
    }
  }
  private yes(value: Value | undefined, who: Live): boolean { const found = this.value(value, who); return found === true || found === 'true'; }
  private reach(who: Live) { return ((this.ears.reach?.(who.look) ?? 26) * who.size) / 100; }
  private touches(what: string, who: Live): boolean {
    if (!who.shown) return false;
    const mine = this.reach(who);
    if (what === 'edge') return Math.abs(who.x) + mine >= WIDE / 2 || Math.abs(who.y) + mine >= HIGH / 2;
    if (what === 'mouse pointer') return Math.hypot(this.mouse.x - who.x, this.mouse.y - who.y) <= mine;
    return this.sprites.some((one) => one !== who && one.name === what && one.shown && !one.gone && Math.hypot(one.x - who.x, one.y - who.y) <= (mine + this.reach(one)) * 0.9);
  }
  private spot(name: string, who: Live): { x: number; y: number } | null {
    const dice = this.ears.random ?? Math.random;
    if (name === 'random position') return { x: Math.round(dice() * 440 - 220), y: Math.round(dice() * 320 - 160) };
    if (name === 'mouse pointer') return { x: Math.round(this.mouse.x), y: Math.round(this.mouse.y) };
    return this.sprites.find((one) => one.name === name && one !== who) ?? null;
  }

  // ---- What blocks do ----

  private to(who: Live, x: number, y: number) {
    const [nx, ny] = [Math.max(-260, Math.min(260, x)), Math.max(-200, Math.min(200, y))].map((n) => Math.round(n * 100) / 100);
    if (who.pen && (nx !== who.x || ny !== who.y) && this.lines.length < MOST_LINES) this.lines.push({ x1: who.x, y1: who.y, x2: nx, y2: ny, color: who.penColor, size: who.penSize });
    who.x = nx; who.y = ny;
  }
  private point(who: Live, dir: number) { who.dir = ((((Math.round(dir * 100) / 100 + 179) % 360) + 360) % 360) - 179; }

  /** Returns true when the script must stop here. */
  private *doAll(blocks: Block[], who: Live, deep: number): Generator<number | void, boolean> {
    for (const block of blocks) {
      if (who.gone) return true;
      if (block.id) this.active.set(block.id, this.clock);
      if (this.slow) {
        const know = { value: (value: Value | undefined) => this.value(value, who), yes: (value: Value | undefined) => this.yes(value, who), vars: this.vars, x: who.x, y: who.y, dir: who.dir, costume: who.costume, pen: who.pen };
        this.doing = [{ who: who.name, line: lineOf(block), why: whyBlock(block, know) }, ...this.doing.filter((one) => one.who !== who.name)].slice(0, 3);
        const seen = this.pressed, began = this.clock;
        // Long enough to read; a press goes on at once.
        while (this.slow && this.pressed === seen && (this.held || this.clock - began < SLOW)) { if (block.id) this.active.set(block.id, this.clock); yield; }
      }
      if (yield* this.doOne(block, who, deep)) return true;
    }
    return false;
  }
  private *glide(who: Live, seconds: number, x: number, y: number): Generator<number | void, void> {
    const from = { x: who.x, y: who.y }, start = this.clock, long = Math.max(0, seconds * 1000);
    while (this.clock - start < long) { const part = (this.clock - start) / long; this.to(who, from.x + (x - from.x) * part, from.y + (y - from.y) * part); yield; }
    this.to(who, x, y);
  }
  private *doOne(block: Block, who: Live, deep: number): Generator<number | void, boolean> {
    const { op, a } = block;
    const num = (i: number) => numberOf(this.value(a[i], who)), word = (i: number) => shown(this.value(a[i], who)), name = String(a[0] ?? '');
    const wait = (seconds: number) => Math.max(0, seconds * 1000);
    switch (op) {
      case 'move': { const turn = ((90 - who.dir) * Math.PI) / 180, far = num(0); this.to(who, who.x + far * Math.cos(turn), who.y + far * Math.sin(turn)); break; }
      case 'right': this.point(who, who.dir + num(0)); break;
      case 'left': this.point(who, who.dir - num(0)); break;
      case 'goto': this.to(who, num(0), num(1)); break;
      case 'goplace': { const spot = this.spot(name, who); if (spot) this.to(who, spot.x, spot.y); break; }
      case 'glide': yield* this.glide(who, num(0), num(1), num(2)); break;
      case 'glideplace': { const spot = this.spot(String(a[1]), who); if (spot) yield* this.glide(who, num(0), spot.x, spot.y); break; }
      case 'point': this.point(who, num(0)); break;
      case 'towards': { const spot = this.spot(name, who); if (spot) this.point(who, 90 - (Math.atan2(spot.y - who.y, spot.x - who.x) * 180) / Math.PI); break; }
      case 'changex': this.to(who, who.x + num(0), who.y); break;
      case 'setx': this.to(who, num(0), who.y); break;
      case 'changey': this.to(who, who.x, who.y + num(0)); break;
      case 'sety': this.to(who, who.x, num(0)); break;
      case 'bounce': {
        const far = this.reach(who), [right, top] = [WIDE / 2 - far, HIGH / 2 - far];
        const across = Math.abs(who.x) > right, up = Math.abs(who.y) > top;
        if (across && Math.sign(who.x) === Math.sign(Math.sin((who.dir * Math.PI) / 180))) this.point(who, -who.dir);
        if (up && Math.sign(who.y) === Math.sign(Math.cos((who.dir * Math.PI) / 180))) this.point(who, 180 - who.dir);
        if (across || up) this.to(who, Math.max(-right, Math.min(right, who.x)), Math.max(-top, Math.min(top, who.y)));
        break;
      }
      case 'rotation': who.turning = name as Live['turning']; break;
      case 'say': case 'think': who.say = word(0) ? { words: word(0), think: op === 'think' } : null; break;
      case 'sayfor': case 'thinkfor': { const said = { words: word(0), think: op === 'thinkfor' }; who.say = said; yield wait(num(1)); if (who.say === said) who.say = null; break; }
      case 'next': who.costume += 1; break;
      case 'costume': who.costume = Math.max(1, Math.round(num(0))); break;
      case 'backdrop': this.backdrop = name; break;
      case 'changesize': who.size = Math.max(5, Math.min(500, who.size + num(0))); break;
      case 'setsize': who.size = Math.max(5, Math.min(500, num(0))); break;
      case 'changeeffect': if (name === 'ghost') who.ghost = Math.max(0, Math.min(100, who.ghost + num(1))); else who.color = (who.color + num(1)) % 200; break;
      case 'seteffect': if (name === 'ghost') who.ghost = Math.max(0, Math.min(100, num(1))); else who.color = num(1) % 200; break;
      case 'cleareffects': who.color = 0; who.ghost = 0; break;
      case 'show': who.shown = true; break;
      case 'hide': who.shown = false; break;
      case 'front': this.sprites = [...this.sprites.filter((one) => one !== who), who]; break;
      case 'play': this.ears.sound?.(name); break;
      case 'playuntil': yield wait(this.ears.sound?.(name) ?? 0.4); break;
      case 'tone': { const long = (num(1) * 60) / this.tempo; this.ears.note?.(num(0), long); yield wait(long); break; }
      case 'tempo': this.tempo = Math.max(20, Math.min(500, num(0))); break;
      case 'quiet': this.ears.hush?.(); break;
      case 'send': this.fire('receive', (words) => words === name); break;
      case 'sendwait': { const begun = this.fire('receive', (words) => words === name); do { yield; } while (begun.some((one) => !one.done && !one.who.gone)); break; }
      case 'wait': yield wait(num(0)); break;
      case 'waituntil': while (!this.yes(a[0], who)) yield; break;
      case 'repeat': for (let left = Math.round(num(0)); left > 0; left -= 1) { if (yield* this.doAll(block.inside ?? [], who, deep)) return true; yield; } break;
      case 'until': while (!this.yes(a[0], who)) { if (yield* this.doAll(block.inside ?? [], who, deep)) return true; yield; } break;
      case 'forever': for (;;) { if (yield* this.doAll(block.inside ?? [], who, deep)) return true; yield; }
      case 'if': if (this.yes(a[0], who)) return yield* this.doAll(block.inside ?? [], who, deep); break;
      case 'ifelse': return yield* this.doAll((this.yes(a[0], who) ? block.inside : block.otherwise) ?? [], who, deep);
      case 'stopothers': for (const one of this.threads) if (one.who === who && !one.script.some((each) => holds(each, block))) one.done = true; break;
      case 'stop': if (name === 'all') this.stop(); return true;
      case 'clone': if (this.sprites.filter((one) => one.clone).length < MOST_CLONES) { const copy: Live = { ...who, id: this.next++, clone: true, say: null }; this.sprites.splice(this.sprites.indexOf(who), 0, copy); this.fire('cloned', undefined, true, copy); } break;
      case 'unclone': if (who.clone) { who.gone = true; return true; } break;
      case 'ask': { while (this.asking) yield; const asked = { words: word(0), who }; this.asking = asked; who.say = { words: asked.words, think: false }; while (this.asking === asked) yield; who.say = null; break; }
      case 'resettimer': this.began = this.clock; break;
      case 'set': { const said = this.value(a[1], who); this.vars.set(name, typeof said === 'boolean' ? String(said) : said); break; }
      case 'change': this.vars.set(name, Math.round((numberOf(this.vars.get(name) ?? 0) + num(1)) * 1e6) / 1e6); break;
      case 'erase': this.lines = []; this.stamps = []; break;
      case 'pendown': who.pen = true; if (this.lines.length < MOST_LINES) this.lines.push({ x1: who.x, y1: who.y, x2: who.x, y2: who.y, color: who.penColor, size: who.penSize }); break;
      case 'penup': who.pen = false; break;
      case 'pencolor': who.penColor = PEN[name] ?? name; break;
      case 'pennext': { const now = /^hsl\((\d+)/.exec(who.penColor); who.penColor = `hsl(${Math.round(((now ? Number(now[1]) : 220) + num(0) * 1.8 + 360) % 360)} 85% 48%)`; break; }
      case 'pensize': who.penSize = Math.max(1, Math.min(100, num(0))); break;
      case 'stamp': this.stamps = [...this.stamps, { look: who.look, x: who.x, y: who.y, dir: who.dir, size: who.size, costume: who.costume, color: who.color, turning: who.turning }].slice(-MOST_STAMPS); break;
      case 'do': {
        const made = who.scripts.find((script) => script[0]?.op === 'define' && script[0].a[0] === name);
        if (!made) break;
        // A block that does itself again waits for the next picture, so it can never freeze the page.
        if (deep >= DEEP) return true;
        if (deep) yield;
        yield* this.doAll(made.slice(1), who, deep + 1);
        break;
      }
      default: break;
    }
    return false;
  }
}
const holds = (block: Block, wanted: Block): boolean => block === wanted || !!block.inside?.some((one) => holds(one, wanted)) || !!block.otherwise?.some((one) => holds(one, wanted));

/** Runs a project with nobody watching, to see how it ends. */
export function runFor(project: Project, seconds: number, ears: Ears = {}, meanwhile?: (run: ScratchRun, at: number) => void): ScratchRun {
  const run = new ScratchRun(project, ears);
  run.flag();
  for (let at = 0; at < seconds * 30; at += 1) { meanwhile?.(run, at); run.tick(); }
  return run;
}
