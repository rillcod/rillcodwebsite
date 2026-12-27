'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { XMarkIcon } from '@/lib/icons';

/** The one small window used on the People pages: from the bottom on a phone, in the middle on a computer. */
export function Sheet({ title, note, onClose, children, foot, above = false }: {
  title: string; note?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode;
  /** Opened from inside another window. */
  above?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      // Only the window on top closes.
      if (event.key === 'Escape' && [...document.querySelectorAll('[role=dialog]')].at(-1) === box.current) onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return (
    <div className={`mobile-native-dialog fixed inset-0 flex items-end justify-center bg-black/60 sm:items-center sm:p-4 ${above ? 'z-[70]' : 'z-[60]'}`} onClick={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-foreground shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="break-words text-lg font-bold">{title}</h2>
            {note && <div className="break-words text-sm text-muted-foreground">{note}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label={`Close ${title}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"><XMarkIcon aria-hidden="true" className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">{children}</div>
        {foot && <div className="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{foot}</div>}
      </div>
    </div>
  );
}
