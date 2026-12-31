'use client';

import { useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useBackCloses } from '@/hooks/useBackCloses';
import { followFinger, useSheetDrag } from '@/hooks/useSheetDrag';

/** Every job in the list looks like something to press, whatever its page gave it. */
const JOBS = "[&>:is(a,button)]:flex [&>:is(a,button)]:min-h-12 [&>:is(a,button)]:w-full [&>:is(a,button)]:items-center [&>:is(a,button)]:gap-3 [&>:is(a,button)]:rounded-xl [&>:is(a,button)]:border [&>:is(a,button)]:border-border [&>:is(a,button)]:bg-card [&>:is(a,button)]:px-3 [&>:is(a,button)]:py-2 [&>:is(a,button)]:text-left [&>:is(a,button)]:text-sm [&>:is(a,button)]:font-semibold [&>:is(a,button):hover]:border-primary/60 [&>:is(a,button):hover]:bg-primary/5 [&>:is(a,button)]:after:ml-auto [&>:is(a,button)]:after:text-lg [&>:is(a,button)]:after:leading-none [&>:is(a,button)]:after:text-muted-foreground [&>:is(a,button)]:after:content-['›']";

/**
 * A button that opens a short list of actions. It opens above everything on the page, so a card or a
 * scrolling row can never cut it off: at the bottom on a phone, under the button on a wide screen.
 * Pressing outside, Escape, Back, a pull down or any action closes it. Put data-stay on a part that should not close it.
 */
export function MoreMenu({ label, className, wide = 'sm:w-60', children }: { label: ReactNode; className: string; /** Width on a wide screen. */ wide?: string; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [shown, setShown] = useState(false);
  const shut = () => box.current?.close();
  const onLinkPress = useBackCloses(shown, shut);
  useSheetDrag(box, shown, followFinger(box, shut));
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const menu = box.current;
    if (!menu) return;
    const at = event.currentTarget.getBoundingClientRect();
    menu.showModal();
    setShown(true);
    // The list itself takes the focus, so the first job does not look chosen.
    menu.focus();
    if (window.innerWidth < 640) return;
    const size = menu.getBoundingClientRect();
    menu.style.setProperty('--menu-left', `${Math.max(8, Math.min(at.right - size.width, window.innerWidth - size.width - 8))}px`);
    menu.style.setProperty('--menu-top', `${Math.max(8, Math.min(at.bottom + 6, window.innerHeight - size.height - 8))}px`);
  };
  const press = (event: MouseEvent<HTMLDialogElement>) => {
    const on = event.target as HTMLElement;
    if (on === box.current || (on.closest('a, button, label') && !on.closest('[data-stay]'))) box.current?.close();
  };
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-controls={id} onClick={open} className={className}>{label}</button>
      <dialog
        ref={box} id={id} tabIndex={-1} aria-label={typeof label === 'string' ? label : 'More'} onClickCapture={onLinkPress} onClick={press} onClose={() => setShown(false)}
        style={{ '--menu-left': '8px', '--menu-top': '8px' } as CSSProperties}
        className={`fixed inset-x-3 outline-none bottom-[calc(0.75rem+env(safe-area-inset-bottom))] top-auto m-0 max-h-[75dvh] w-auto max-w-none overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40 sm:bottom-auto sm:left-[var(--menu-left)] sm:right-auto sm:top-[var(--menu-top)] sm:rounded-xl sm:backdrop:bg-transparent ${wide}`}
      >
        <div aria-hidden className="flex justify-center pt-2.5 sm:hidden"><span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" /></div>
        <div className={`${JOBS} space-y-1.5 p-2 max-sm:[&_a]:min-h-12 max-sm:[&_a]:text-base max-sm:[&_button]:min-h-12 max-sm:[&_button]:text-base`}>{children}</div>
      </dialog>
    </>
  );
}
