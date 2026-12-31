import type { PyRun } from './python-runner';

/**
 * Runs a learner's JavaScript away from the page. When it asks something it is run again with one more
 * answer, as Python is, and it remembers every line that ran for "Step by step".
 * The words below run inside the worker; `rillcodRun` is kept whole so a test can run it too.
 */
export const JS_RUN = `
async function rillcodRun({ source, answers, seed, names }, still) {
  const later = self.setTimeout.bind(self), stopLater = self.clearTimeout.bind(self), waiting = new Set(), every = new Map();
  let out = '', left = [...answers], broke = null, turns = 0, count = 0, more = false, asks = null, error = null;
  const events = [];
  class Asks { constructor(words) { this.words = words; } }
  const repr = (value, deep = 0) => {
    if (typeof value === 'string') return "'" + value.replace(/'/g, "\\\\'") + "'";
    if (typeof value === 'function') return 'steps';
    if (Array.isArray(value)) return deep > 2 ? '[…]' : '[' + value.map((one) => repr(one, deep + 1)).join(', ') + ']';
    if (value && typeof value === 'object') { if (deep > 2) return '{…}'; if (value instanceof Date || value instanceof Error) return String(value); return '{' + Object.entries(value).map(([key, one]) => "'" + key + "': " + repr(one, deep + 1)).join(', ') + '}'; }
    return String(value);
  };
  const cut = (words) => (words.length > 90 ? words.slice(0, 87) + '...' : words);
  const mark = (line, look) => {
    count += 1;
    if (count > 3000000) { const stop = new Error('endless'); stop.name = 'Endless'; throw stop; }
    if (events.length >= 300) { more = true; return -1; }
    const vars = [];
    for (const name of names) { try { const held = look(name); if (held !== undefined && typeof held !== 'function') vars.push([name, cut(repr(held))]); } catch { /* not made yet, or not seen from here */ } if (vars.length === 14) break; }
    events.push({ line, vars, out });
    return events.length - 1;
  };
  const kept = (at, answer) => { if (at >= 0) events[at].yes = !!answer; return answer; };
  // The same luck each time the program is run again for an answer.
  Math.random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const show = (...args) => { if (out.length > 40000) { const stop = new Error('endless'); stop.name = 'Endless'; throw stop; } out += args.map((one) => (typeof one === 'string' ? one : one && typeof one === 'object' ? JSON.stringify(one) : String(one))).join(' ') + '\\n'; };
  const ask = (words = '') => { if (!left.length) throw new Asks(String(words)); const said = left.shift(); out += String(words) + ' ' + said + '\\n'; return said; };
  const setTimeout = (job, ms, ...rest) => { const id = later(() => { try { job(...rest); } catch (wrong) { broke = broke || wrong; } waiting.delete(id); }, ms); waiting.add(id); return id; };
  const clearTimeout = (id) => { waiting.delete(id); stopLater(id); };
  const setInterval = (job, ms, ...rest) => { const name = 'every' + (turns += 1) + '-' + every.size; let round = 0; const go = () => { if (every.has(name)) every.set(name, setTimeout(() => { if ((round += 1) > 200) { const stop = new Error('endless'); stop.name = 'Endless'; throw stop; } job(...rest); go(); }, ms)); }; every.set(name, 0); go(); return name; };
  const clearInterval = (name) => { const id = every.get(name); every.delete(name); clearTimeout(id); };
  const console = { log: show, info: show, warn: show, error: show, table: show, clear: () => { out = ''; } };
  try {
    const Program = (async () => {}).constructor;
    const done = new Program('__s', '__y', 'console', 'alert', 'prompt', 'confirm', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', source)(mark, kept, console, show, ask, (words) => /^(y|yes|ok|true)$/i.test(ask(words + ' (yes or no)')), setTimeout, clearTimeout, setInterval, clearInterval);
    still();
    await done;
    while (waiting.size && !broke) await new Promise((next) => later(next, 20));
    if (broke) throw broke;
  } catch (wrong) {
    if (wrong instanceof Asks) asks = wrong.words;
    else error = { line: events.length ? events[events.length - 1].line || null : null, kind: String((wrong && wrong.name) || 'Error'), words: String((wrong && wrong.message) || wrong) };
  }
  const steps = events.map((one, i) => ({ line: one.line, vars: (events[i + 1] || one).vars, out: i + 1 < events.length ? events[i + 1].out : out, ...(one.yes !== undefined && { yes: one.yes }) })).filter((one) => one.line);
  return { out: out.replace(/\\n$/, ''), asks, error, steps, more };
}`;

const NEVER: PyRun = { out: '', asks: null, error: { line: null, kind: 'Endless', words: '' }, steps: [], more: false };

export async function runJavaScript(source: string, answers: string[], seed: number, timeoutMs = 4000): Promise<PyRun> {
  const { withMarkers } = await import('./js-steps');
  const marked = withMarkers(source);
  if ('broken' in marked) return { out: '', asks: null, error: { line: marked.broken, kind: 'SyntaxError', words: '' }, steps: [], more: false };
  return new Promise((resolve, reject) => {
    const body = `${JS_RUN}\nself.onmessage = ({ data }) => rillcodRun(data, () => self.postMessage({ still: true })).then((run) => self.postMessage({ run }));`;
    const link = URL.createObjectURL(new Blob([body], { type: 'application/javascript' })), worker = new Worker(link);
    const stop = () => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(link); };
    const endless = () => { stop(); resolve(NEVER); };
    let timer = setTimeout(endless, timeoutMs);
    worker.onmessage = ({ data }) => {
      // It is only waiting, for a timer it set itself.
      if (data.still) { clearTimeout(timer); timer = setTimeout(endless, 20_000); return; }
      stop(); resolve(data.run as PyRun);
    };
    worker.onerror = () => { stop(); reject(new Error('This code could not be run.')); };
    worker.postMessage({ source: marked.code, names: marked.names, answers, seed });
  });
}

/** What went wrong, for someone who has never seen an error before. */
export function plainJsError({ kind, words, line }: NonNullable<PyRun['error']>): string {
  const name = /^([\w$.]+) is not (defined|a function)/.exec(words)?.[1];
  const say = kind === 'Endless' ? 'This program never stops. Look at the loop. What will make it end?'
    : kind === 'SyntaxError' ? 'JavaScript cannot read this line. Look for a missing bracket, quote or comma here or on the line above.'
    : /is not defined/.test(words) ? `JavaScript does not know "${name}". Check the spelling. If it is words to show, put quotes round it.`
    : /Assignment to constant/.test(words) ? 'A box made with const cannot change. Make it with let.'
    : /is not a function/.test(words) ? `"${name ?? 'This'}" cannot be used with brackets like that. Check the spelling.`
    : /before initialization/.test(words) ? 'This box is used before it is made. Move the line that makes it higher up.'
    : /Cannot read prop/.test(words) ? 'It looked inside something that is empty. Check that the thing before the dot exists.'
    : `${kind}: ${words}`;
  return line ? `Line ${line}. ${say}` : say;
}
