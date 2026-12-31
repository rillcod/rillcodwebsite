'use client';

import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { indentWithTab, redo, undo } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { Decoration, EditorView, keymap } from '@codemirror/view';

const WORDS: Record<string, () => Extension> = { python, robotics: python, html: () => html({ autoCloseTags: true }), javascript: () => javascript(), css: () => css() };
/** The signs that are hard to find on a phone's keyboard. */
const SIGNS: Record<string, string[]> = {
  python: [':', '"', '(', ')', '=', '_', '[', ']', '#', '<', '>', '+', '*'], html: ['<', '>', '/', '"', '=', '{', '}', ':', ';', '#', '!'],
  javascript: ['{', '}', '(', ')', '"', '=', ';', '[', ']', '<', '>', '+', '`'], css: ['{', '}', ':', ';', '#', '.', '-', '%'],
};
SIGNS.robotics = SIGNS.python;

const OUTSIDE = Annotation.define<boolean>();
const LOOK = EditorView.theme({
  '&': { height: '100%', fontSize: '16px' },
  // The editor scrolls by itself, with a finger or a wheel, and never drags the page along.
  '.cm-scroller': { overflow: 'auto', overscrollBehavior: 'contain', fontFamily: 'JetBrains Mono, Menlo, Consolas, monospace', lineHeight: '1.6', touchAction: 'pan-x pan-y' },
  '.cm-content': { paddingTop: '10px', paddingBottom: '40vh', touchAction: 'pan-x pan-y' },
  '.cm-gutters': { minWidth: '34px' },
  '.cm-foldGutter': { display: 'none' },
  '.cm-wrong': { backgroundColor: 'rgba(244, 63, 94, 0.28)' },
  '@media (min-width: 1024px)': { '&': { fontSize: '15px' } },
});
const wrong = (line: number | null | undefined): Extension => (line ? EditorView.decorations.of((view) => (line <= view.state.doc.lines ? Decoration.set([Decoration.line({ class: 'cm-wrong' }).range(view.state.doc.line(line).from)]) : Decoration.none)) : []);

/**
 * The place to type code. It works with a finger as well as with a keyboard and a mouse, comes with
 * the app instead of from another website, and has a row of signs for phones.
 */
export default function CodeEditor({ value, onChange, language, readOnly = false, label = 'Your code', badLine }: { value: string; onChange: (value: string) => void; language: string; readOnly?: boolean; label?: string; badLine?: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const tell = useRef(onChange);
  useEffect(() => { tell.current = onChange; }, [onChange]);
  const parts = useRef({ lock: new Compartment(), wrong: new Compartment() });
  const first = useRef({ value, readOnly });

  useEffect(() => {
    const made = new EditorView({
      parent: box.current!,
      state: EditorState.create({ doc: first.current.value, extensions: [
        basicSetup, keymap.of([indentWithTab]), indentUnit.of(language === 'python' || language === 'robotics' ? '    ' : '  '), EditorState.tabSize.of(4), WORDS[language]?.() ?? [], oneDark, LOOK, EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': label, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
        parts.current.lock.of(EditorState.readOnly.of(first.current.readOnly)), parts.current.wrong.of([]),
        EditorView.updateListener.of((change) => { if (change.docChanged && !change.transactions.some((one) => one.annotation(OUTSIDE))) tell.current(change.state.doc.toString()); }),
      ] }),
    });
    view.current = made;
    return () => { made.destroy(); view.current = null; };
  }, [language, label]);

  // Changed from outside: a piece was added, or the page itself was edited.
  useEffect(() => {
    first.current.value = value;
    const now = view.current;
    if (!now) return;
    const old = now.state.doc.toString();
    if (old === value) return;
    // Only the part that differs is replaced, so the place on the screen is kept.
    let from = 0, end = old.length, to = value.length;
    while (from < end && from < to && old[from] === value[from]) from += 1;
    while (end > from && to > from && old[end - 1] === value[to - 1]) { end -= 1; to -= 1; }
    now.dispatch({ changes: { from, to: end, insert: value.slice(from, to) }, annotations: OUTSIDE.of(true) });
  }, [value]);
  useEffect(() => { first.current.readOnly = readOnly; view.current?.dispatch({ effects: parts.current.lock.reconfigure(EditorState.readOnly.of(readOnly)) }); }, [readOnly]);
  useEffect(() => {
    const now = view.current;
    if (!now) return;
    now.dispatch({ effects: parts.current.wrong.reconfigure(wrong(badLine)) });
    if (badLine && badLine <= now.state.doc.lines) now.dispatch({ effects: EditorView.scrollIntoView(now.state.doc.line(badLine).from, { y: 'center' }) });
  }, [badLine]);

  const put = (words: string) => { const now = view.current; if (!now) return; now.dispatch(now.state.replaceSelection(words), { scrollIntoView: true, userEvent: 'input.type' }); now.focus(); };
  const KEY = 'grid h-11 min-w-11 shrink-0 place-items-center rounded-lg bg-slate-700 px-2 font-mono text-base font-semibold text-white active:bg-slate-500';
  /** A press on a key must not close the phone's keyboard. */
  const hold = (event: React.PointerEvent) => event.preventDefault();
  return (
    <div data-no-drag className="flex h-full min-h-0 flex-col bg-[#282c34]">
      <div ref={box} className="min-h-0 flex-1 overflow-hidden [&_.cm-editor]:h-full [&_.cm-focused]:outline-none" />
      {!readOnly && (
        <div role="group" aria-label="Signs to type" className="flex gap-1.5 overflow-x-auto overscroll-x-contain border-t border-slate-700 bg-slate-800 px-2 py-1.5 [scrollbar-width:none] lg:hidden">
          <button type="button" aria-label="Undo" onPointerDown={hold} onClick={() => view.current && undo(view.current)} className={KEY}>↶</button>
          <button type="button" aria-label="Redo" onPointerDown={hold} onClick={() => view.current && redo(view.current)} className={KEY}>↷</button>
          <button type="button" aria-label="Move in" onPointerDown={hold} onClick={() => put(language === 'python' || language === 'robotics' ? '    ' : '  ')} className={KEY}>Tab</button>
          {(SIGNS[language] ?? SIGNS.javascript).map((sign) => <button key={sign} type="button" onPointerDown={hold} onClick={() => put(sign)} className={KEY}>{sign}</button>)}
        </div>
      )}
    </div>
  );
}
