/**
 * Runs a learner's Python in the browser, away from the page, so a loop that never ends cannot freeze it.
 * It also remembers every line that ran, what the program knew then, and what was on the screen,
 * so "Step by step" always shows the learner's own program and never a made-up picture.
 */
import type { RobotOrder } from './robot';

export type PyStep = { line: number; vars: Array<[string, string]>; out: string };
export type PyRun = {
  out: string;
  /** The program is waiting for an answer to this. Run it again with one more answer. */
  asks: string | null;
  error: { line: number | null; kind: string; words: string } | null;
  steps: PyStep[];
  /** It ran for longer than we show. */
  more: boolean;
  /** What the program told the robot to do, in the Robot part of the Playground. */
  robot?: RobotOrder[];
};

const HOME = 'https://cdn.jsdelivr.net/pyodide/v0.26.1/full/';

export const PYTHON_HELPER = String.raw`
import sys, json, random, time, types
class _Asks(BaseException): pass
class _Endless(BaseException): pass
class _Robot:
    def __init__(self): self._did = []
    def _add(self, what, by):
        if len(self._did) >= 1500: raise _Endless()
        self._did.append({'do': what, 'by': by})
    def forward(self, steps): self._add('move', float(steps))
    def backward(self, steps): self._add('move', -float(steps))
    def turnRight(self, degrees): self._add('turn', float(degrees))
    def turnLeft(self, degrees): self._add('turn', -float(degrees))
    def penDown(self): self._add('pen', True)
    def penUp(self): self._add('pen', False)
    def setColor(self, color): self._add('color', str(color))
def _rillcod_run(code, answers, seed):
    left, out, events = list(answers), [], []
    state = {'asks': None, 'count': 0, 'size': 0, 'more': False}
    class Screen:
        def write(self, words):
            words = str(words); out.append(words); state['size'] += len(words)
            if state['size'] > 20000: raise _Endless()
            return len(words)
        def flush(self): pass
    def ask(prompt=''):
        out.append(str(prompt))
        if not left:
            state['asks'] = str(prompt)
            raise _Asks()
        answer = str(left.pop(0)); out.append(answer + '\n')
        return answer
    skip = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)
    def known(frame):
        found = dict(frame.f_globals)
        if frame.f_locals is not frame.f_globals: found.update(frame.f_locals)
        seen = []
        for name, value in found.items():
            if name.startswith('_') or name == 'input' or isinstance(value, (_Robot,) + skip): continue
            try: words = repr(value)
            except Exception: words = '...'
            seen.append([name, words if len(words) <= 90 else words[:87] + '...'])
        return seen[:14]
    def watch(frame, event, arg):
        if frame.f_code.co_filename != '<lesson>' or (frame.f_code.co_name.startswith('<') and frame.f_code.co_name != '<module>'): return None
        if event == 'line':
            state['count'] += 1
            if state['count'] > 200000: raise _Endless()
            if len(events) < 300: events.append((frame.f_lineno, known(frame), ''.join(out)))
            else: state['more'] = True
        return watch
    world, robot = {'__name__': '__main__', 'input': ask}, _Robot()
    if 'robot.' in code: world['robot'] = robot
    random.seed(seed)
    error, before, sleep = None, (sys.stdout, sys.stderr), time.sleep
    time.sleep = lambda seconds: None
    sys.stdout = sys.stderr = Screen()
    try:
        program = compile(code, '<lesson>', 'exec')
        sys.settrace(watch)
        try: exec(program, world)
        finally: sys.settrace(None)
    except _Asks: pass
    except _Endless: error = {'line': events[-1][0] if events else None, 'kind': 'Endless', 'words': ''}
    except SystemExit: pass
    except SyntaxError as wrong: error = {'line': wrong.lineno, 'kind': type(wrong).__name__, 'words': str(wrong.msg)}
    except BaseException as wrong:
        at, trail = None, wrong.__traceback__
        while trail:
            if trail.tb_frame.f_code.co_filename == '<lesson>': at = trail.tb_lineno
            trail = trail.tb_next
        error = {'line': at, 'kind': type(wrong).__name__, 'words': str(wrong)}
    finally:
        sys.settrace(None); sys.stdout, sys.stderr = before; time.sleep = sleep
    class Last: f_globals = world; f_locals = world
    end = (0, known(Last), ''.join(out))
    # A line event comes just before the line runs, so what it did is in the next event.
    after = events[1:] + [end]
    steps = [{'line': at[0], 'vars': then[1], 'out': then[2]} for at, then in zip(events, after)]
    return json.dumps({'out': ''.join(out), 'asks': state['asks'], 'error': error, 'steps': steps, 'more': state['more'], 'robot': robot._did})
`;

