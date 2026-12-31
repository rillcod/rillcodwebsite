'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { stepBack } from './useStepBack';

const MARK = 'rillcodSheet';
const BACK = 'rillcod:native-back';

type Sheet = { close: () => void; pushed: boolean; closed: boolean; released: boolean; base: { state: unknown; url: string } | null };

/** Open menus and boxes, the newest last. Back always closes the newest one only. */
const sheets: Sheet[] = [];
let settling: (() => void) | null = null;
let tidy: ReturnType<typeof setTimeout> | null = null;
let goTo: (() => void) | null = null;
let listening = false;

/** Written without telling the router, which ignores an entry with no state, so nothing loads again. */
const quietly = (state: unknown, url: string) => History.prototype.replaceState.call(window.history, state, '', url);
const newest = () => [...sheets].reverse().find((sheet) => !sheet.closed);

function addStep(sheet: Sheet) {
  if (stepBack.held || settling) return;
  const { state } = window.history, url = window.location.href;
  sheet.base = { state, url };
  quietly(null, url);
  History.prototype.pushState.call(window.history, { ...state, [MARK]: true }, '', url);
  sheet.pushed = true;
}

function onPop() {
  if (settling) { const done = settling; settling = null; done(); return; }
  const top = newest();
  // Without an entry of its own, the page's own Back code sends the press on to us.
  if (!top?.pushed) return;
  sheets.splice(sheets.indexOf(top), 1);
  if (top.base) quietly(top.base.state, top.base.url);
  top.closed = true;
  top.close();
  // It asked "leave without saving?" and the answer was no, so it is still here.
  setTimeout(() => { if (top.released) return; top.closed = false; sheets.push(top); addStep(top); }, 500);
}
function onNativeBack(event: Event) {
  const top = newest();
  if (event.defaultPrevented || !top) return;
  event.preventDefault();
  top.close();
}

/** Takes away the history entries of everything that has closed, in one go. */
function settle() {
  tidy = null;
  const gone: Sheet[] = [];
  while (sheets.length && sheets[sheets.length - 1].closed) gone.push(sheets.pop()!);
  const pushed = gone.filter((sheet) => sheet.pushed);
  const next = goTo;
  goTo = null;
  // Another page is already open on top, or nothing was added.
  const base = pushed[pushed.length - 1]?.base;
  if (!base || !window.history.state?.[MARK] || window.location.href !== base.url) { next?.(); return; }
  settling = () => { quietly(base.state, base.url); next?.(); };
  window.history.go(-pushed.length);
}

/** Puts something that has just opened on the Back list. Returns what to call when it has closed. */
export function openSheet(close: () => void): () => void {
  if (!listening) { listening = true; window.addEventListener('popstate', onPop); window.addEventListener(BACK, onNativeBack); }
  const sheet: Sheet = { close, pushed: false, closed: false, released: false, base: null };
  sheets.push(sheet);
  // A moment later, so a box that opens and closes at once leaves no trace.
  const timer = setTimeout(() => addStep(sheet), 0);
  return () => {
    clearTimeout(timer);
    sheet.released = true;
    if (sheet.closed) return;
    sheet.closed = true;
    tidy ??= setTimeout(settle, 0);
  };
}

/**
 * While something is open, the phone's Back key or Back swipe closes it and leaves the page alone.
 * It works in the Android app, in a browser and in the page saved to an iPhone's home screen.
 * Put `onLinkPress` on the box, so a link inside it opens with no empty step left behind.
 */
export function useBackCloses(open: boolean, onClose: () => void) {
  const router = useRouter();
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => (open ? openSheet(() => close.current()) : undefined), [open]);

  return (event: React.MouseEvent) => {
    const link = (event.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((link.target && link.target !== '_self') || link.hasAttribute('download') || link.origin !== window.location.origin || link.pathname.startsWith('/api/') || !newest()?.pushed) return;
    event.preventDefault();
    const where = link.pathname + link.search + link.hash;
    const go = () => router.push(where);
    goTo = go;
    close.current();
    // A box that did not close must not swallow the press.
    setTimeout(() => { if (goTo === go) { goTo = null; go(); } }, 700);
  };
}
