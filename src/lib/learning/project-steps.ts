export interface ProjectPart { kind: 'words' | 'step' | 'section'; title: string; text: string }

/** Takes away the spaces every line shares, so code keeps its own shape. */
const outdent = (lines: string[]) => {
  const shared = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)![0].length));
  return lines.map((line) => line.slice(Number.isFinite(shared) ? shared : 0)).join('\n').trim();
};

/**
 * What to do in a project, as numbered steps and the parts around them.
 * Nothing inside a code box is ever changed: in Python the spaces are part of the code.
 */
export function projectParts(instructions: string): ProjectPart[] {
  const parts: Array<Omit<ProjectPart, 'text'> & { lines: string[] }> = [{ kind: 'words', title: '', lines: [] }];
  let code = false;
  for (const line of instructions.replace(/\r/g, '').split('\n')) {
    const fence = /^\s*```/.test(line);
    const step = !code && !fence && /^(?:#{1,4}\s*)?(?:\*\*)?(?:step\s*)?\d+[.:)]\s*(?:\*\*)?\s*(\S.*)$/i.exec(line);
    const section = !code && !step && (/^#{1,4}\s+(.+?):?\s*$/.exec(line) || /^\*{0,2}([A-Z][A-Za-z ']{2,40}):\*{0,2}\s*$/.exec(line));
    if (fence) code = !code;
    if (step) {
      // One bold opener is closed on its own line. Take it off as a pair.
      const title = step[1].split('**').length % 2 ? step[1] : step[1].replace('**', '');
      parts.push({ kind: 'step', title: title.trim(), lines: [] });
    } else if (section) parts.push({ kind: 'section', title: section[1].replace(/\*\*/g, '').trim(), lines: [] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts.map(({ kind, title, lines }) => ({ kind, title, text: outdent(lines) })).filter((part) => part.title || part.text);
}

type Work = { title?: unknown; description?: unknown; instructions?: unknown; category?: unknown; courses?: unknown };
/** The language to open the editor in, read from the project itself. Null when it is made with blocks and needs no editor. */
export function projectLanguage(work: Work): 'html' | 'javascript' | 'python' | null {
  const code = /```(python|py|html|css|javascript|js|scratch)\b/i.exec(String(work.instructions ?? ''))?.[1].toLowerCase();
  if (code) return code.startsWith('py') ? 'python' : code === 'scratch' ? null : /^(html|css)$/.test(code) ? 'html' : 'javascript';
  // What the project says decides before the course it belongs to.
  for (const words of [[work.title, work.description, work.instructions], [JSON.stringify(work.courses ?? '')]].map((part) => part.join(' '))) {
    if (/\bpython\b/i.test(words)) return 'python';
    if (/\b(html|css|web ?(page|site)s?)\b/i.test(words)) return 'html';
    if (/\bjavascript\b/i.test(words)) return 'javascript';
    if (/\b(scratch|pictoblox)\b/i.test(words)) return null;
  }
  return work.category === 'web' || work.category === 'design' ? 'html' : 'python';
}

/** The first piece of code in the steps, so the editor opens with something that already works. */
export const starterCode = (instructions: unknown): string => {
  const step = projectParts(String(instructions ?? '')).find((part) => /```(python|py|html|javascript|js)\n/i.test(part.text));
  return /```\w+\n([\s\S]*?)\n?```/.exec(step?.text ?? '')?.[1] ?? '';
};
