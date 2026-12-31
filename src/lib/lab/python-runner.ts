/**
 * Runs a learner's Python in the browser, away from the page, so a loop that never ends cannot freeze it.
 * It also remembers every line that ran, what the program knew then, and what was on the screen,
 * so "Step by step" always shows the learner's own program and never a made-up picture.
 */
import type { RobotOrder } from './robot';

export type PyStep = {
  line: number; vars: Array<[string, string]>; out: string;
  /** What "return" sent back. */ gives?: string;
  /** How many robot orders were given by then. */ did?: number;
  /** Whether the question on this line was true, when the run itself says so. */ yes?: boolean;
};
export type PyRun = {
  out: string;
  /** The program is waiting for an answer to this. Run it again with one more answer. */
  asks: string | null;
  error: { line: number | null; kind: string; words: string } | null;
  steps: PyStep[];
  /** It ran for longer than we show. */
  more: boolean;
  /** What the program told the robot, or a turtle, to do. */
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
    def setWidth(self, width): self._add('width', float(width))
    def dot(self, size=8): self._add('dot', float(size))
    def say(self, words): self._add('say', str(words)[:60])
    def goTo(self, x, y): self._add('go', [float(x), -float(y)])
    def home(self): self._add('go', [0, 0]); self._add('face', 0)
def _rillcod_turtle(robot):
    # The turtle module, drawn by the same robot. It faces right and up is up, as on a computer.
    made = types.ModuleType('turtle')
    class Turtle:
        def __init__(self, *a, **k): self._x, self._y, self._way, self._down, self._ink = 0.0, 0.0, 0.0, True, 'black'; robot.setColor('black')
        def forward(self, far):
            import math
            self._x += far * math.cos(math.radians(self._way)); self._y += far * math.sin(math.radians(self._way)); robot.forward(far)
        def backward(self, far): self.forward(-far)
        def right(self, turn): self._way = (self._way - turn) % 360; robot.turnRight(turn)
        def left(self, turn): self._way = (self._way + turn) % 360; robot.turnLeft(turn)
        def penup(self): self._down = False; robot.penUp()
        def pendown(self): self._down = True; robot.penDown()
        def isdown(self): return self._down
        def color(self, *names): self._ink = names[0] if len(names) else self._ink; robot.setColor(self._ink if isinstance(self._ink, str) else 'rgb' + str(tuple(int(v * 255) if v <= 1 else int(v) for v in self._ink)))
        def pensize(self, width=1): robot.setWidth(width)
        def dot(self, size=8, *a): robot.dot(size)
        def goto(self, x, y=None):
            if y is None: x, y = x
            self._x, self._y = float(x), float(y); robot.goTo(x, y)
        def setx(self, x): self.goto(x, self._y)
        def sety(self, y): self.goto(self._x, y)
        def setheading(self, way): self._way = way % 360; robot._add('face', -float(way))
        def home(self): self._x = self._y = self._way = 0.0; robot.home()
        def heading(self): return self._way
        def xcor(self): return round(self._x, 2)
        def ycor(self): return round(self._y, 2)
        def pos(self): return (self.xcor(), self.ycor())
        def write(self, words, *a, **k): robot.say(words)
        def circle(self, radius, extent=360, steps=None):
            import math
            parts = steps or max(8, min(36, int(abs(extent) / 10))); turn = extent / parts; far = 2 * abs(radius) * math.sin(math.radians(abs(turn) / 2)); side = self.left if radius >= 0 else self.right
            side(turn / 2)
            for part in range(parts):
                self.forward(far); side(turn if part < parts - 1 else turn / 2)
        def __getattr__(self, name):
            # Things that only change speed, windows or filling do nothing here.
            if name in ('speed', 'hideturtle', 'showturtle', 'ht', 'st', 'shape', 'shapesize', 'begin_fill', 'end_fill', 'fillcolor', 'title', 'bgcolor', 'setup', 'mainloop', 'done', 'exitonclick', 'tracer', 'update', 'screensize', 'bye', 'stamp', 'colormode', 'clear', 'reset', 'getscreen'): return lambda *a, **k: None
            raise AttributeError("'Turtle' has no order called '" + name + "'")
    for short, full in (('fd', 'forward'), ('bk', 'backward'), ('back', 'backward'), ('rt', 'right'), ('lt', 'left'), ('pu', 'penup'), ('up', 'penup'), ('pd', 'pendown'), ('down', 'pendown'), ('width', 'pensize'), ('setpos', 'goto'), ('setposition', 'goto'), ('seth', 'setheading'), ('pencolor', 'color'), ('position', 'pos')): setattr(Turtle, short, getattr(Turtle, full))
    first = []
    def plain(name):
        if name.startswith('__'): raise AttributeError(name)
        if not first: first.append(Turtle())
        return getattr(first[0], name)
    made.Turtle = made.Pen = Turtle; made.Screen = lambda: object.__new__(Turtle); made.__getattr__ = plain
    return made
def _rillcod_run(code, answers, seed):
    left, out, events, gave = list(answers), [], [], {}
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
            if name.startswith('_') or name == 'input' or isinstance(value, (_Robot,) + skip) or type(value).__name__ == 'Turtle': continue
            try: words = repr(value)
            except Exception: words = '...'
            seen.append([name, words if len(words) <= 90 else words[:87] + '...'])
        return seen[:14]
    def watch(frame, event, arg):
        if frame.f_code.co_filename != '<lesson>' or (frame.f_code.co_name.startswith('<') and frame.f_code.co_name != '<module>'): return None
        if event == 'line':
            state['count'] += 1
            if state['count'] > 200000: raise _Endless()
            if len(events) < 300: events.append((frame.f_lineno, known(frame), ''.join(out), len(robot._did)))
            else: state['more'] = True
        elif event == 'return' and events and not state['more']:
            try: gave[len(events) - 1] = repr(arg)[:60]
            except Exception: pass
        return watch
    world, robot = {'__name__': '__main__', 'input': ask}, _Robot()
    if 'robot.' in code: world['robot'] = robot
    sys.modules['turtle'] = _rillcod_turtle(robot)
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
    end = (0, known(Last), ''.join(out), len(robot._did))
    # A line event comes just before the line runs, so what it did is in the next event.
    after = events[1:] + [end]
    steps = [{'line': at[0], 'vars': then[1], 'out': then[2], 'did': then[3], **({'gives': gave[i]} if i in gave else {})} for i, (at, then) in enumerate(zip(events, after))]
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
