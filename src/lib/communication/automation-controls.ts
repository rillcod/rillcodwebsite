import type { SupabaseClient } from '@supabase/supabase-js';
import { parseTimings, type TimedMessage, type Timing } from '@/lib/communication/message-timing';

export const OFFICE_AUTOMATION_SETTING_KEY = 'office_automation_controls';

export interface OfficeAutomationControls {
  /** Off stops every automatic message except codes, logins, receipts, replies and results. */
  automatic_messages_enabled: boolean;
  /** The most automatic messages one person can get in a day on one channel. */
  messages_per_person_per_day: number;
  customer_followup_enabled: boolean;
  retention_streaks_enabled: boolean;
  marketing_enabled: boolean;
  lead_nurture_enabled: boolean;
  form_followup_enabled: boolean;
  parent_invites_enabled: boolean;
  newsletter_auto_publish_enabled: boolean;
  parent_update_enabled: boolean;
  week_done_enabled: boolean;
  missed_class_enabled: boolean;
  help_hour_enabled: boolean;
  assignment_reminders_enabled: boolean;
  /** The weeks of the term, and the day, each kind of message may go. */
  timings: Record<TimedMessage, Timing>;
}

export const DEFAULT_OFFICE_AUTOMATION_CONTROLS: OfficeAutomationControls = {
  automatic_messages_enabled: true,
  messages_per_person_per_day: 3,
  customer_followup_enabled: true,
  retention_streaks_enabled: true,
  marketing_enabled: true,
  lead_nurture_enabled: true,
  form_followup_enabled: true,
  // Off until the office turns it on: the first night would write to many families at once.
  parent_invites_enabled: false,
  newsletter_auto_publish_enabled: true,
  parent_update_enabled: true,
  week_done_enabled: true,
  missed_class_enabled: true,
  help_hour_enabled: true,
  assignment_reminders_enabled: true,
  timings: parseTimings(undefined),
};

type Switch = Exclude<keyof OfficeAutomationControls, 'messages_per_person_per_day' | 'timings'>;
const SWITCHES = (Object.keys(DEFAULT_OFFICE_AUTOMATION_CONTROLS) as Array<keyof OfficeAutomationControls>)
  .filter((key): key is Switch => key !== 'messages_per_person_per_day' && key !== 'timings');

export const MESSAGE_LIMITS = [1, 2, 3, 5, 10] as const;

export function parseOfficeAutomationControls(value: unknown): OfficeAutomationControls {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); }
    catch { throw new Error('Office automation controls are invalid.'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Office automation controls are invalid.');
  }
  const raw = parsed as Record<string, unknown>;
  const controls = { ...DEFAULT_OFFICE_AUTOMATION_CONTROLS, timings: parseTimings(raw.timings) };
  const limit = raw.messages_per_person_per_day;
  if (limit !== undefined) {
    if (!(MESSAGE_LIMITS as readonly unknown[]).includes(limit)) {
      throw new Error(`Messages per person must be one of ${MESSAGE_LIMITS.join(', ')}.`);
    }
    controls.messages_per_person_per_day = limit as number;
  }
  for (const key of SWITCHES) {
    if (raw[key] !== undefined && typeof raw[key] !== 'boolean') {
      throw new Error(`Office automation control ${key} must be true or false.`);
    }
    if (typeof raw[key] === 'boolean') controls[key] = raw[key] as boolean;
  }
  return controls;
}

export async function loadOfficeAutomationControls(db: SupabaseClient<any>): Promise<OfficeAutomationControls> {
  const { data, error } = await db
    .from('system_settings')
    .select('setting_value')
    .eq('setting_key', OFFICE_AUTOMATION_SETTING_KEY)
    .maybeSingle();
  if (error) throw new Error(`Office automation controls unavailable: ${error.message}`);
  if (!data?.setting_value) throw new Error('Office automation controls are missing.');
  return parseOfficeAutomationControls(data.setting_value);
}
