'use client';

import { useEffect, useRef, type RefObject } from 'react';

type Sheet = {
  /** How far the finger has pulled it down, in pixels. */
  onMove: (down: number) => void;
  /** The finger let go. True when it was pulled far or fast enough to close. */
  onLetGo: (close: boolean) => void;
};
/** Parts that need the finger for themselves. */
const KEEPS = 'input[type="range"], select, textarea, canvas, iframe, [data-no-drag]';

/** A quarter of the way, or a quick flick, closes it. */
export const pulledEnough = (down: number, height: number, speed: number) => down > 24 && (speed > 0.5 || (down > Math.max(48, Math.min(160, height * 0.25)) && speed > -0.2));

/**
 * Pull a sheet down with a finger from anywhere on it, as phone apps do. A list inside still scrolls:
 * the sheet only follows the finger when the list is already at its top. Returns how to stop.
 */
export function pullDown(el: HTMLElement, sheet: Sheet): () => void {
  let start: { x: number; y: number; list: HTMLElement | null } | null = null;
  let pulling = false, down = 0, marks: Array<[number, number]> = [];
  const listAt = (from: HTMLElement | null) => {
    for (let at = from; at && el.contains(at); at = at.parentElement) if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    return null;
  };
  const begin = (event: TouchEvent) => {
    const from = event.target as HTMLElement;
    pulling = false;
    start = event.touches.length === 1 && !from.closest?.(KEEPS) ? { x: event.touches[0].clientX, y: event.touches[0].clientY, list: listAt(from) } : null;
  };
  const move = (event: TouchEvent) => {
    if (!start) return;
    const { clientX, clientY } = event.touches[0], x = clientX - start.x, y = clientY - start.y;
    if (!pulling) {
      if (Math.abs(x) < 6 && Math.abs(y) < 6) return;
      if (y <= 0 || Math.abs(x) > y || (start.list && start.list.scrollTop > 0) || !event.cancelable) { start = null; return; }
      pulling = true; marks = []; start.y = clientY;
    }
    event.preventDefault();
    down = Math.max(0, clientY - start.y);
    marks = [...marks, [event.timeStamp, clientY] as [number, number]].filter(([when]) => event.timeStamp - when < 100);
    sheet.onMove(down);
  };
  const end = (event: TouchEvent) => {
    if (!pulling) { start = null; return; }
    pulling = false; start = null;
    const first = marks[0], last = marks[marks.length - 1];
    const speed = first && last && last[0] > first[0] ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
    sheet.onLetGo(event.type === 'touchend' && pulledEnough(down, el.offsetHeight, speed));
    down = 0;
  };
  el.addEventListener('touchstart', begin, { passive: true });
  el.addEventListener('touchmove', move, { passive: false });
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  return () => { el.removeEventListener('touchstart', begin); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
}

/** The same, for a sheet drawn by React. */
export function useSheetDrag(box: RefObject<HTMLElement | null>, on: boolean, sheet: Sheet) {
  const latest = useRef(sheet);
  useEffect(() => { latest.current = sheet; });
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    return pullDown(el, { onMove: (down) => latest.current.onMove(down), onLetGo: (close) => latest.current.onLetGo(close) });
  }, [box, on]);
}

/** For a box with no animation of its own: it follows the finger, then slides away or springs back. */
export function followFinger(box: RefObject<HTMLElement | null>, close: () => void): Sheet {
  const put = (down: number, ms: number) => { const el = box.current; if (!el) return; el.style.transition = ms ? `transform ${ms}ms ease-out` : 'none'; el.style.transform = down ? `translateY(${down}px)` : ''; };
  return {
    onMove: (down) => put(down, 0),
    onLetGo: (shut) => {
      if (!shut) { put(0, 160); return; }
      put((box.current?.offsetHeight ?? 600) + 40, 160);
      setTimeout(() => { close(); requestAnimationFrame(() => put(0, 0)); }, 150);
    },
  };
}