const WORKER = `
let ready;
const load = async () => { importScripts('${HOME}pyodide.js'); const py = await loadPyodide({ indexURL: '${HOME}' }); py.runPython(${JSON.stringify(PYTHON_HELPER)}); return py; };
self.onmessage = async ({ data }) => {
  try {
    ready = ready || load();
    const py = await ready;
    await py.loadPackagesFromImports(data.code).catch(() => {});
    self.postMessage({ id: data.id, started: true });
    const answers = py.toPy(data.answers);
    self.postMessage({ id: data.id, result: JSON.parse(py.globals.get('_rillcod_run')(data.code, answers, data.seed)) });
  } catch (error) { ready = undefined; self.postMessage({ id: data.id, failed: String(error && error.message || error) }); }
};`;

export const NO_PYTHON = 'Python could not be loaded. Check the internet and press Run again.';
let worker: Worker | null = null;
let turn: Promise<unknown> = Promise.resolve();
let count = 0;

function once(code: string, answers: string[], seed: number): Promise<PyRun> {
  return new Promise((resolve, reject) => {
    worker ??= new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'application/javascript' })));
    const mine = worker, id = (count += 1);
    let timer = setTimeout(() => stop(NO_PYTHON), 90_000);
    const done = () => { clearTimeout(timer); mine.removeEventListener('message', hear); mine.removeEventListener('error', broke); };
    const stop = (words: string) => { done(); mine.terminate(); if (worker === mine) worker = null; reject(new Error(words)); };
    const broke = () => stop(NO_PYTHON);
    const hear = ({ data }: MessageEvent) => {
      if (data.id !== id) return;
      if (data.started) {
        clearTimeout(timer);
        timer = setTimeout(() => { done(); mine.terminate(); if (worker === mine) worker = null; resolve({ out: '', asks: null, error: { line: null, kind: 'Endless', words: '' }, steps: [], more: false }); }, 15_000);
      } else if (data.failed) stop(NO_PYTHON);
      else { done(); resolve(data.result as PyRun); }
    };
    mine.addEventListener('message', hear);
    mine.addEventListener('error', broke);
    mine.postMessage({ id, code, answers, seed });
  });
}

/** One program at a time. `seed` keeps "random" the same while the learner answers the program's questions. */
export function runPython(code: string, answers: string[] = [], seed = 1): Promise<PyRun> {
  const next = turn.then(() => once(code, answers, seed));
  turn = next.catch(() => undefined);
  return next;
}

/** What went wrong, for someone who has never seen an error before. */
export function plainError(error: NonNullable<PyRun['error']>): string {
  const { kind, words, line } = error;
  const name = /name '([^']+)'/.exec(words)?.[1];
  const say = kind === 'Endless' ? 'This program never stops. Look at the loop. What will make it end?'
    : kind === 'NameError' ? `Python does not know "${name}". Check the spelling. If it is words to show, put quotes round it.`
    : kind === 'IndentationError' || kind === 'TabError' ? 'The spaces at the start of this line are not right. Lines inside if, for, while and def start 4 spaces in.'
    : kind === 'SyntaxError' && /unterminated string/.test(words) ? 'A quote is missing. Every opening quote needs a closing quote.'
    : kind === 'SyntaxError' && /never closed/.test(words) ? 'A bracket is opened and never closed.'
    : kind === 'SyntaxError' && /expected ':'/.test(words) ? 'This line needs a colon (:) at the end.'
    : kind === 'SyntaxError' ? 'Python cannot read this line. Look for a missing quote, bracket, comma or colon here or on the line above.'
    : kind === 'TypeError' && /(concatenate|unsupported operand)/.test(words) ? 'You are joining words and a number. Use int() to make a number, or str() to make words.'
    : kind === 'ValueError' && /int\(\)/.test(words) ? 'int() needs a whole number, and it was given something else.'
    : kind === 'IndexError' ? 'The list has no item at that place. The first item is number 0.'
    : kind === 'KeyError' ? `There is no ${words} in the dictionary.`
    : kind === 'ZeroDivisionError' ? 'A number cannot be divided by 0.'
    : kind === 'ModuleNotFoundError' ? 'That library cannot be used here. Try this one on the computer.'
    : `${kind}: ${words}`;
  return line ? `Line ${line}. ${say}` : say;
}
