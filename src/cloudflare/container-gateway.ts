/// <reference types="@cloudflare/workers-types" />

/**
 * Thin Cloudflare Worker gateway that proxies all traffic to a Next.js
 * Container (full Node runtime). This avoids OpenNext's single-Worker
 * 64 MiB script limit for the full LMS.
 *
 * Type-checked by tsconfig.worker.json, not the Next build: the Workers globals it needs
 * (DurableObjectNamespace, ScheduledController, …) redefine fetch and Response, so pulling
 * them into the app program breaks every route that reads a JSON body.
 */
import { Container, getContainer } from "@cloudflare/containers";
import {
  canReplayContainerRequest,
  classifyContainerFailure,
} from "../lib/cloudflare/container-request-recovery";
import { cronAdmissionIntervalMs } from "../lib/operations/cron-registry";
import {
  apexRedirectResponse,
  freshPageScript,
  isCacheableVersionedAsset,
  isHumanBrowserNavigation,
  isPublicMarketingPageRequest,
  isPublicStaticFileRequest,
  isScannerProbeRequest,
  isVersionedAssetRequest,
  wantsFreshPage,
} from "../lib/cloudflare/static-asset-cache";

/** Public + secret keys forwarded into the Next.js container process. */
const CONTAINER_ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY",
  "NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY",
  "NEXT_PUBLIC_LIVEKIT_URL",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "NEXT_PUBLIC_SUMMER_SCHOOL_WHATSAPP_GROUP",
  "ENABLE_PAYMENTS",
  "LIVEKIT_URL",
  "R2_ENDPOINT",
  "R2_BUCKET_NAME",
  "R2_ACCESS_KEY_ID",
  "RESEND_FROM_EMAIL",
  "WHATSAPP_API_URL",
  "ADMIN_OPS_EMAIL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ACCESS_TOKEN",
  "PAYSTACK_SECRET_KEY",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "SENDPULSE_API_ID",
  "SENDPULSE_API_SECRET",
  "OPENROUTER_API_KEY",
  // The AI engine rotates across every Gemini key it can see, and each free key
  // carries its own quota. Only the first was forwarded here, so adding
  // GEMINI_API_KEY_2.._5 multiplied the quota in local dev and did nothing at
  // all in production — the container never received them.
  "GEMINI_API_KEY",
  "GEMINI_API_KEY_2",
  "GEMINI_API_KEY_3",
  "GEMINI_API_KEY_4",
  "GEMINI_API_KEY_5",
  "GEMINI_API_KEYS",
  "GROQ_API_KEY",
  "CEREBRAS_API_KEY",
  "HUGGINGFACE_API_KEY",
  // Workers AI is called over its REST API rather than a Worker binding,
  // because the Next app runs in the container and bindings live on the Worker.
  // Both must be forwarded or the free image and Whisper tiers are silently
  // absent in production while working perfectly in local dev — the same shape
  // of failure the Gemini keys above had.
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "R2_SECRET_ACCESS_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "VAPID_PRIVATE_KEY",
  "WHATSAPP_API_TOKEN",
  "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_PHONE_NUMBER_ID",
  "JAAS_APP_ID",
  "JAAS_KEY_ID",
  "JAAS_PRIVATE_KEY",
  "CRON_SECRET",
  "BILLING_CRON_SECRET",
  "BILLING_LINK_SECRET",
  "BILLING_LINK_LEGACY_UNTIL",
  "FIREBASE_SERVICE_ACCOUNT_JSON",
  // Parents in the office's Google Contacts.
  "GOOGLE_CONTACTS_CLIENT_ID",
  "GOOGLE_CONTACTS_CLIENT_SECRET",
  // Posts to our social media pages through Buffer.
  "BUFFER_API_KEY",
] as const;

type GatewayEnv = {
  NEXT_APP: DurableObjectNamespace<NextAppContainer>;
  CRON_SECRET?: string;
  BILLING_CRON_SECRET?: string;
  /** Must be exactly "true" before this Worker is allowed to fire any cron. */
  CLOUDFLARE_OWNS_CRON?: string;
} & Record<string, string | undefined>;

