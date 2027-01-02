/**
 * What a family can join for a term, and what it costs.
 *
 * The fees, class days and what is open are set by the office under Settings, Rules, "Registration and fees".
 * Online classes and special programmes are not here: each one keeps its own times, fees and places on its own page record,
 * and the registration form lists the open ones from there.
 */

import { readRules, type RuleValues } from '@/lib/config/platform-rules';
import { PARTNER_HOLIDAY_SCHEDULE_VALUE, PARTNER_LEGACY_TERM_SCHEDULE_VALUES, PARTNER_TERM_SCHEDULE_VALUE } from '@/lib/registration/partner-enrollment';

export type RegistrationScheduleOption = { value: string; label: string; fee: number };

export type TermOffers = {
  school: RegistrationScheduleOption[];
  online: RegistrationScheduleOption[];
  /** The fee of every class time, open or closed, so an older registration can still be paid. */
  fees: Record<string, number>;
  /** How much of the fee is paid first when a family pays in parts. */
  partPercent: number;
};

export function termOffers(rules: RuleValues<'lms.ops.registration'>): TermOffers {
  return {
    school: [
      { value: PARTNER_TERM_SCHEDULE_VALUE, label: 'During the school term', fee: rules.school_term_fee },
      ...(rules.school_holiday_open ? [{ value: PARTNER_HOLIDAY_SCHEDULE_VALUE, label: 'In the holidays', fee: rules.school_holiday_fee }] : []),
    ],
    online: [],
    fees: {
      [PARTNER_TERM_SCHEDULE_VALUE]: rules.school_term_fee,
      ...Object.fromEntries(PARTNER_LEGACY_TERM_SCHEDULE_VALUES.map((v) => [v, rules.school_term_fee])),
      [PARTNER_HOLIDAY_SCHEDULE_VALUE]: rules.school_holiday_fee,
    },
    partPercent: rules.part_payment_percent,
  };
}

/** What is offered when the office has changed nothing. */
export const USUAL_OFFERS = termOffers(readRules('lms.ops.registration', null));
