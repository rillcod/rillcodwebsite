/** Set by the page itself when it finds it is an old copy. Pages are then read fresh, not from the edge. */
const FRESH_COOKIE = 'rc_fresh';

export function wantsFreshPage(request: Request): boolean {
  return /(?:^|;\s*)rc_fresh=1\b/.test(request.headers.get('cookie') ?? '');
}

/**
 * After a go-live, a public page kept at the edge or on a phone may ask for a script the new version
 * no longer has, and the visitor saw "This page couldn't load". The answer to that script is one that
 * opens the page again, fresh. Once a minute at most, so a file that is truly missing cannot loop.
 * Only for public pages: a dashboard may hold typed work, and it has its own notice with a button.
 */
export function freshPageScript(request: Request, response: Response): Response | null {
  if (response.status !== 404 || !new URL(request.url).pathname.endsWith('.js')) return null;
  const from = request.headers.get('referer');
  if (!from || !URL.canParse(from)) return null;
  const page = new URL(from);
  if (page.origin !== new URL(request.url).origin || !PUBLIC_MARKETING_PATHS.has(page.pathname.replace(/(.)\/$/, '$1'))) return null;
  return new Response(
    `(function(){if(document.cookie.indexOf('${FRESH_COOKIE}=1')>-1)return;document.cookie='${FRESH_COOKIE}=1;path=/;max-age=60;samesite=lax';if(document.cookie.indexOf('${FRESH_COOKIE}=1')>-1)location.reload()})();`,
    { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' } },
  );
}

/** Only Next's versioned build assets are eligible; never HTML, APIs or user uploads. */
export function isVersionedAssetRequest(request: Request): boolean {
  const url = new URL(request.url);
  return request.method === 'GET' && url.pathname.startsWith('/_next/static/')
    && !request.headers.has('range');
}

export function isCacheableVersionedAsset(response: Response): boolean {
  const control = response.headers.get('cache-control') ?? '';
  return response.status === 200 && !response.headers.has('set-cookie')
    && /\bimmutable\b/i.test(control) && /\bpublic\b/i.test(control)
    && !/\b(private|no-store|no-cache)\b/i.test(control)
    && !(response.headers.get('vary') ?? '').includes('*');
}

/**
 * Redirect bare apex rillcod.com -> www.rillcod.com at the Worker edge so
 * apex hits never wake a sleeping container just to receive a 301 redirect.
 */
export function apexRedirectResponse(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  if (url.hostname.toLowerCase() !== 'rillcod.com') return null;
  url.hostname = 'www.rillcod.com';
  return Response.redirect(url.toString(), 301);
}

const SCANNER_PATH_PREFIXES = [
  '/.env',
  '/.git/',
  '/wp-admin',
  '/wp-content',
  '/wp-includes',
  '/wp-login.php',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/pma',
  '/cgi-bin/',
  '/vendor/phpunit',
  '/actuator/',
] as const;

/**
 * Reject automated vulnerability scanner probes at the Worker edge so 24/7
 * bot traffic cannot wake the paid container just to render a Next.js 404.
 */
export function isScannerProbeRequest(request: Request): boolean {
  const pathname = new URL(request.url).pathname.toLowerCase();
  if (pathname === '/.git' || pathname.endsWith('.php') || pathname.endsWith('.asp') || pathname.endsWith('.aspx')) {
    return true;
  }
  return SCANNER_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

const PUBLIC_STATIC_EXACT_PATHS = new Set([
  '/favicon.ico',
  '/manifest.json',
  '/robots.txt',
  '/sitemap.xml',
  '/apple-touch-icon.png',
  '/icon.svg',
]);

/** Static files in `public/` safe to cache at the Cloudflare edge without waking the container. */
export function isPublicStaticFileRequest(request: Request): boolean {
  if (request.method !== 'GET' || request.headers.has('range')) return false;
  const { pathname } = new URL(request.url);
  return pathname.startsWith('/images/') || PUBLIC_STATIC_EXACT_PATHS.has(pathname);
}

export const PUBLIC_MARKETING_PATHS = new Set([
  '/',
  '/about',
  '/programs',
  '/curriculum',
  '/pricing',
  '/contact',
  '/events',
  '/student-projects',
  '/team',
  '/careers',
  '/faq',
  '/testimonials',
  '/gallery',
  '/privacy-policy',
  '/terms-of-service',
  '/login',
  '/student-registration',
  '/school-registration',
]);

/** True when a request carries a Supabase session or Rillcod dashboard gate cookie. */
export function hasSupabaseSessionCookie(request: Request): boolean {
  const cookie = request.headers.get('cookie') ?? '';
  if (!cookie) return false;
  return /\bsb-[a-z0-9_-]*-auth-token\b/i.test(cookie) || /\brillcod_dash_gate\b/.test(cookie);
}

/**
 * Anonymous HTML GET requests to public marketing pages that can be served
 * directly from Cloudflare Edge Cache without waiting for a container cold boot.
 */
export function isPublicMarketingPageRequest(request: Request): boolean {
  if (request.method !== 'GET') return false;
  if (request.headers.has('range') || request.headers.has('authorization')) return false;
  if (hasSupabaseSessionCookie(request)) return false;

  const url = new URL(request.url);
  if (
    request.headers.has('rsc') ||
    request.headers.has('next-router-prefetch') ||
    url.searchParams.has('_rsc')
  ) {
    return false;
  }

  const normalizedPath =
    url.pathname.length > 1 && url.pathname.endsWith('/')
      ? url.pathname.slice(0, -1)
      : url.pathname;

  if (!PUBLIC_MARKETING_PATHS.has(normalizedPath)) return false;

  if (normalizedPath === '/login') {
    if (
      url.searchParams.get('clear') === '1' ||
      url.searchParams.get('signed_out') === '1' ||
      url.searchParams.get('session_expired') === '1' ||
      url.searchParams.has('account_error')
    ) {
      return false;
    }
  }

  return true;
}

const NON_HUMAN_UA_RE =
  /bot|crawler|spider|slurp|facebookexternalhit|whatsapp|twitterbot|slackbot|discordbot|linkedinbot|curl|wget|python|headless|uptimerobot/i;

/** True for interactive browser document navigations (excluding bots/monitors). */
export function isHumanBrowserNavigation(request: Request): boolean {
  if (request.method !== 'GET') return false;
  const ua = request.headers.get('user-agent') ?? '';
  if (NON_HUMAN_UA_RE.test(ua)) return false;

  const secFetchMode = request.headers.get('sec-fetch-mode');
  const secFetchDest = request.headers.get('sec-fetch-dest');
  const accept = request.headers.get('accept') ?? '';
  return secFetchMode === 'navigate' || secFetchDest === 'document' || accept.includes('text/html');
}
