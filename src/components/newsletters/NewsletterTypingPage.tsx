'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref } from 'react';
import { linkAddress, pageToText, textToPage } from '@/lib/newsletters/editor';
import { FIELD } from './types';

export interface TypingPageHandle {
  /** Selects a [gap] so typing replaces it. */
  goToGap: (gap: string) => void;
}

const HEADING = 'h2,h3,h4';

/** Type straight on the page: headings, bold words, lists and links look as they will be read. */
export function NewsletterTypingPage({ value, onChange, stickyTop, handle }: {
  value: string;
  onChange: (text: string) => void;
  /** Where the tools stop when the page scrolls. */
  stickyTop: string;
  handle?: Ref<TypingPageHandle>;
}) {
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const picked = useRef<Range | null>(null);
  const [active, setActive] = useState({ heading: false, bold: false, bullets: false, numbers: false });
  const [link, setLink] = useState<string | null>(null);
  const [linkProblem, setLinkProblem] = useState(false);

  // Only words that came from somewhere else are put on the page, so the cursor never jumps.
  useEffect(() => {
    if (!page.current || shown.current === value) return;
    page.current.innerHTML = textToPage(value);
    shown.current = value;
  }, [value]);

  const report = useCallback(() => {
    if (!page.current) return;
    const text = pageToText(page.current);
    if (text === shown.current) return;
    shown.current = text;
    onChange(text);
  }, [onChange]);

  const block = () => {
    const node = window.getSelection()?.anchorNode;
    const el = node instanceof Element ? node : node?.parentElement;
    return el && page.current?.contains(el) ? el : null;
  };

  useEffect(() => {
    document.execCommand('defaultParagraphSeparator', false, 'p');
    const look = () => {
      const el = block();
      if (!el) return;
      const heading = !!el.closest(HEADING);
      setActive({
        heading,
        bold: !heading && document.queryCommandState('bold'),
        bullets: document.queryCommandState('insertUnorderedList'),
        numbers: document.queryCommandState('insertOrderedList'),
      });
    };
    document.addEventListener('selectionchange', look);
    return () => document.removeEventListener('selectionchange', look);
  }, []);

  const run = (command: string, argument?: string) => {
    page.current?.focus();
    // Browsers keep their own undo for these, so Undo also works from the keyboard.
    document.execCommand(command, false, argument);
    report();
  };

  const heading = () => {
    page.current?.focus();
    const el = block();
    if (el?.closest('ul')) document.execCommand('insertUnorderedList');
    else if (el?.closest('ol')) document.execCommand('insertOrderedList');
    run('formatBlock', el?.closest(HEADING) ? 'p' : 'h3');
  };

  const openLink = () => {
    const selection = window.getSelection();
    picked.current = selection?.rangeCount && block() ? selection.getRangeAt(0).cloneRange() : null;
    setLinkProblem(false);
    setLink(block()?.closest('a')?.getAttribute('href') ?? '');
  };

  const addLink = () => {
    const address = linkAddress(link ?? '');
    if (!address) { setLinkProblem(true); return; }
    page.current?.focus();
    const selection = window.getSelection();
    if (picked.current && selection) { selection.removeAllRanges(); selection.addRange(picked.current); }
    if (!selection?.isCollapsed) run('createLink', address);
    else {
      const a = document.createElement('a');
      a.href = address;
      a.textContent = (link ?? '').trim();
      run('insertHTML', `${a.outerHTML}&nbsp;`);
    }
    setLink(null);
  };

  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    const plain = event.clipboardData.getData('text/plain');
    // Copied from Word or a website: keep headings, bold and lists, drop colours, fonts and hidden code.
    const text = html ? pageToText(new DOMParser().parseFromString(html, 'text/html').body) : plain.replace(/\r/g, '');
    if (!text.trim()) return;
    if (!/\n/.test(text.trim()) && !/^(#{1,3} |[*-] |\d+\. )/.test(text)) {
      const box = document.createElement('div');
      box.innerHTML = textToPage(text);
      run('insertHTML', box.firstElementChild?.innerHTML ?? '');
    } else run('insertHTML', textToPage(text));
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // The line after a heading is ordinary text.
    if (block()?.closest(HEADING)) requestAnimationFrame(() => {
      const now = block()?.closest(HEADING);
      if (now && !now.textContent?.trim()) run('formatBlock', 'p');
    });
  };

  useImperativeHandle(handle, () => ({
    goToGap(gap) {
      if (!page.current) return;
      const walker = document.createTreeWalker(page.current, NodeFilter.SHOW_TEXT);
      const words = `[${gap}]`;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(words) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + words.length);
        page.current.focus({ preventScroll: true });
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        node.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
    },
  }), []);

  const tools = [
    { label: 'Heading', on: active.heading, act: heading },
    { label: 'Bold', on: active.bold, act: () => run('bold') },
    { label: 'List', on: active.bullets, act: () => run('insertUnorderedList') },
    { label: '1. 2. 3.', name: 'Numbered list', on: active.numbers, act: () => run('insertOrderedList') },
    { label: 'Link', on: link !== null, act: openLink },
    { label: 'Undo', act: () => run('undo') },
    { label: 'Redo', act: () => run('redo') },
  ];

  return (
    <>
      <div className={`sticky z-10 border-b border-border bg-card ${stickyTop}`}>
        <div className="flex gap-1 overflow-x-auto p-2 scrollbar-hide" role="toolbar" aria-label="Text tools">
          {tools.map(({ label, name, on, act }) => (
            <button key={label} type="button" aria-label={name ?? label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={act}
              className={`min-h-11 shrink-0 touch-manipulation rounded-lg px-3 text-sm font-semibold ${on ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>
              {label}
            </button>
          ))}
        </div>
        {link !== null && (
          <div className="border-t border-border p-2">
            <div className="flex gap-2">
              <input autoFocus value={link} onChange={(e) => { setLink(e.target.value); setLinkProblem(false); }} aria-label="Link address" placeholder="Website, email or phone number"
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } if (e.key === 'Escape') setLink(null); }} className={FIELD} />
              <button type="button" onClick={addLink} className="min-h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Add</button>
              <button type="button" onClick={() => setLink(null)} className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-semibold">Cancel</button>
            </div>
            {linkProblem && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">Type a website, an email address or a phone number.</p>}
          </div>
        )}
      </div>
      <div className="relative">
        {!value.trim() && <p aria-hidden="true" className="pointer-events-none absolute left-5 top-5 text-base leading-7 text-muted-foreground sm:left-8 sm:top-7">Type here, or start from a ready layout.</p>}
        <div ref={page} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Newsletter text" spellCheck lang="en-GB"
          onInput={report} onBlur={report} onPaste={paste} onDrop={(e) => e.preventDefault()} onKeyDown={keys}
          className="min-h-[50dvh] break-words px-5 py-5 text-base leading-7 text-foreground outline-none sm:px-8 sm:py-7 [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:mb-2 [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-bold [&_h4]:mb-1 [&_h4]:mt-4 [&_h4]:font-bold [&_hr]:my-5 [&_hr]:border-border [&_li]:mb-1 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-3 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6 [&>:first-child]:mt-0" />
      </div>
    </>
  );
}
