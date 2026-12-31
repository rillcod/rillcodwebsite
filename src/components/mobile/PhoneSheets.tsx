'use client';

import { useEffect } from 'react';
import { openSheet } from '@/hooks/useBackCloses';
import { followFinger, pullDown } from '@/hooks/useSheetDrag';

/** The boxes globals.css shows as bottom sheets on a phone. Menus with their own gestures do not match. */
const BOX = '[class*="fixed"][class*="inset-0"][class*="items-center"][class*="justify-center"]:not([role="alertdialog"]):not(.loading-indicator):not([data-loading="true"])';

/** The box's own way out, so anything it asks before closing is still asked. */
export function closeButton(panel: ParentNode): HTMLButtonElement | null {
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
  return buttons.find((one) => /^(close|dismiss)\b/i.test(one.getAttribute('aria-label') ?? '')) ?? buttons.find((one) => /^(×|✕|close|cancel|not now)$/i.test(one.textContent?.trim() ?? '')) ?? null;
}

/**
 * Gives every box in the app the ways of a phone app: pull it down to close it, and Back closes it
 * instead of leaving the page. It presses the box's own Close button, so nothing is skipped.
 */
export default function PhoneSheets() {
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse) and (max-width: 767px)').matches) return;
    const open = new Map<Element, () => void>();
    let frame = 0;
    const look = () => {
      frame = 0;
      for (const [box, done] of open) if (!box.isConnected) { open.delete(box); done(); }
      for (const box of document.querySelectorAll<HTMLElement>(BOX)) {
        if (open.has(box) || !box.offsetHeight) continue;
        const panel = [...box.children].find((one): one is HTMLElement => one instanceof HTMLElement && !!closeButton(one));
        if (!panel) continue;
        const close = () => closeButton(panel)?.click();
        const stop = pullDown(panel, followFinger({ current: panel }, close));
        const gone = openSheet(close);
        open.set(box, () => { stop(); gone(); });
      }
    };
    const watch = new MutationObserver(() => { frame ||= requestAnimationFrame(look); });
    watch.observe(document.body, { childList: true, subtree: true });
    look();
    return () => { watch.disconnect(); cancelAnimationFrame(frame); for (const done of open.values()) done(); };
  }, []);
  return null;
}
