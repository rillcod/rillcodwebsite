'use client';

import { useRef } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { Agree, Choices, Field, FormPart, KeptNote, MoreQuestions, boxLook, goToFirstProblem } from '@/components/forms/FormKit';
import { PaymentBox } from '@/components/forms/PaymentBox';
import type { useSummerSchoolRegistration } from '@/hooks/useSummerSchoolRegistration';
import { SPECIAL_LEARNER_GRADE_OPTIONS } from '@/lib/special-programs/learner-path';
import { REGISTRATION_HEAR_ABOUT_OPTIONS } from '@/lib/registration/programme-map';
import { OnlineSteps, type OtherClass } from '@/components/special-programs/OnlineSteps';
import { PRICE_REASON, sayMoney } from '@/lib/special-programs/small-group';
import { SUMMER_CENTRE } from '@/lib/summer-school/venue';

/** The one door for every programme: its own page, the pop-up on the home page and the phone app. Online classes ask in short steps. */
export function SpecialRegisterForm({ other, ...props }: Parameters<typeof FullForm>[0] & { other?: OtherClass }) {
  return props.registration.quick ? <OnlineSteps {...props} other={other} /> : <FullForm {...props} />;
}

function FullForm({ registration: r, title, onlineFee, onsiteFee, ageMin, ageMax }: {
  registration: ReturnType<typeof useSummerSchoolRegistration>;
  title: string;
  onlineFee: string;
  onsiteFee: string;
  ageMin: number;
  ageMax: number;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { form, setForm, isAdult, isNativeApp } = r;
  const put = (name: keyof typeof form, value: string | boolean) => setForm((p) => ({ ...p, [name]: value }));
  const bad = r.attempted ? r.problems : {};
  const money = r.tuitionNumbers;
  const { group, price, full } = r;
  const payOnline = form.paymentMethod !== 'bank_transfer';
  const payNow = money && (!r.asksCountry || form.lives) ? (form.paymentPlan === 'installment' ? money.deposit : money.total) : 0;

  return (
    <form ref={formRef} noValidate onSubmit={(e) => { void r.handleSubmit(e); goToFirstProblem(formRef.current); }} className="space-y-7">
      {r.restored && <KeptNote onClear={r.clearDraft} />}

      <FormPart title="The learner">
        <Field label="Full name" problem={bad.studentName}>
          <input name="studentName" value={form.studentName} onChange={r.handleChange} autoComplete="off" className={boxLook(!!bad.studentName)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Class in school" problem={bad.currentClass}>
            <select name="currentClass" value={form.currentClass} onChange={r.handleChange} className={boxLook(!!bad.currentClass)}>
              <option value="">Choose</option>
              {SPECIAL_LEARNER_GRADE_OPTIONS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </Field>
          <Field label="Age" problem={bad.age}>
            <input name="age" type="number" inputMode="numeric" min={ageMin} max={ageMax} value={form.age} onChange={r.handleChange} className={boxLook(!!bad.age)} />
          </Field>
        </div>
        <Choices label="Male or female" name="gender" value={form.gender} onChange={(v) => put('gender', v)} problem={bad.gender}
          options={[{ value: 'Male', label: 'Male' }, { value: 'Female', label: 'Female' }]} />
      </FormPart>

      <FormPart title={isAdult ? 'How we reach you' : 'Parent or guardian'}>
        {!isAdult && (
          <Field label="Full name" problem={bad.parentName}>
            <input name="parentName" value={form.parentName} onChange={r.handleChange} autoComplete="name" className={boxLook(!!bad.parentName)} />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="WhatsApp number" problem={bad.phone}>
            <input name="phone" type="tel" inputMode="tel" value={form.phone} onChange={r.handleChange} onBlur={r.handlePhoneBlur} autoComplete="tel" placeholder="08012345678" className={boxLook(!!bad.phone)} />
          </Field>
          <Field label="Email" problem={bad.email} hint="The receipt and login details go here.">
            <input name="email" type="email" inputMode="email" value={form.email} onChange={r.handleChange} onBlur={r.handleEmailBlur} autoComplete="email" className={boxLook(!!bad.email)} />
            {r.emailHint && (
              <button type="button" onClick={() => { put('email', r.emailHint!); r.setEmailHint(null); }} className="min-h-11 text-left text-sm font-semibold text-primary">
                Did you mean {r.emailHint}? Tap to use it.
              </button>
            )}
          </Field>
        </div>
      </FormPart>

      <FormPart title={full ? 'Where you live' : isNativeApp ? 'How the learner will attend' : 'Classes and payment'}>
        {!group.online_only && <Choices label="Where will the learner attend?" name="mode" columns={1} value={form.preferredMode} onChange={(v) => setForm((p) => ({ ...p, preferredMode: v, transferAmount: '' }))} problem={bad.preferredMode}
          options={[
            { value: 'Online', label: 'Online, from home', note: isNativeApp ? undefined : onlineFee },
            { value: 'Onsite', label: 'At our centre', note: isNativeApp ? undefined : onsiteFee },
            { value: 'Hybrid', label: 'Online, with a visit to the centre every 3 weeks', note: isNativeApp ? undefined : onlineFee },
          ]} />}
        {r.asksCountry && (
          <Choices label="Where do you live?" name="lives" value={form.lives} problem={bad.lives}
            onChange={(v) => setForm((p) => ({ ...p, lives: v, transferAmount: '', paymentMethod: v === 'nigeria' ? p.paymentMethod : 'paystack' }))}
            options={[{ value: 'nigeria', label: 'In Nigeria' }, { value: 'uk', label: 'In the UK' }, { value: 'abroad', label: 'In another country' }]} />
        )}
        {(form.preferredMode === 'Onsite' || form.preferredMode === 'Hybrid') && (
          <p className="text-sm text-muted-foreground"><strong className="text-foreground">{SUMMER_CENTRE.name}</strong>, {SUMMER_CENTRE.address}. {SUMMER_CENTRE.landmark}</p>
        )}
        {!isNativeApp && !full && money && price && (!r.asksCountry || form.lives) && price.reason !== 'usual' && (
          <p className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-foreground">
            <strong>{PRICE_REASON[price.reason]}: ₦{price.fee.toLocaleString('en-NG')}</strong>
            {r.abroad ? ` (about ${sayMoney(group, price.fee, r.place)}). Your bank changes it to your own money.` : ` instead of ₦${price.usual.toLocaleString('en-NG')}.`}
          </p>
        )}
        {!isNativeApp && !full && money && (!r.asksCountry || form.lives) && (
          <PaymentBox total={money.total} deposit={money.deposit} depositPercent={money.depositPercent} canSplit={money.deposit < money.total}
            plan={form.paymentPlan === 'installment' ? 'part' : 'full'}
            onPlan={(plan) => setForm((p) => ({ ...p, paymentPlan: plan === 'part' ? 'installment' : 'full', transferAmount: '' }))}
            method={form.paymentMethod} onMethod={(m) => put('paymentMethod', m)}
            accounts={r.bankAccounts} amount={form.transferAmount} onAmount={(v) => put('transferAmount', v)} settlement={r.bankTransferSettlement}
            reference={form.paymentReference} onReference={(v) => { if (!v && form.paymentReference.startsWith('http')) void r.handleReceiptRemove(); else put('paymentReference', v); }}
            uploading={r.uploadingReceipt} onReceipt={(f) => void r.handleReceiptUpload(f)} attempted={r.attempted} cardOnly={r.abroad} />
        )}
      </FormPart>

      <MoreQuestions>
        <Field label="Present school">
          <input name="school" list="special-schools" value={form.school} onChange={r.handleChange} autoComplete="off" className={boxLook()} />
          <datalist id="special-schools">{r.schoolsList.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        {!isAdult && (
          <Field label="Learner's own WhatsApp number" problem={bad.studentPhone}>
            <input name="studentPhone" type="tel" inputMode="tel" value={form.studentPhone} onChange={r.handleChange} onBlur={r.handleStudentPhoneBlur} className={boxLook(!!bad.studentPhone)} />
          </Field>
        )}
        <Field label="How did you hear about us?">
          <select name="hearAboutUs" value={form.hearAboutUs} onChange={r.handleChange} className={boxLook()}>
            <option value="">Choose</option>
            {REGISTRATION_HEAR_ABOUT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Anything we should know?">
          <input name="additionalInfo" value={form.additionalInfo} onChange={r.handleChange} className={boxLook()} />
        </Field>
      </MoreQuestions>

      <div className="space-y-4 border-t border-border pt-6">
        <Agree name="parentConsent" checked={form.parentConsent} onChange={(on) => put('parentConsent', on)} problem={bad.parentConsent}>
          {isAdult ? 'I am the learner.' : 'I am the parent or guardian of this learner.'} I agree to them joining {title} and to Rillcod keeping their school records.
        </Agree>
        <Agree name="whatsappConsent" checked={form.whatsappConsent} onChange={(on) => put('whatsappConsent', on)}>
          Also send receipts and class news to me on WhatsApp. <span className="text-muted-foreground">(your choice)</span>
        </Agree>
        <button type="submit" disabled={r.loading || r.uploadingReceipt} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
          {r.loading ? <><Loader2 className="h-5 w-5 animate-spin" /> Sending…</> : <>{full ? 'Join the waiting list' : isNativeApp || !payOnline ? 'Send registration' : payNow ? `Continue to pay ₦${payNow.toLocaleString('en-NG')}` : 'Continue to payment'} <ArrowRight className="h-5 w-5" /></>}
        </button>
      </div>
    </form>
  );
}
