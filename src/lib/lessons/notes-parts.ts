export interface NotesPart { title: string; kind: 'part' | 'mistake' | 'questions'; text: string; questions: Array<{ ask: string; answer: string }> }

const ANSWER = /^\s*(?:[-*]\s*)?\**\s*answer\s*:?\s*\**\s*:?\s*/i;
const ASK = /^\s*(?:[-*]\s+|\d+[.)]\s+|\**(?:question(?: asked| \d+)?)\s*:\**\s*)+/i;

/** Pairs of a question and its answer. The learner tries first, then looks. */
function readQuestions(lines: string[]): { questions: NotesPart['questions']; rest: string } {
  const questions: NotesPart['questions'] = [], rest: string[] = [];
  let ask: string[] = [], answer: string[] | null = null, code = false;
  const close = () => { if (answer) questions.push({ ask: ask.join('\n').trim().replace(ASK, ''), answer: answer.join('\n').trim() }); else rest.push(...ask); ask = []; answer = null; };
  for (const line of lines) {
    if (/^\s*```/.test(line)) code = !code;
    if (!code && ANSWER.test(line) && ask.some((one) => one.trim())) { answer = [line.replace(ANSWER, '')]; continue; }
    if (answer) {
      if (!code && !line.trim() && answer.join('').trim()) close(); else answer.push(line);
    } else ask.push(line);
  }
  close();
  return { questions: questions.filter((one) => one.ask && one.answer), rest: rest.join('\n').trim() };
}

/** Notes as parts a learner can find again: each heading, the mistake to watch for, and questions with hidden answers. */
export function notesParts(notes: string): NotesPart[] {
  const parts: Array<{ title: string; lines: string[] }> = [{ title: '', lines: [] }];
  let code = false;
  for (const line of notes.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    const heading = !code && /^#{1,2}\s+(.+?)\s*#*$/.exec(line);
    if (heading) parts.push({ title: heading[1].replace(/\*\*/g, ''), lines: [] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts.map(({ title, lines }): NotesPart => {
    const { questions, rest } = readQuestions(lines);
    if (questions.length >= 2) return { title, kind: 'questions', text: rest, questions };
    return { title, kind: /\b(mistake|watch (out|for)|careful|error)\b/i.test(title) ? 'mistake' : 'part', text: lines.join('\n').trim(), questions: [] };
  }).filter((part) => part.text || part.questions.length);
}

/** The words of a part, with each "Look closely" lifted out so the fine detail is not missed. */
export function closeLooks(text: string): Array<{ close: boolean; text: string }> {
  const out: Array<{ close: boolean; text: string }> = [];
  let code = false;
  for (const block of text.split(/\n{2,}/)) {
    const close = !code && /^\**look (?:closely|closer)\b/i.test(block.trim());
    if ((block.match(/```/g) ?? []).length % 2) code = !code;
    const words = close ? block.trim().replace(/^\**look (?:closely|closer)\**\s*[:.,]?\**\s*/i, '').replace(/^./, (one) => one.toUpperCase()) : block;
    const last = out[out.length - 1];
    if (last && !last.close && !close) last.text += `\n\n${block}`; else out.push({ close, text: words });
  }
  return out.filter((one) => one.text.trim());
}

const CODE_LINE = /^\s*(?:(?:for|while|if|elif|def|class|with)\b.*:\s*(?:#.*)?|(?:else|try|except\b.*|finally)\s*:|(?:import \w[\w., ]*|from [\w.]+ import .+)|[A-Za-z_]\w*(?:\[[^\]]*\])?\s*[-+*/]?=\s*\S.*|[A-Za-z_][\w.]*\(.*\)\s*[;{]?\s*(?:(?:#|\/\/).*)?|(?:return|break|continue)\b[^.?!]*)$/;

/** Writing that has bare lines of code in it. Markdown would join them into one line and lose the spaces, so each run of code gets its own box. */
export function keepCode(content: string): string {
  if (/```/.test(content) || !content.includes('\n')) return content;
  const out: string[] = [];
  let code = false;
  for (const line of content.replace(/\r/g, '').split('\n').flatMap((one) => {
    // "Wrong line: print(x)" is a label and then code.
    const label = /^([A-Z][A-Za-z ]{2,24}:)\s+(\S.*)$/.exec(one);
    return label && CODE_LINE.test(label[2]) ? [label[1], label[2]] : [one];
  })) {
    const isCode: boolean = CODE_LINE.test(line) || (code && /^\s{2,}\S/.test(line));
    if (isCode !== code) out.push(isCode ? '\n```' : '```\n');
    code = isCode;
    out.push(line);
  }
  if (code) out.push('```');
  return out.join('\n');
}
