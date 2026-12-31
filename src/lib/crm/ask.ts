/** One request to the office services. A refusal comes back as the words to show. */
export async function ask<T = any>(url: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  const form = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(url, { method, cache: 'no-store', ...(body === undefined ? {} : form ? { body: body as FormData } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
    .catch(() => { throw new Error('No connection. Please try again.'); });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json as T;
}
export const why = (error: unknown) => (error instanceof Error ? error.message : 'That did not work. Please try again.');
