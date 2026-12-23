/** Page through a Supabase query until all rows are loaded (PostgREST default cap is 1000). */
export async function fetchAllSupabaseRows<T>(
  loadPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  maxPages = 500,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const result = await loadPage(from, from + pageSize - 1);
    if (result.error) return { data: rows, error: result.error };
    const batch = result.data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) return { data: rows, error: null };
  }
  return { data: rows, error: { message: 'Query pagination exceeded the safety page count.' } };
}

/**
 * Read rows for a long list of ids. Every id travels in the request address, and
 * somewhere above 300 of them the database API refuses it, so ask in parts.
 */
export async function fetchRowsByIds<T>(
  ids: readonly string[],
  query: (batch: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  batchSize = 150,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const unique = [...new Set(ids)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += batchSize) batches.push(unique.slice(i, i + batchSize));
  const results = await Promise.all(batches.map((batch) => query(batch)));
  const failed = results.find((r) => r.error);
  return {
    data: failed ? [] : results.flatMap((r) => (r.data ?? []) as T[]),
    error: failed?.error ?? null,
  };
}
