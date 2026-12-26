import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { queueService } from '@/services/queue.service';
import { notificationsService } from '@/services/notifications.service';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { publishDueNewsletters } from '@/lib/newsletters/push';
import { processWhatsAppOutbox } from '@/lib/whatsapp/send';
import { sendStoredEmails } from '@/lib/communication/stored-emails';
import { runCommunicationFollowup } from '@/lib/communication/followup-runner';

import { loadOfficeAutomationControls, type OfficeAutomationControls } from '@/lib/communication/automation-controls';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
import { recordDeadLetter } from '@/lib/operations/dead-letter';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function handleRequest(req: Request) {
    if (!isValidCronSecret(extractCronSecret(req))) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    let controls: OfficeAutomationControls | null = null;
    try {
        controls = await loadOfficeAutomationControls(admin as any);
    } catch (err) {
        // Fail closed for governed automation while leaving transactional delivery alive.
        console.error('[process-notifications] office automation controls unavailable:', err);
    }


    // Piggyback: publish any newsletters whose scheduled time has passed. Best-effort — never
    // let it block the notification queue. Avoids needing a separate cron entry.
    let newslettersPublished = 0;
    if (controls?.marketing_enabled && controls.newsletter_auto_publish_enabled) try {
        newslettersPublished = (await publishDueNewsletters(admin)).count;
    } catch (err) {
        console.error('[process-notifications] newsletter publish sweep failed:', err);
    }

    let whatsapp = { processed: 0, sent: 0, retried: 0, failed: 0, cancelled: 0, unavailable: false };
    try {
        whatsapp = await processWhatsAppOutbox(admin, 25, { marketingEnabled: controls?.marketing_enabled === true });
    } catch (err) {
        console.error('[process-notifications] WhatsApp outbox sweep failed:', err);
    }

    // The cost-aware gateway admits this sweep every ten minutes. Drain a
    // larger bounded batch so coalescing scheduler pings never sacrifices
    // delivery throughput or leaves ordinary bursts waiting for another run.
    const batchSize = 25;
    let processed = 0;
    let communicationFollowup = { success: true, checked: 0, reminded: 0, escalated: 0, failures: [] as string[] };
    if (controls?.customer_followup_enabled) try {
        communicationFollowup = await runCommunicationFollowup(admin);
    } catch (err) {
        communicationFollowup.success = false;
        communicationFollowup.failures.push('runner_failed');
        console.error('[process-notifications] communication follow-up sweep failed:', err);
    }

    let failed = 0;
    // The three sweeps above each survive their own failure; this loop did not,
    // and it is the only one that depends on Redis. When the Upstash database
    // behind UPSTASH_REDIS_REST_URL stopped resolving, popNotification threw
    // out of the whole handler — so newsletters, the WhatsApp outbox and the
    // follow-up runner all did their work and the job was still recorded as a
    // failure, leaving last_success_at 150 hours old and this route 500ing.
    // A queue that cannot be reached is a degraded run, not a failed one.
    let queueUnavailable: string | null = null;

    try {
    for (let i = 0; i < batchSize; i++) {
        const job = await queueService.popNotification();
        if (!job) break;

        try {
            if (job.type === 'email') {
                if (job.payload?.external === true) {
                    const { external: _external, ...payload } = job.payload;
                    await notificationsService.sendExternalEmail(payload);
                } else {
                    await notificationsService.sendEmail(job.userId, job.payload);
                }
            } else {
                // Req 14: only 'email' jobs are supported — discard anything else
                const deadLetterId = await recordDeadLetter({
                    source: 'notification_queue', jobType: String((job as any).type), originalJobId: job.id,
                    userId: job.userId, payload: job.payload, error: `Unsupported notification job type: ${String((job as any).type)}`, attempts: job.attempts,
                });
                if (!deadLetterId) throw new Error(`Unsupported job ${job.id} could not be preserved for recovery.`);
                failed++;
                console.warn(`[process-notifications] Moved unsupported job type "${(job as any).type}" to recovery (id: ${job.id})`);
                continue;
            }
            processed++;
        } catch (err) {
            console.error(`Failed job ${job.id}:`, err);
            failed++;
            if (job.attempts < 3) {
                await queueService.queueNotification(job.userId, 'email', job.payload, job.attempts + 1);
            } else {
                const deadLetterId = await recordDeadLetter({
                    source: 'notification_queue', jobType: job.type, originalJobId: job.id,
                    userId: job.userId, payload: job.payload, error: err instanceof Error ? err.message : String(err), attempts: job.attempts + 1,
                });
                if (!deadLetterId) throw new Error(`Failed job ${job.id} could not be preserved for recovery.`);
            }
        }
    }
    } catch (err) {
        // Named rather than swallowed: "queueUnavailable: fetch failed" points at
        // the Redis credentials, where a bare success would hide that email
        // delivery has stopped entirely.
        queueUnavailable = err instanceof Error ? err.message : String(err);
        console.error('[process-notifications] notification queue unreachable:', err);
    }

    // Emails put aside while the queue could not be reached.
    let stored = { sent: 0, failed: 0 };
    try {
        stored = await sendStoredEmails(admin as any, async (userId, payload) => {
            const { external, ...email } = payload as any;
            if (external === true || !userId) await notificationsService.sendExternalEmail(email);
            else await notificationsService.sendEmail(userId, email);
        });
        processed += stored.sent;
    } catch (err) {
        console.error('[process-notifications] stored emails could not be sent:', err);
    }

    let remaining: number | null = null;
    try {
        remaining = await queueService.getQueueLength();
    } catch {
        // Same store, same outage — asking again cannot succeed, and this call
        // sat outside the loop where it would have thrown past the catch above.
        remaining = null;
    }

    return NextResponse.json({
        success: true,
        processed,
        failed,
        newslettersPublished,
        whatsapp,
        communicationFollowup,
        queueUnavailable,
        stored,
        remaining,
    });
}

export async function GET(req: Request) { return runMonitoredCron('process-notifications', cronInterval('process-notifications'), () => handleRequest(req)); }
export async function POST(req: Request) { return runMonitoredCron('process-notifications', cronInterval('process-notifications'), () => handleRequest(req)); }
