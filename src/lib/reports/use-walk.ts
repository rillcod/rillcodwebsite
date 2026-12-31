import { useEffect, useState } from 'react';

/**
 * The list being walked through. A result can leave the list while it is open, as when a draft is
 * published in the list of drafts. Then the last list that held it is kept, so Back and Next still work.
 */
export function useWalk<T>(live: T[], isOpen: (one: T) => boolean, keyOf: (one: T) => string): { stops: T[]; at: number } {
  const [kept, setKept] = useState<T[]>([]);
  const here = live.findIndex(isOpen);
  const mark = here < 0 ? '' : live.map(keyOf).join();
  // Only when the list or the open one changes: a new array every time would never settle.
  useEffect(() => { if (mark) setKept(live); }, [mark]); // eslint-disable-line react-hooks/exhaustive-deps
  return here >= 0 ? { stops: live, at: here } : { stops: kept, at: kept.findIndex(isOpen) };
}
