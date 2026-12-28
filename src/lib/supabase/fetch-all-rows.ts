/** Page through a Supabase query until all rows are loaded (PostgREST default cap is 1000). */
export async function fetchAllSupabaseRows<T>(
  loadPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  maxPages = 500,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    // Without a fixed order the database may repeat one row and skip another between pages.
    const query = loadPage(from, from + pageSize - 1) as any;
    const result: { data: T[] | null; error: { message: string } | null } = await (typeof query?.order === 'function' ? query.order('id', { ascending: true }) : query);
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

/**
 * Await a list query and get every row, not just the database's first 1,000.
 * `.limit(5000)` does not help on its own: the server still stops at 1,000 and
 * gives no error, which is how learners and records went missing from lists.
 *
 *   const { data, error } = await allRows(db.from('portal_users').select('id').eq('role', 'student'));
 *
 * Rows are also ordered by id last, so no row is skipped or repeated between pages.
 * Only for tables that have an `id` column. The query's own `count` is kept.
 */
export async function allRows<R extends { data: any; error: any }>(query: PromiseLike<R>, pageSize = 1000, /** A column that tells rows apart, for a table without an id. */ key = 'id'): Promise<R> {
  const builder = query as any;
  if (typeof builder.range !== 'function' || typeof builder.order !== 'function') return query;
  const ordered = builder.order(key, { ascending: true });
  const rows: unknown[] = [];
  for (let from = 0; ; from += pageSize) {
    const result = (await ordered.range(from, from + pageSize - 1)) as R;
    // Half a list looks complete, so a failed page fails the whole read.
    if (result.error) return { ...result, data: null };
    const batch = Array.isArray(result.data) ? result.data : [];
    rows.push(...batch);
    if (batch.length < pageSize) return { ...result, data: rows };
  }
}