function containerEnvFromWorker(env: GatewayEnv): Record<string, string> {
  const out: Record<string, string> = {
    NODE_ENV: "production",
    PORT: "3000",
    HOSTNAME: "0.0.0.0",
  };
  for (const key of CONTAINER_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.length > 0) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Shared Next.js container instance.
 * One basic instance; background callbacks participate in idle shutdown.
 */
export class NextAppContainer extends Container {
  defaultPort = 3000;
  // The basic instance reserves 1 GiB. Hold for 60s across interactive bursts
  // so logged-in dashboard sessions do not suffer repeated cold starts while
  // still scaling down to zero shortly after traffic stops.
  sleepAfter = "60s";
  enableInternet = true;
  // Lightweight, database-free readiness endpoint so waitForPort() does not
  // trigger full homepage SSR on a 0.25 vCPU cold start.
  override pingEndpoint = "container.local/api/system/container-work";
  private readonly gatewayState: DurableObjectState;
  private readonly gatewayEnv: GatewayEnv;
  private activeGatewayRequests = 0;
  private startingCount = 0;
  private startingUntil = 0;
  private hasReachedHealthy = false;

  constructor(ctx: DurableObjectState<GatewayEnv>, env: GatewayEnv) {
    super(ctx, env);
    this.gatewayState = ctx;
    this.gatewayEnv = env;
    this.envVars = containerEnvFromWorker(env);
  }

  override onStart(): void {
    this.hasReachedHealthy = true;
    this.startingUntil = Math.max(this.startingUntil, Date.now() + 15_000);
    this.renewActivityTimeout();
    console.log("[NextAppContainer] started");
  }

  override onStop(): void {
    this.hasReachedHealthy = false;
    this.startingUntil = 0;
    console.log("[NextAppContainer] stopped");
  }

  override onError(error: unknown): void {
    console.error("[NextAppContainer] error", error);
  }

  private async isContainerBooting(): Promise<boolean> {
    if (this.startingCount > 0 || Date.now() < this.startingUntil) return true;
    if (typeof this.getState !== "function") return false;
    try {
      const state = await this.getState();
      if (state.status === "healthy") {
        this.hasReachedHealthy = true;
        return false;
      }
      if (
        state.status === "running" &&
        typeof state.lastChange === "number" &&
        Date.now() - state.lastChange < 45_000
      ) {
        return true;
      }
    } catch {
      // Ignore state read errors in mock or transient storage environments.
    }
    return false;
  }

  override async startAndWaitForPorts(
    portsOrArgs?: unknown,
    cancellationOptions?: unknown,
    startOptions?: unknown,
  ): Promise<void> {
    this.startingCount += 1;
    this.startingUntil = Math.max(this.startingUntil, Date.now() + 45_000);
    this.renewActivityTimeout();
    try {
      // Do not propagate a single request's abort signal into container startup:
      // if a browser tab refreshes mid-cold-start, the container must finish
      // reaching 'healthy' so the refreshed request succeeds immediately.
      if (
        typeof portsOrArgs === "object" &&
        portsOrArgs !== null &&
        !Array.isArray(portsOrArgs)
      ) {
        const opts = portsOrArgs as {
          ports?: number | number[];
          cancellationOptions?: {
            abort?: AbortSignal;
            instanceGetTimeoutMS?: number;
            portReadyTimeoutMS?: number;
            waitInterval?: number;
          };
          startOptions?: Record<string, unknown>;
        };
        const { abort: _ignoredAbort, ...restCancel } = opts.cancellationOptions ?? {};
        await super.startAndWaitForPorts({
          ...opts,
          cancellationOptions: {
            instanceGetTimeoutMS: 15_000,
            portReadyTimeoutMS: 35_000,
            waitInterval: 250,
            ...restCancel,
          },
        });
      } else {
        const cancelOpts = (cancellationOptions ?? {}) as {
          abort?: AbortSignal;
          instanceGetTimeoutMS?: number;
          portReadyTimeoutMS?: number;
          waitInterval?: number;
        };
        const { abort: _ignoredAbort, ...restCancel } = cancelOpts;
        await super.startAndWaitForPorts(
          portsOrArgs as number | number[] | undefined,
          {
            instanceGetTimeoutMS: 15_000,
            portReadyTimeoutMS: 35_000,
            waitInterval: 250,
            ...restCancel,
          },
          startOptions as Record<string, unknown> | undefined,
        );
      }
      this.hasReachedHealthy = true;
      this.startingUntil = Math.max(this.startingUntil, Date.now() + 15_000);
      this.renewActivityTimeout();
    } finally {
      this.startingCount = Math.max(0, this.startingCount - 1);
    }
  }

  override async onActivityExpired(): Promise<void> {
    // after() and loopback fan-out are invisible to the SDK's proxied-request
    // counter. Ask the same Node process before stopping it. Never start an
    // already sleeping container just to check for work.
    if (!this.ctx.container?.running) return;
    // Never stop the container while a gateway request or cold-start boot is in
    // progress: containerFetch() waits for startAndWaitForPorts() before
    // incrementing the SDK's internal inflightRequests counter.
    if (this.activeGatewayRequests > 0 || (await this.isContainerBooting())) {
      this.renewActivityTimeout();
      return;
    }
    const secret = this.gatewayEnv.CRON_SECRET || this.gatewayEnv.BILLING_CRON_SECRET;
    try {
      if (!secret) throw new Error('Background-work check requires the cron secret');
      const response = await this.ctx.container.getTcpPort(this.defaultPort).fetch(
        'http://container.local/api/system/container-work',
        { headers: { 'x-cron-secret': secret }, signal: AbortSignal.timeout(4_000) },
      );
      if (!response.ok) throw new Error(`Background-work check returned ${response.status}`);
      const state = await response.json() as { pending?: unknown };
      if (typeof state.pending !== 'number' || state.pending < 0) throw new Error('Invalid background-work state');
      if (state.pending > 0) {
        this.renewActivityTimeout();
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.toLowerCase().includes("not listening")) {
        if (this.activeGatewayRequests > 0 || (await this.isContainerBooting())) {
          this.renewActivityTimeout();
          return;
        }
        console.warn("[NextAppContainer] container not listening during background-work check, allowing stop", error);
        await super.onActivityExpired();
        return;
      }
      // An unreadable state is not evidence of idle. Surface the failure instead
      // of killing teaching/billing work; operational verification must catch it.
      console.error('[NextAppContainer] background-work check failed', error);
      this.renewActivityTimeout();
      return;
    }
    await super.onActivityExpired();
  }

  /**
   * The library normally starts a sleeping container inside containerFetch().
   * During the narrow stopped -> starting transition its transport can instead
   * return a raw 500 saying "consider calling start()". Intercept only those
   * library responses, wait for port 3000 once, and replay only read-only work.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("x-rillcod-warmup") === "1") {
      this.renewActivityTimeout();
      if (this.ctx.container?.running && this.hasReachedHealthy) {
        return new Response("warm", { status: 200, headers: { "cache-control": "no-store" } });
      }
      try {
        await this.startAndWaitForPorts({ ports: this.defaultPort });
        return new Response("warmed", { status: 200, headers: { "cache-control": "no-store" } });
      } catch (err) {
        console.warn("[NextAppContainer] warmup failed", err);
        return new Response("starting", { status: 202, headers: { "cache-control": "no-store" } });
      }
    }

    const admission = await this.admitCronRequest(request);
    if (admission.response) return admission.response;

    this.activeGatewayRequests += 1;
    this.renewActivityTimeout();

    const finish = async (response: Response) => {
      // A failed cold start must remain retryable at the next scheduler ping.
      if (admission.storageKey && response.status >= 500) {
        await this.gatewayState.storage.delete(admission.storageKey);
      }
      return response;
    };
    const replayRequest = canReplayContainerRequest(request) ? request.clone() : null;

    try {
      let response: Response;
      try {
        response = await this.containerFetch(request, this.defaultPort);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (classifyContainerFailure(500, message) === "retryable") {
          response = new Response(message, { status: 500 });
        } else {
          console.error("[NextAppContainer] proxy transport threw", error);
          return await finish(containerUnavailableResponse(request));
        }
      }

      const failure = await classifyContainerResponse(response);
      if (!failure) return await finish(response);

      const failureText = await response.clone().text().catch(() => "");
      console.warn("[NextAppContainer] intercepted container lifecycle response", {
        status: response.status,
        failure,
        method: request.method,
        pathname: new URL(request.url).pathname,
      });

      const isUnresponsivePort = failureText.toLowerCase().includes("not listening");
      // Only destroy when a previously healthy container stopped listening, not
      // while a cold start is still booting Next.js.
      const shouldDestroyWedge =
        isUnresponsivePort &&
        (this.hasReachedHealthy || !(await this.isContainerBooting()));

      if (failure !== "retryable" || !replayRequest) {
        if (failure === "retryable") {
          this.ctx.waitUntil(
            (async () => {
              try {
                if (shouldDestroyWedge) {
                  this.hasReachedHealthy = false;
                  await this.destroy().catch(() => {});
                }
                await this.startAndWaitForPorts({
                  ports: this.defaultPort,
                  cancellationOptions: {
                    instanceGetTimeoutMS: 15_000,
                    portReadyTimeoutMS: 35_000,
                    waitInterval: 250,
                  },
                });
              } catch (err) {
                console.error("[NextAppContainer] background start recovery failed", err);
              }
            })()
          );
        }
        return await finish(containerUnavailableResponse(request));
      }

      try {
        if (shouldDestroyWedge) {
          this.hasReachedHealthy = false;
          try {
            await this.destroy();
          } catch (destroyError) {
            console.warn("[NextAppContainer] failed to destroy unresponsive container", destroyError);
          }
        }

        await this.startAndWaitForPorts({
          ports: this.defaultPort,
          cancellationOptions: {
            abort: replayRequest.signal,
            instanceGetTimeoutMS: 15_000,
            portReadyTimeoutMS: 35_000,
            waitInterval: 250,
          },
        });

        // Rebuild the read-only request through the URL overload. Workers Request
        // carries incoming-CF metadata generics that are deliberately narrower
        // than the Container library's internal Request type.
        const retryResponse = await this.containerFetch(
          replayRequest.url,
          {
            method: replayRequest.method,
            headers: replayRequest.headers,
            signal: replayRequest.signal,
          },
          this.defaultPort,
        );
        if (!(await classifyContainerResponse(retryResponse))) return await finish(retryResponse);
      } catch (error) {
        console.error("[NextAppContainer] one-shot readiness recovery failed", error);
      }

      return await finish(containerUnavailableResponse(request));
    } finally {
      this.activeGatewayRequests = Math.max(0, this.activeGatewayRequests - 1);
      this.renewActivityTimeout();
    }
  }

  /**
   * Reject forged cron traffic and coalesce scheduler pings before either can
   * start the paid container. Durable Object storage survives scale-to-zero.
   */
  private async admitCronRequest(request: Request): Promise<{
    response?: Response;
    storageKey?: string;
  }> {
    const match = new URL(request.url).pathname.match(/^\/api\/cron\/([^/]+)\/?$/);
    if (!match) return {};

    const supplied = request.headers.get("x-cron-secret")
      || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
      || "";
    const accepted = [
      this.gatewayEnv.CRON_SECRET,
      this.gatewayEnv.BILLING_CRON_SECRET,
    ].some((secret) => Boolean(secret) && supplied === secret);

    if (!accepted) {
      return {
        response: Response.json(
          { error: "Unauthorized" },
          { status: 401, headers: { "cache-control": "no-store" } },
        ),
      };
    }

    const jobName = decodeURIComponent(match[1]);
    const intervalMs = cronAdmissionIntervalMs(jobName);
    if (!intervalMs) return {};
    // An authenticated operator can deliberately retry a recovered failure.
    // Normal schedulers never send this header, so it cannot defeat cost control
    // accidentally and no feature is permanently locked behind the cadence.
    if (request.headers.get("x-rillcod-cron-force") === "true") return {};

    const storageKey = `cron-admission:${jobName}`;
    const now = Date.now();
    const lastAdmittedAt = await this.gatewayState.storage.get<number>(storageKey);
    if (lastAdmittedAt && now - lastAdmittedAt < intervalMs) {
      return {
        response: Response.json(
          {
            success: true,
            skipped: true,
            reason: "scheduler_call_coalesced",
            nextEligibleAt: new Date(lastAdmittedAt + intervalMs).toISOString(),
          },
          {
            status: 202,
            headers: {
              "cache-control": "no-store",
              "x-rillcod-cron-state": "coalesced",
            },
          },
        ),
      };
    }

    await this.gatewayState.storage.put(storageKey, now);
    return { storageKey };
  }
}

async function classifyContainerResponse(response: Response) {
  if (response.status < 500) return null;
  try {
    return classifyContainerFailure(response.status, await response.clone().text());
  } catch {
    return null;
  }
}

function containerUnavailableResponse(request: Request): Response {
  const headers = new Headers({
    "cache-control": "no-store",
    "retry-after": "3",
    "x-rillcod-service-state": "starting",
  });
  const isDocument = request.headers.get("sec-fetch-dest") === "document";

  if (!isDocument) {
    headers.set("content-type", "application/json; charset=utf-8");
    return new Response(
      JSON.stringify({
        error: "Rillcod is starting. Please try again in a few seconds.",
        code: "SERVICE_STARTING",
        retryable: true,
      }),
      { status: 503, headers },
    );
  }

  headers.set("content-type", "text/html; charset=utf-8");
  const autoRefreshMeta =
    request.method.toUpperCase() === "GET"
      ? '\n    <meta http-equiv="refresh" content="3" />'
      : "";
  return new Response(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />${autoRefreshMeta}
    <title>Rillcod is starting</title>
    <style>
      :root{color-scheme:light dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif}
      body{min-height:100vh;margin:0;display:grid;place-items:center;background:#f5f7fb;color:#172033}
      main{width:min(34rem,calc(100% - 2rem));box-sizing:border-box;padding:2rem;border:1px solid #dce3ee;border-radius:1.25rem;background:#fff;box-shadow:0 18px 50px rgba(23,32,51,.1);text-align:center}
      .mark{display:grid;place-items:center;width:3rem;height:3rem;margin:0 auto 1rem;border-radius:1rem;background:#e8f1ff;color:#1261a6;font-weight:800}
      h1{margin:.25rem 0 .5rem;font-size:clamp(1.4rem,5vw,2rem)}p{margin:0 0 1.4rem;color:#526176;line-height:1.6}
      button{min-height:2.75rem;padding:.7rem 1.1rem;border:0;border-radius:.75rem;background:#1261a6;color:#fff;font:inherit;font-weight:700;cursor:pointer}
      @media(prefers-color-scheme:dark){body{background:#0d1420;color:#edf4ff}main{background:#141f2e;border-color:#2a3a50}.mark{background:#18395a;color:#b9dcff}p{color:#aebed2}}
    </style>
  </head>
  <body>
    <main role="status">
      <div class="mark" aria-hidden="true">R</div>
      <h1>Your workspace is starting</h1>
      <p>This normally takes only a few seconds. Your work is safe.</p>
      <button type="button" onclick="location.reload()">Try again</button>
    </main>
  </body>
</html>`,
    { status: 503, headers },
  );
}

/**
 * Cron expression → container route.
 *
 * These fire ONLY when `CLOUDFLARE_OWNS_CRON` is exactly "true" in wrangler.toml [vars].
 * Without that flag `scheduled()` is a no-op, so restoring a `[triggers]` block cannot by
 * itself start firing jobs.
 *
 * The flag exists because these routes are ALSO called by cron-job.org, which is the real
 * scheduler (see src/lib/operations/cron-registry.ts). Running both sends parents a second
 * copy of every invoice, billing and payment reminder — which is exactly what happened
 * between 2026-07-31 and 2026-08-04, when a `[triggers]` block sat live in wrangler.toml.
 *
 * To hand scheduling to Cloudflare: disable the cron-job.org entries FIRST, confirm they have
 * stopped, then add `[triggers]` and set CLOUDFLARE_OWNS_CRON = "true" in the same change.
 */
const CRON_PATHS: Record<string, string> = {
  "*/10 * * * *": "/api/cron/process-notifications",
  "*/15 * * * *": "/api/cron/live-session-reminders",
  "1-59/15 * * * *": "/api/cron/onboarding-sweep",
  "2-59/15 * * * *": "/api/cron/streak-reminder",
  "*/30 * * * *": "/api/cron/process-certificates",
  "15,45 * * * *": "/api/cron/receipt-sweep",
  "0 3 * * *": "/api/cron/integrity-sweep",
  "30 4 * * *": "/api/cron/academic-readiness",
  "5 5 * * 1": "/api/cron/term-scheduler",
  "0 6 * * *": "/api/cron/at-risk-students",
  "0 7 * * *": "/api/cron/invoice-reminders",
  "0 8 * * *": "/api/cron/billing-reminders",
  "0 9 * * *": "/api/cron/payment-reminders",
  "0 10 * * *": "/api/cron/school-report-readiness",
  "0 9 1 * *": "/api/cron/weekly-summary",
};

function appContainer(env: GatewayEnv) {
  return getContainer(env.NEXT_APP, "main");
}

export default {
  async fetch(request: Request, env: GatewayEnv, ctx: ExecutionContext): Promise<Response> {
    const redirect = apexRedirectResponse(request);
    if (redirect) return redirect;
    if (isScannerProbeRequest(request)) {
      return new Response("Not Found", {
        status: 404,
        headers: { "cache-control": "public, max-age=3600" },
      });
    }

    const cache = (caches as CacheStorage & { default: Cache }).default;

    if (isVersionedAssetRequest(request)) {
      // Cache hits never reach the Durable Object and cannot wake a sleeping app.
      const key = new Request(request.url, { method: 'GET' });
      try {
        const cached = await cache.match(key);
        if (cached) return cached;
      } catch (error) {
        console.warn('[gateway] static cache read failed', error);
      }
      const response = await appContainer(env).fetch(request);
      if (isCacheableVersionedAsset(response)) {
        ctx.waitUntil(cache.put(key, response.clone()).catch((error: unknown) => {
          console.warn('[gateway] static cache write failed', error);
        }));
      }
      return freshPageScript(request, response) ?? response;
    }

    if (isPublicStaticFileRequest(request)) {
      const key = new Request(request.url, { method: 'GET' });
      try {
        const cached = await cache.match(key);
        if (cached) return cached;
      } catch (error) {
        console.warn('[gateway] public static cache read failed', error);
      }
      const response = await appContainer(env).fetch(request);
      if (response.status === 200 && !response.headers.has('set-cookie')) {
        const headers = new Headers(response.headers);
        headers.set('cache-control', 'public, max-age=86400, stale-while-revalidate=604800');
        headers.delete('vary');
        const toCache = new Response(response.clone().body, { status: 200, headers });
        ctx.waitUntil(cache.put(key, toCache).catch((error: unknown) => {
          console.warn('[gateway] public static cache write failed', error);
        }));
      }
      return response;
    }

    if (isPublicMarketingPageRequest(request)) {
      const key = new Request(request.url, { method: 'GET', headers: { accept: 'text/html' } });
      try {
        const cached = wantsFreshPage(request) ? undefined : await cache.match(key);
        if (cached) {
          if (isHumanBrowserNavigation(request)) {
            ctx.waitUntil(
              appContainer(env).fetch(
                new Request('http://container.local/api/system/container-work', {
                  method: 'GET',
                  headers: { 'x-rillcod-warmup': '1' },
                }),
              ).catch(() => {}),
            );
          }
          const outHeaders = new Headers(cached.headers);
          outHeaders.set('cache-control', 'private, no-cache, no-store, max-age=0, must-revalidate');
          outHeaders.set('x-rillcod-edge-cache', 'HIT');
          return new Response(cached.body, { status: cached.status, headers: outHeaders });
        }
      } catch (error) {
        console.warn('[gateway] marketing cache read failed', error);
      }

      const response = await appContainer(env).fetch(request);
      if (
        response.status === 200 &&
        !response.headers.has('set-cookie') &&
        !response.headers.has('x-rillcod-service-state') &&
        (response.headers.get('content-type') ?? '').includes('text/html')
      ) {
        const headers = new Headers(response.headers);
        headers.set('cache-control', 'public, max-age=180, stale-while-revalidate=1800');
        headers.delete('vary');
        const cacheableResponse = new Response(response.clone().body, {
          status: response.status,
          headers,
        });
        ctx.waitUntil(cache.put(key, cacheableResponse).catch((error: unknown) => {
          console.warn('[gateway] marketing cache write failed', error);
        }));
      }
      return response;
    }

    return appContainer(env).fetch(request);
  },

  async scheduled(controller: ScheduledController, env: GatewayEnv): Promise<void> {
    // Guard: cron-job.org owns scheduling unless this is explicitly flipped. Firing without it
    // double-sends the reminder emails that go to parents. See CRON_PATHS above.
    if (env.CLOUDFLARE_OWNS_CRON !== "true") {
      console.warn(
        "[gateway] ignoring cron",
        controller.cron,
        "— CLOUDFLARE_OWNS_CRON is not \"true\". cron-job.org is the scheduler; " +
          "firing here as well would double-send parent emails.",
      );
      return;
    }

    const path = CRON_PATHS[controller.cron];
    if (!path) {
      console.warn("[gateway] no route mapping for cron", controller.cron);
      return;
    }
    const secret = env.CRON_SECRET || env.BILLING_CRON_SECRET || "";
    const url = new URL(path, "http://container.local");
    const headers = new Headers({ "x-cron-secret": secret });
    if (secret) headers.set("authorization", `Bearer ${secret}`);
    const res = await appContainer(env).fetch(
      new Request(url.toString(), { method: "GET", headers }),
    );
    console.log("[gateway] cron", controller.cron, path, res.status);
  },
};
