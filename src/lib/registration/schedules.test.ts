import { describe, expect, it } from 'vitest';
import { readRules } from '@/lib/config/platform-rules';
import { termOffers, USUAL_OFFERS } from './schedules';
import { programmeForClass } from './programme-map';
import { resolveTermRegistrationCharge, validateTermRegistrationIntake } from './term-registration-intake';

const intake = { enrollmentType: 'online', fullName: 'Testa Learner', dateOfBirth: '2014-01-01', gender: 'female', gradeLevel: 'JSS 1', parentName: 'Testa Parent', parentPhone: '08012345678', courseInterest: 'Teen Developers', preferredSchedule: 'Online Weekend', termsAgreement: true };

describe('what families can join', () => {
  it('takes fees, class days and what is open from Settings', () => {
    const offers = termOffers(readRules('lms.ops.registration', { school_term_fee: 40000, school_holiday_open: false, online_live_times: 'Monday, 5:00pm', online_weekend_open: false }));
    expect(offers.school).toEqual([{ value: 'Termly Programme', label: 'During the school term', fee: 40000 }]);
    expect(offers.online).toEqual([{ value: 'Online Live Classes', label: 'Monday, 5:00pm', fee: 35000 }]);
    expect(offers.fees['Weekday Afternoons']).toBe(40000);
    expect(offers.fees['Online Weekend']).toBe(25000);
    expect(validateTermRegistrationIntake(intake)).toBeNull();
    expect(validateTermRegistrationIntake(intake, offers)).toMatch(/no longer open/);
  });
  it('uses the first part the office set', () => {
    const paid = resolveTermRegistrationCharge({ paymentMethod: 'paystack', paymentPlan: 'instalment', totalTuition: 40000, partPercent: 60 });
    expect(paid).toMatchObject({ ok: true, charge: { chargeAmount: 24000, balanceDue: 16000 } });
    expect(USUAL_OFFERS.partPercent).toBe(50);
  });
  it('knows the programme from the class', () => {
    expect([programmeForClass('Basic 4'), programmeForClass('JSS 2'), programmeForClass('SS 1'), programmeForClass('Adult'), programmeForClass('')]).toEqual(['Young Innovators', 'Teen Developers', 'Teen Developers', '', '']);
  });
});
