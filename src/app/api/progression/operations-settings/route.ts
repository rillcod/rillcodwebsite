import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabase } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { logAudit } from '@/lib/audit/log';
import {
  clearTrafficControlsCache,
  validateTrafficControls,
} from '@/lib/operations/traffic-controls';
import { readOffice } from '@/lib/server/office';
import { readRules, RULE_SECTIONS, sectionProblem } from '@/lib/config/platform-rules';

function adminClient() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Caller = { id: string; role: string };

async function getCaller(): Promise<Caller | null> {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: profile } = await adminClient()
    .from('portal_users')
    .select('id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role ?? '')) return null;
  return profile as Caller;
}

export async function GET() {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await adminClient()
    .from('app_settings')
    .select('key, value, updated_at')
    .in('key', [...RULE_SECTIONS]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const saved = new Map((data ?? []).map((row: any) => [row.key as string, row.value]));
  const payload = Object.fromEntries(RULE_SECTIONS.map((key) => [key, readRules(key, saved.get(key))]));

  return NextResponse.json({ data: payload, readonly: caller.role !== 'admin' });
}

export async function PUT(req: NextRequest) {
  const caller = await getCaller();
  if (!caller || caller.role !== 'admin') {
    return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const settings = (body.settings ?? {}) as Record<string, Record<string, unknown>>;
  const asked = RULE_SECTIONS.filter((key) => typeof settings[key] === 'object' && settings[key] !== null);
  for (const key of asked) {
    const problem = sectionProblem(key, settings[key]);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  const trafficError = validateTrafficControls(settings['lms.ops.integrity']);
  if (trafficError) {
    return NextResponse.json({ error: trafficError }, { status: 400 });
  }
  // Only rules on the list are kept, so an old or mistyped one cannot come back.
  const rows = asked
    .map((key) => ({
      key,
      value: JSON.stringify(readRules(key, settings[key])),
      updated_at: new Date().toISOString(),
    }));

  if (rows.length === 0) {
    return NextResponse.json({ error: 'No valid settings payload' }, { status: 400 });
  }

  const { error } = await adminClient()
    .from('app_settings')
    .upsert(rows, { onConflict: 'key' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  clearTrafficControlsCache();
  if (asked.includes('lms.ops.office')) await readOffice();
  await logAudit(adminClient() as any, {
    action: 'update_platform_operations_settings',
    actorId: caller.id,
    resourceType: 'app_settings',
    newValue: `Updated ${rows.length} platform operations setting section${rows.length === 1 ? '' : 's'}`,
    newValues: {
      sections: rows.map((row) => row.key),
      traffic_controls: settings['lms.ops.integrity']
        ? {
            api_mutation_rate_limit_enabled: settings['lms.ops.integrity'].api_mutation_rate_limit_enabled,
            api_mutation_requests_per_window: settings['lms.ops.integrity'].api_mutation_requests_per_window,
            api_mutation_window_seconds: settings['lms.ops.integrity'].api_mutation_window_seconds,
            api_origin_guard_mode: settings['lms.ops.integrity'].api_origin_guard_mode,
            // Record that an allowlist changed, not its deployment details.
            additional_allowed_origins_configured: Boolean(
              String(settings['lms.ops.integrity'].api_additional_allowed_origins ?? '').trim(),
            ),
          }
        : undefined,
    },
  });

  return NextResponse.json({ success: true });
}
