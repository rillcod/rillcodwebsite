/**
 * What a family can join for a term, and what it costs.
 *
 * The fees, class days and what is open are set by the office under Settings, Rules, "Registration and fees".
 * Special programmes are not here: each one keeps its own fees and dates on its own page record.
 */

import { readRules, type RuleValues } from '@/lib/config/platform-rules';
import { PARTNER_HOLIDAY_SCHEDULE_VALUE, PARTNER_LEGACY_TERM_SCHEDULE_VALUES, PARTNER_TERM_SCHEDULE_VALUE } from '@/lib/registration/partner-enrollment';

export type RegistrationScheduleOption = { value: string; label: string; fee: number };

/** These names are saved on each learner, so they never change. What families read is the label. */
export const ONLINE_LIVE_SCHEDULE = 'Online Live Classes';
export const ONLINE_WEEKEND_SCHEDULE = 'Online Weekend';

export type TermOffers = {
  school: RegistrationScheduleOption[];
  online: RegistrationScheduleOption[];
  /** The fee of every class time, open or closed, so an older registration can still be paid. */
  fees: Record<string, number>;
  /** How much of the fee is paid first when a family pays in parts. */
  partPercent: number;
};

export function termOffers(rules: RuleValues<'lms.ops.registration'>): TermOffers {
  const live: RegistrationScheduleOption = { value: ONLINE_LIVE_SCHEDULE, label: rules.online_live_times, fee: rules.online_live_fee };
  const weekend: RegistrationScheduleOption = { value: ONLINE_WEEKEND_SCHEDULE, label: rules.online_weekend_times, fee: rules.online_weekend_fee };
  return {
    school: [
      { value: PARTNER_TERM_SCHEDULE_VALUE, label: 'During the school term', fee: rules.school_term_fee },
      ...(rules.school_holiday_open ? [{ value: PARTNER_HOLIDAY_SCHEDULE_VALUE, label: 'In the holidays', fee: rules.school_holiday_fee }] : []),
    ],
    online: [...(rules.online_live_open ? [live] : []), ...(rules.online_weekend_open ? [weekend] : [])],
    fees: {
      [PARTNER_TERM_SCHEDULE_VALUE]: rules.school_term_fee,
      ...Object.fromEntries(PARTNER_LEGACY_TERM_SCHEDULE_VALUES.map((v) => [v, rules.school_term_fee])),
      [PARTNER_HOLIDAY_SCHEDULE_VALUE]: rules.school_holiday_fee,
      [ONLINE_LIVE_SCHEDULE]: rules.online_live_fee,
      'Online Live Sessions': rules.online_live_fee,
      [ONLINE_WEEKEND_SCHEDULE]: rules.online_weekend_fee,
      'Online Self-Paced': rules.online_weekend_fee,
    },
    partPercent: rules.part_payment_percent,
  };
}

/** What is offered when the office has changed nothing. */
export const USUAL_OFFERS = termOffers(readRules('lms.ops.registration', null));
