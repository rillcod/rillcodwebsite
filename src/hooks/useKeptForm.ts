'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const DAYS = 14 * 24 * 60 * 60 * 1000;

/** Reads a form kept on this device. Nothing comes back when it is old, broken or empty. */
export function readKept<T extends object>(key: string, now = Date.now()): Partial<T> | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const at = typeof raw.at === 'number' ? raw.at : now;
    const form = 'form' in raw && raw.form ? raw.form : raw;
    if (now - at > DAYS) { localStorage.removeItem(key); return null; }
    return form as Partial<T>;
  } catch { return null; }
}

/**
 * Keeps what a person typed on their own device until the form is sent, so a closed page or a failed
 * payment never means typing it all again. `typed` says whether there is anything worth keeping.
 */
export function useKeptForm<T extends object>(key: string, form: T, options: {
  restore: (kept: Partial<T>) => void;
  typed: (form: Partial<T>) => boolean;
  /** Never kept, such as an agreement the person must give again. */
  leaveOut?: readonly (keyof T)[];
  off?: boolean;
}) {
  const [kept, setKept] = useState(false);
  const ready = useRef(false);
  const opts = useRef(options);
  opts.current = options;

  useEffect(() => {
    const old = readKept<T>(key);
    if (old && opts.current.typed(old)) { opts.current.restore(old); setKept(true); }
    ready.current = true;
  }, [key]);

  useEffect(() => {
    if (options.off || !ready.current) return;
    const timer = window.setTimeout(() => {
      try {
        if (!opts.current.typed(form)) { localStorage.removeItem(key); return; }
        const copy = { ...form };
        for (const k of opts.current.leaveOut ?? []) delete copy[k];
        localStorage.setItem(key, JSON.stringify({ at: Date.now(), form: copy }));
      } catch { /* A phone that blocks storage still gets a working form. */ }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [form, key, options.off]);

  const forget = useCallback(() => {
    setKept(false);
    try { localStorage.removeItem(key); } catch { /* Nothing was kept. */ }
  }, [key]);

  return { kept, forget };
}
