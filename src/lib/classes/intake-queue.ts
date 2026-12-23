/**
 * Pass-around check-ins are kept on the phone AND in the database, so a lost,
 * refreshed or second phone still has every name.
 */
export type QueueEntry = { localId: string; synced?: boolean; [key: string]: unknown };

/** Joins what this phone holds with what the database holds. */
export function mergeQueues<T extends QueueEntry>(local: readonly T[], server: readonly T[], removed: ReadonlySet<string>): T[] {
  const onServer = new Set(server.map((e) => e.localId));
  // Sent before but gone from the database: another phone saved or removed it.
  const kept = local.filter((e) => !e.synced || onServer.has(e.localId))
    .map((e) => (onServer.has(e.localId) ? { ...e, synced: true } : e));
  const have = new Set(kept.map((e) => e.localId));
  return [...kept, ...server.filter((e) => !have.has(e.localId) && !removed.has(e.localId)).map((e) => ({ ...e, synced: true }))];
}
