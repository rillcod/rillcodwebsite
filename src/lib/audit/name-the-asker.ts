/**
 * The server saves with its own key, so the database cannot see who pressed the button.
 * Every save made with that key is sent with the id of the signed-in person, in one place,
 * and the recorder in the database writes it down.
 *
 * Only a person the login service has just confirmed is named. A made-up cookie names nobody.
 */
export const ASKER = 'x-rillcod-actor';
const MOST = 5_000;

const subjectOf = (token: string): string | null => {
  try { return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')).sub ?? null; } catch { return null; }
};

/** The login token out of the cookies, which the browser keeps in one piece or several. */
export function tokenFromCookies(cookies: ReadonlyArray<{ name: string; value: string }>): string | null {
  const parts = cookies.map((c) => ({ at: /^sb-.+-auth-token(?:\.(\d+))?$/.exec(c.name), value: c.value })).filter((c) => c.at && c.value).sort((a, b) => Number(a.at![1] ?? 0) - Number(b.at![1] ?? 0));
  const whole = parts.map((c) => c.value).join('');
  if (!whole) return null;
  try {
    const text = whole.startsWith('base64-') ? Buffer.from(whole.slice(7), 'base64url').toString('utf8') : whole.startsWith('%') ? decodeURIComponent(whole) : whole;
    const saved = JSON.parse(text);
    return (Array.isArray(saved) ? saved[0] : saved?.access_token) ?? null;
  } catch { return null; }
}

export function nameTheAsker(real: typeof fetch, at: { url: string; serverKey: string }, tokenNow: () => Promise<string | null>): typeof fetch {
  const base = at.url.replace(/\/$/, ''), confirmed = new Map<string, string>();
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(base)) return real(input, init);
    const path = url.slice(base.length), method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

    if (path.startsWith('/auth/v1/user') && method === 'GET') {
      const answer = await real(input, init);
      const token = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('authorization')?.replace(/^Bearer /i, '');
      const who = answer.ok && token ? subjectOf(token) : null;
      if (token && who) { confirmed.delete(token); confirmed.set(token, who); if (confirmed.size > MOST) confirmed.delete(confirmed.keys().next().value!); }
      return answer;
    }
    if (!path.startsWith('/rest/v1/') || method === 'GET' || method === 'HEAD') return real(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete(ASKER);
    if (headers.get('apikey') === at.serverKey) {
      const token = await tokenNow().catch(() => null), who = token ? confirmed.get(token) : undefined;
      if (who) headers.set(ASKER, who);
    }
    return real(input, { ...init, headers });
  };
}
