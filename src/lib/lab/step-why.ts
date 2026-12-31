import type { PyRun, PyStep } from './python-runner';
import type { RobotOrder } from './robot';
import { functionJobs } from './function-jobs';
import { lineMeaning } from '@/lib/workbook/guided';

/**
 * Why each line of the learner's own program did what it did, in a few plain words, with the real
 * values of that moment: "Is guess (3) smaller than secret (7)? Yes, so it does the lines inside."
 * It only says what the run itself shows. When it cannot be sure it says what the line is for.
 */
type Vars = Array<[string, string]>;
const NAME = /[A-Za-z_$][\w$]*/;
const quoteless = (line: string) => line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (words) => '_'.repeat(words.length));
const bareLine = (line: string, js: boolean) => { const at = quoteless(line).search(js ? /\/\// : /#/); return (at >= 0 ? line.slice(0, at) : line).trim(); };
const short = (words: string, most = 40) => (words.length > most ? `${words.slice(0, most - 1)}…` : words);
const deep = (line: string) => /^\s*/.exec(line)![0].replace(/\t/g, '    ').length;

/** The last line held inside the one at `from`. Both count from 1. */
export function holdsTo(lines: string[], from: number, js: boolean): number {
  if (js) {
    let open = 0, seen = false;
    for (let i = from - 1; i < lines.length; i += 1) {
      const bare = quoteless(lines[i]).replace(/\/\/.*/, '');
      // "} else {" closes what came before it, and that is not this line's own.
      for (const sign of i === from - 1 ? bare.replace(/^\s*}/, '') : bare) { if (sign === '{') { open += 1; seen = true; } else if (sign === '}' && seen && !(open -= 1)) return i + 1; }
      if (!seen) return from;
    }
    return lines.length;
  }
  let last = from;
  for (let i = from; i < lines.length; i += 1) { if (!lines[i].trim() || /^\s*#/.test(lines[i])) continue; if (deep(lines[i]) <= deep(lines[from - 1])) break; last = i + 1; }
  return last;
}

/** An expression with its values put in, words in quotes left alone. */
function filled(words: string, vars: Map<string, string>): string {
  return words.replace(/(["'`])(?:\\.|(?!\1).)*\1|\.?[A-Za-z_$][\w$]*(?=(\s*[([.])?)/g, (one, quote, after) => {
    const held = quote || one[0] === '.' || after ? undefined : vars.get(one);
    return held !== undefined && held.length <= 24 ? held : one;
  });
}
/** One side of a question: "guess (3)", or 7. */
function side(words: string, vars: Map<string, string>): string {
  const text = words.trim(), held = vars.get(text);
  if (held !== undefined) return `${text} (${short(held, 30)})`;
  const full = filled(text, vars);
  return full === text ? text : `${text} (${short(full, 40)})`;
}
const SIGNS: Record<string, string> = { '===': 'the same as', '!==': 'different from', '==': 'the same as', '!=': 'different from', '<=': 'smaller than, or the same as,', '>=': 'bigger than, or the same as,', '<': 'smaller than', '>': 'bigger than', ' not in ': 'missing from', ' in ': 'inside' };
export function question(condition: string, vars: Vars): string {
  const known = new Map(vars), bare = quoteless(condition);
  if (!/\band\b|\bor\b|&&|\|\||^\s*(not\b|!)/.test(bare)) {
    const sign = Object.keys(SIGNS).map((one) => ({ one, at: bare.indexOf(one) })).filter((one) => one.at > 0).sort((a, b) => a.at - b.at || b.one.length - a.one.length)[0];
    if (sign) return `Is ${side(condition.slice(0, sign.at), known)} ${SIGNS[sign.one]} ${side(condition.slice(sign.at + sign.one.length), known)}?`;
  }
  const full = filled(condition, known);
  return full === condition ? `Is this true: ${condition}?` : `Is this true: ${condition}? With the values in it: ${full}.`;
}

const robotSays = (order: RobotOrder): string => {
  const by = Number(order.by);
  switch (order.do) {
    case 'move': return by >= 0 ? `drives forward ${by}` : `drives back ${-by}`;
    case 'turn': return by >= 0 ? `turns right ${by} degrees` : `turns left ${-by} degrees`;
    case 'pen': return order.by ? 'puts the pen down, so it draws when it moves' : 'lifts the pen, so it moves without drawing';
    case 'color': return `takes a ${order.by} pen`;
    case 'width': return `takes a pen ${order.by} thick`;
    case 'say': return `says ${order.by}`;
    case 'dot': return 'draws a dot';
    case 'face': return 'turns to face a new way';
    default: return 'goes to a new place';
  }
};

/** What this line did and why, in at most three short lines. */
export function whyStep(run: Pick<PyRun, 'steps' | 'robot' | 'error'>, at: number, code: string, language = 'python'): string[] {
  const js = language === 'javascript';
  const step = run.steps[at] as PyStep | undefined;
  if (!step) return [];
  const lines = code.split('\n'), raw = lines[step.line - 1] ?? '', line = bareLine(raw, js), next = run.steps[at + 1] as PyStep | undefined;
  const before: Vars = run.steps[at - 1]?.vars ?? [], was = new Map(before), now = new Map(step.vars);
  const last = holdsTo(lines, step.line, js), inside = !!next && next.line > step.line && next.line <= last;
  const newWords = step.out.slice(run.steps[at - 1]?.out.length ?? 0);
  const said: string[] = [];
  const who = /\bturtle\b/.test(code) ? 'The turtle' : 'The robot';
  const show = (words: string) => short(words.replace(/\n+$/, '').replace(/\n/g, ' / '), 70);

  // A function the learner wrote: the next line done is inside it.
  const calls = [...quoteless(line).matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((one) => one[1]);
  const isDef = js ? /^(async\s+)?function\b/.test(line) : /^def\b/.test(line);
  const defOf = (name: string) => lines.findIndex((one) => (js ? new RegExp(`^\\s*(?:async\\s+)?function\\s+${name.replace(/\$/g, '\\$')}\\b|^\\s*(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*(?:async\\s*)?(?:function|\\(|\\w+\\s*=>)`) : new RegExp(`^\\s*def\\s+${name}\\b`)).test(one)) + 1;
  if (!isDef && next) for (const name of calls) {
    const made = defOf(name);
    if (!made || made === step.line || next.line <= made || next.line > holdsTo(lines, made, js)) continue;
    const given = (/\(([^)]*)\)/.exec(lines[made - 1])?.[1] ?? '').split(',').map((one) => one.split(/[=:]/)[0].trim()).filter((one) => now.has(one));
    return [`It goes to the steps of ${name}, on line ${made}${given.length ? `, with ${given.map((one) => `${one} = ${short(now.get(one)!, 24)}`).join(' and ')}` : ''}. Then it comes back here.`];
  }

  const failed = at === run.steps.length - 1 && !!run.error && run.error.line === step.line;
  const check = js ? /^(?:}\s*)?(?:else\s+)?(if|while)\s*\((.*)\)\s*(\{?)[^)]*$/.exec(line) ?? /^(for)\s*\([^;]*;([^;]+);.*\)\s*(\{?)/.exec(line) : /^(if|elif|while)\s+(.*?)\s*:(.*)$/.exec(line);
  const each = js ? /^for\s*\(\s*(?:const|let|var)?\s*(\w+)\s+(?:of|in)\s+(.*)\)/.exec(line) : /^for\s+([\w\s,()]+?)\s+in\s+(.*?)\s*:/.exec(line);
  const gives = /^(?:(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*([-+*/%]?)=(?!=)\s*(.+?);?$/.exec(line);
  const orders = (run.robot ?? []).slice(run.steps[at - 1]?.did ?? 0, step.did ?? 0);

  if (failed) said.push('It stopped on this line.');
  else if (isDef) said.push(`It only learns the name ${NAME.exec(line.replace(/^(async\s+)?(function|def)\s*/, ''))?.[0] ?? ''} now. The steps inside wait until the name is used.`);
  else if (check) {
    const [, word, condition, rest] = check, loop = word === 'while' || word === 'for';
    const oneLine = js ? !rest : !!rest;
    const yes = step.yes ?? (oneLine ? (newWords || JSON.stringify(before) !== JSON.stringify(step.vars) ? true : null) : next ? inside : failed ? null : at === run.steps.length - 1 && !run.error ? false : null);
    // What the program knew when it asked, not after.
    said.push(`${question(condition, word === 'for' ? step.vars : before.length ? before : step.vars)}${yes == null ? '' : yes ? ' Yes.' : ' No.'}`);
    if (yes) said.push(loop ? 'So it does the lines inside one more time.' : oneLine ? 'So it does the rest of the line.' : 'So it does the lines inside.');
    else if (yes === false) said.push(loop ? 'So the loop ends.' : next ? `So it leaves the lines inside and goes to line ${next.line}.` : 'So it leaves the lines inside.');
  } else if (each) {
    const names = each[1].match(/\w+/g) ?? [];
    if (inside || js) {
      let round = 0;
      const mine = (one: PyStep) => one.line >= step.line && one.line <= last;
      const own = (one: PyStep) => lines.some((words, i) => (js ? /\bfunction\b/ : /^\s*def\b/).test(words) && one.line > i + 1 && one.line <= holdsTo(lines, i + 1, js) && !(step.line > i + 1 && step.line <= holdsTo(lines, i + 1, js)));
      for (let i = at; i >= 0; i -= 1) { if (run.steps[i].line === step.line) round += 1; else if (!mine(run.steps[i]) && !own(run.steps[i])) break; }
      said.push(`Time ${round} round the loop.`, names.filter((one) => now.has(one)).map((one) => `${one} is now ${short(now.get(one)!, 30)}`).join(' and ').replace(/(.)$/, '$1.'));
    } else said.push('There is nothing left to take, so the loop ends.');
  } else if (/^return\b/.test(line)) said.push(step.gives && step.gives !== 'None' ? `It sends ${short(step.gives, 40)} back to the line that asked for it.` : 'It leaves these steps and goes back.');
  else if (/^break\b/.test(line)) said.push('It leaves the loop at once.');
  else if (/^continue\b/.test(line)) said.push('It leaves the rest and starts the next time round.');
  else if (orders.length) said.push(orders.length <= 3 ? `${who} ${orders.map(robotSays).join(', then ')}.` : `${who} does ${orders.length} things. It begins by: ${robotSays(orders[0])}.`);
  else if (gives && (now.has(gives[1]))) {
    const [, name, sign, sum] = gives, held = short(now.get(name)!, 40), old = was.get(name);
    const asks = js ? /\bprompt\(/.test(sum) : /\binput\(/.test(sum);
    const full = sign ? `${old ?? name} ${sign} ${filled(sum, was)}` : filled(sum, was);
    if (asks) { const typed = newWords.replace(/\n+$/, '').split('\n').at(-1) ?? ''; said.push(`It asks and waits. You typed the answer${typed ? '' : ' (nothing)'}.`); if (/\b(int|float|Number|parseInt|parseFloat)\(/.test(sum)) said.push('The answer comes as words, so it is turned into a number.'); said.push(`${name} now holds ${held}.`); }
    else if (/^[-\d.\s()+*/%]+$/.test(full) && /\d\s*[-+*/%]+\s*[(\d]/.test(full)) said.push(`${full.trim()} is ${held}. ${name} now holds ${held}.`);
    else if (/\b(random|randint|choice)\b/.test(sum)) said.push(`It picks by chance. ${name} now holds ${held}.`);
    else if (old === undefined) said.push(`It makes a box called ${name} and puts ${held} in it.`);
    else said.push(old === now.get(name) ? `${name} still holds ${held}.` : `${name} was ${short(old, 30)}. Now it holds ${held}.`);
  } else if (newWords && (js ? /console\.|alert\(/ : /^print\b/).test(line)) {
    said.push(`It shows: ${show(newWords)}`);
    const names = (quoteless(line).match(/[A-Za-z_$][\w$]*/g) ?? []).filter((one, i, all) => now.has(one) && all.indexOf(one) === i);
    if (names.length) said.push(`It looked inside ${names.slice(0, 3).join(' and ')} to know what to show.`);
  } else {
    const changed = step.vars.filter(([name, value]) => was.has(name) && was.get(name) !== value);
    const meaning = js ? '' : lineMeaning(raw);
    if (meaning) said.push(meaning);
    if (changed.length) said.push(`${changed[0][0]} is now ${short(changed[0][1], 40)}.`);
    if (!said.length) said.push(functionJobs(line, code)[0] ? '' : 'It does this line.');
  }

  // Why it jumps up again.
  if (next && !failed && next.line < step.line && said.length < 3 && !said.some((one) => one.includes(`line ${next.line}`))) {
    const up = bareLine(lines[next.line - 1], js);
    if (/^(for|while)\b/.test(up) && step.line <= holdsTo(lines, next.line, js) && !/^(for|while|continue)\b/.test(line)) said.push(`That is the end of the lines inside, so it goes back up to line ${next.line}.`);
  }
  return said.filter(Boolean).slice(0, 3);
}
