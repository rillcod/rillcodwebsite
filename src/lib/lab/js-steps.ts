import { javascriptLanguage } from '@codemirror/lang-javascript';

/**
 * Puts a small marker before every step of a JavaScript program, so it can be watched line by line as
 * Python can. __s(line, look) remembers what the program knows; __y keeps whether a question was true.
 * A program that cannot be read gives the line where the reading stopped.
 */
export function withMarkers(code: string): { code: string; names: string[] } | { broken: number } {
  const tree = javascriptLanguage.parser.parse(code);
  const puts: Array<{ at: number; words: string }> = [], names = new Set<string>();
  let broken = 0;
  const lineOf = (at: number) => code.slice(0, at).split('\n').length;
  const mark = (at: number) => `__s(${lineOf(at)},__n=>eval(__n))`;
  tree.iterate({ enter: (ref) => {
    const node = ref.node, name = node.name;
    if (node.type.isError) { broken ||= lineOf(node.from); return false; }
    if (name === 'VariableDefinition') { const word = code.slice(node.from, node.to); if (node.parent?.name !== 'FunctionDeclaration' && !/^__/.test(word)) names.add(word); }
    if (name === 'IfStatement' || name === 'WhileStatement') {
      const asks = node.getChild('ParenthesizedExpression');
      if (asks) puts.push({ at: asks.from + 1, words: `__y(${mark(node.from)},(` }, { at: asks.to - 1, words: '))' });
      return true;
    }
    if (name === 'ForStatement') {
      const spec = node.firstChild?.nextSibling, body = node.lastChild;
      if (spec?.name === 'ForSpec') {
        const [first, second] = spec.getChildren(';').map((one) => one.from);
        // "let i = 0;" holds the first ; itself in some shapes, so the question is what stands between the last two.
        const signs = [...code.slice(spec.from, spec.to).matchAll(/;/g)].map((one) => spec.from + one.index);
        const from = second != null ? first : signs[0], to = second ?? signs[1];
        if (from != null && to != null && code.slice(from + 1, to).trim()) puts.push({ at: from + 1, words: `__y(${mark(node.from)},(` }, { at: to, words: '))' });
      } else if (body?.name === 'Block') puts.push({ at: body.from + 1, words: `${mark(node.from)};` });
      return true;
    }
    const at = node.parent?.name;
    if ((at === 'Script' || at === 'Block') && /(Statement|Declaration)$/.test(name) && !['EmptyStatement', 'ImportDeclaration', 'ExportDeclaration', 'BlockStatement'].includes(name)) puts.push({ at: node.from, words: `${mark(node.from)};` });
    return true;
  } });
  if (broken) return { broken };
  // One last look, when everything on the page of code is done.
  let made = `${code}\n;__s(0,__n=>eval(__n));`;
  // From the end to the start, so the places stay true. Two at one place keep their order.
  for (const { at, words } of puts.map((one, i) => ({ ...one, i })).sort((a, b) => b.at - a.at || b.i - a.i)) made = made.slice(0, at) + words + made.slice(at);
  return { code: made, names: [...names] };
}
