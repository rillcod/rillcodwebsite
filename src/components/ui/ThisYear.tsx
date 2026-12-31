'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/**
 * The year now, on the visitor's own clock. Public pages are drawn once and kept, so a year worked out
 * on the server stays old after New Year. The first drawing is always the same, then the real year shows.
 */
export function ThisYear() {
  return <>{useSyncExternalStore(never, () => new Date().getFullYear(), () => 2026)}</>;
}
