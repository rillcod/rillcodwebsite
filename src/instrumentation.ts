/**
 * Next.js server instrumentation — runs once on server startup (not in the browser).
 * Used to bootstrap external integrations like R2 storage.
 * https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */
export async function register() {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        const { ensureR2Ready } = await import('@/lib/r2/client');
        await ensureR2Ready();
        const { readTermStarts } = await import('@/lib/server/term-starts');
        const { readOffice } = await import('@/lib/server/office');
        await Promise.all([readTermStarts(), readOffice()]);
        // A new address in Settings reaches every running copy within ten minutes.
        setInterval(() => { void readOffice(); }, 10 * 60_000).unref?.();
        // A date changed in Settings reaches every running copy of the app within the hour.
        setInterval(() => { void readTermStarts(); }, 60 * 60_000).unref?.();
    }
}
