'use client';

import { useCallback, useEffect, useRef } from 'react';

const MARK = 'rillcodStep';
const BACK = 'rillcod:native-back';

/** True while a page takes its own Back presses, so the general Back code stands aside. */
export const stepBack = { held: false };

/**
 * Writes to the browser history without telling the router. The router ignores
 * an entry with no state, so moving onto the entry below loads nothing.
 */
const quietly = (state: unknown, url: string) => History.prototype.replaceState.call(window.history, state, '', url);

/**
 * Makes the browser, phone and app Back key go up one screen inside a page that
 * has several screens at one address. While `deep`, one extra history entry
 * takes the Back press, so the page itself is never left or loaded again.
 *
 * `onBack` moves up one screen. Returns `leave`, which goes back to the page
 * the person came from, or opens `fallback` when there is none.
 */
export function useStepBack(deep: boolean, onBack: () => void) {
  const now = useRef({ deep, onBack });
  const leaving = useRef(false);
  const top = useRef<{ state: unknown; url: string } | null>(null);
  /** The entry below ours, as the router left it. */
  const base = useRef<{ state: unknown; url: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Runs after every render, so Back always acts on the screen that is showing.
  useEffect(() => {
    now.current = { deep, onBack };
    if (deep && !stepBack.held && !leaving.current) {
      // Already there after a page refresh.
      if (!window.history.state?.[MARK]) {
        const state = window.history.state;
        base.current = { state, url: window.location.href };
        quietly(null, window.location.href);
        window.history.pushState({ ...state, [MARK]: true }, '', window.location.href);
      }
      stepBack.held = true;
    }
    if (stepBack.held) top.current = { state: window.history.state, url: window.location.href };
  });

  useEffect(() => {
    const step = (event: Event) => {
      if (event.defaultPrevented || leaving.current || !now.current.deep) return;
      // An open box closes first; it listens for the same Back press or for Escape.
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      event.preventDefault();
      now.current.onBack();
    };
    const pop = () => {
      if (!stepBack.held) {
        // The page before is on its way, so it must not be opened a second time.
        if (leaving.current && timer.current) {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => { timer.current = null; leaving.current = false; }, 900);
        }
        return;
      }
      if (leaving.current || !now.current.deep) {
        // Now on the entry below: put it back as it was, and go on to the page before.
        stepBack.held = false;
        leaving.current = true;
        if (base.current) quietly(base.current.state, base.current.url);
        window.history.back();
        if (!timer.current) timer.current = setTimeout(() => { timer.current = null; leaving.current = false; }, 900);
        return;
      }
      // Stay here, exactly as the page was, and move up one screen instead.
      if (top.current) window.history.pushState(top.current.state, '', top.current.url);
      const press = new Event(BACK, { cancelable: true });
      window.dispatchEvent(press);
      if (!press.defaultPrevented) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    };
    window.addEventListener(BACK, step);
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener(BACK, step);
      window.removeEventListener('popstate', pop);
      if (timer.current) clearTimeout(timer.current);
      stepBack.held = false;
    };
  }, []);

  return useCallback((fallback: () => void) => {
    if (leaving.current) return;
    if (window.history.length <= (stepBack.held ? 2 : 1)) { fallback(); return; }
    leaving.current = true;
    // Nothing behind us: open the page by its address.
    timer.current = setTimeout(() => { timer.current = null; leaving.current = false; fallback(); }, 1200);
    window.history.back();
  }, []);
}
