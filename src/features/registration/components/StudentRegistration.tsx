'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Award, Check, Clock, House, Laptop, Loader2, MessageCircle, School, Sparkles, UserRound } from 'lucide-react';
import { fetchActionJson } from '@/lib/async-timeout';
import { createClient } from '@/lib/supabase/client';
import { FormWelcome } from '@/components/forms/FormWelcome';
import { Agree, Choices, Field, FormPart, KeptNote, MoreQuestions, boxLook, goToFirstProblem } from '@/components/forms/FormKit';
import { PaymentBox, type BankAccount } from '@/components/forms/PaymentBox';
import { SchoolClassOptions } from '@/components/classes/GradeSelect';
import { useKeptForm } from '@/hooks/useKeptForm';
import { brandContact } from '@/config/brand';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';
import { validateEmail } from '@/lib/validation';
import { formatWhatsApp, isValidWhatsApp, suggestEmail } from '@/lib/form-helpers';
import {
  SCHOOL_PROGRAMME_OPTIONS,
  resolveProgramFromInterest,
  REGISTRATION_HEAR_ABOUT_OPTIONS,
  programmeForClass,
} from '@/lib/registration/programme-map';
import {
  STUDENT_REGISTRATION_PATH,
  TERM_BALANCE_PATH,
  TERM_ENROLLMENT_TYPES,
  type TermEnrollmentType,
} from '@/lib/registration/enrollment-types';
import { isAllowedReceiptFile } from '@/lib/summer-school/receipt-upload';
import { resolveBankTransferSettlement } from '@/lib/summer-school/bank-transfer-amount';
import { useFeaturedSpecialProgram, type FeaturedSpecialCta } from '@/hooks/useFeaturedSpecialProgram';
import { useIsNativeApp } from '@/hooks/useIsNativeApp';
import { useContactCapture } from '@/hooks/useContactCapture';
import { consumeStudentPrefill } from '@/lib/whatsapp/mini-intake';
import { classTimes, placeOfClock, sayFee, type Place, placesWords } from '@/lib/special-programs/small-group';
import { USUAL_OFFERS, type TermOffers } from '@/lib/registration/schedules';

type EnrollmentType = TermEnrollmentType | '';

function parseTermEnrollmentTypeParam(raw: string | null | undefined): EnrollmentType {
  const v = String(raw || '').trim().toLowerCase();
  if ((TERM_ENROLLMENT_TYPES as readonly string[]).includes(v)) {
    return v as TermEnrollmentType;
  }
  return '';
}

function isSpecialTypeParam(raw: string | null | undefined): boolean {
  const v = String(raw || '').trim().toLowerCase();
  return v === 'special' || v === 'bootcamp' || v === 'summer_school' || v === 'summer';
}

function isInPersonTypeParam(raw: string | null | undefined): boolean {
  const v = String(raw || '').trim().toLowerCase();
  return v === 'in_person' || v === 'in-person' || v === 'centre' || v === 'center';
}

const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo',
  'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa',
  'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

// ─── Default form state ────────────────────────────────────────────
const defaultForm = {
  enrollmentType: '' as EnrollmentType,
  fullName: '', dateOfBirth: '', grade: '', currentSchool: '', partnerSchoolId: '', gender: '',
  city: '', state: '', studentEmail: '',
  parentName: '', parentPhone: '', parentEmail: '', parentRelationship: '',
  courseInterest: '', preferredSchedule: '', hearAboutUs: '',
  termsAgreement: false,
  rcCode: '',
};
const DRAFT = 'rillcod-registration-draft';
type Form = typeof defaultForm;

const PROMISES = [
  { icon: Laptop, title: 'Hands-On Project Learning', say: 'Students build real code, AI, and robotics projects with live instructor guidance.' },
  { icon: Award, title: 'Termly Reports & Certificates', say: 'Clear progress evaluations every term plus verified certificates upon completion.' },
  { icon: UserRound, title: 'Dedicated Student Portal', say: 'Personal account for interactive lessons, coding labs, and project portfolios.' },
] as const;

function Welcome({ app }: { app: boolean }) {
  const steps = ['Complete the enrolment form', ...(app ? [] : ['Complete payment online or via bank transfer']), 'Receive student portal login details by email'];
  return <FormWelcome tone="learner" title="Student Enrolment" say="Live coding, AI, and robotics taught by vetted Rillcod instructors. Takes under two minutes." points={PROMISES} steps={steps} />;
}

/** Direct-entry live online & seasonal programmes with their own landing page and dates. */
function SpecialChoice({ open, cta, app }: { open: boolean; cta: FeaturedSpecialCta; app: boolean }) {
  const group = cta.fees?.content.group;
  const lessons = cta.fees?.content.private;
  // The price for where they live, the same rule as on the page itself.
  const [place, setPlace] = useState<Place>('nigeria');
  useEffect(() => { setPlace(placeOfClock()); }, []);
  const fees = lessons ? lessons.plans.slice(0, 1).map((p) => p.fee) : [cta.fees?.onsite_fee, cta.fees?.online_fee].filter((fee): fee is number => Boolean(fee));
  const tag = open && !app && fees.length ? `${(lessons?.plans.length ?? 0) > 1 || (fees.length > 1 && fees[0] !== fees[1]) ? 'From ' : ''}${sayFee(group ?? {}, Math.min(...fees), group?.online_only ? place : 'nigeria')}${lessons?.plans[0]?.months === 1 ? ' / mo' : ''}` : '';
  const badge = !open
    ? 'Seasonal Cohort'
    : lessons
      ? '1-on-1 Live Online'
      : group?.online_only
        ? 'Small-Group Live Online'
        : 'Hybrid Programme';
  const words = lessons
    ? 'Dedicated 1-on-1 instructor online — choose the days and times that fit your family.'
    : group?.online_only
      ? `Live online cohort${group.places ? ` (max ${group.places} learners)` : ''}.${classTimes(group) ? ` ${classTimes(group)}.` : ''}`
      : 'Intensive seasonal programme available online or at our centre. Open to all schools.';
  const dates = cta.startsLabel && cta.endsLabel ? `${cta.startsLabel} – ${cta.endsLabel}` : '';
  const look = 'group flex items-start gap-3.5 rounded-2xl border border-border bg-background/80 px-4 py-4 transition-all hover:border-primary/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:px-5';
  const inside = (
    <>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary sm:size-11"><Sparkles className="size-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-base font-bold text-foreground">{open ? cta.title : 'Seasonal STEM Programmes'}</span>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">{badge}</span>
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
          {open ? `${words}${dates ? ` ${dates}.` : ''}` : 'Short-term holiday and bootcamp cohorts open to every school. None is currently enrolling.'}
        </span>
        <span className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-bold">
          {tag && <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 tabular-nums text-emerald-800 dark:text-emerald-200">{tag}</span>}
          {open && lessons?.trial_minutes ? <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-primary">Free trial lesson</span> : null}
          {open && cta.placesLeft != null && <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-primary">{placesWords(cta.placesLeft)}</span>}
          {open && cta.deadlineLabel && <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-amber-900 dark:text-amber-200">Closes {cta.deadlineLabel}</span>}
          {!open && <span className="text-primary">Notify me when the next cohort opens</span>}
        </span>
      </span>
      <ArrowRight aria-hidden className="mt-1 hidden size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary sm:block" />
    </>
  );
  return open
    ? <Link href={cta.registerHref} className={look}>{inside}</Link>
    : <a href={manualWhatsAppUrl(brandContact.phone, 'Hello Rillcod. Please notify me when the next seasonal programme opens.')} target="_blank" rel="noopener noreferrer" className={look}>{inside}</a>;
}

// ─── Main component ───────────────────────────────────────────────
export function StudentRegistration({ defaultEnrollmentType }: { defaultEnrollmentType?: EnrollmentType }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [attempted, setAttempted] = useState(false);
  const [emailHint, setEmailHint] = useState<string | null>(null);
  /** True once the parent chose a programme themselves; until then it follows the class. */
  const [ownProgramme, setOwnProgramme] = useState(false);
  const { cta: specialCta, all: openClasses, loaded: specialLoaded, open: specialOpen } = useFeaturedSpecialProgram();
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [err, setErr] = useState('');
  const [existingLearnerNext, setExistingLearnerNext] = useState('');
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [autoOnboarded, setAutoOnboarded] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [form, setForm] = useState(defaultForm);
  const isNativeApp = useIsNativeApp();
  const [schools, setSchools] = useState<{ id: string; name: string }[]>([]);
  const [schoolsLoading, setSchoolsLoading] = useState(true);
  const [schoolsError, setSchoolsError] = useState('');
  const [rcVerified, setRcVerified] = useState<'idle' | 'verifying' | 'valid' | 'invalid'>('idle');
  const [rcError, setRcError] = useState('');
  const [registrationReference, setRegistrationReference] = useState('');
  const [paymentEmailSent, setPaymentEmailSent] = useState(false);
  const [emailDeliveryError, setEmailDeliveryError] = useState('');
  const [resendingPaymentEmail, setResendingPaymentEmail] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'paystack' | 'bank_transfer'>('paystack');
  const [paymentPlan, setPaymentPlan] = useState<'full' | 'instalment'>('full');
  const [transferAmount, setTransferAmount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[] | null>(null);
  const [bankTransferSubmitted, setBankTransferSubmitted] = useState(false);
  const [submittedBalanceDue, setSubmittedBalanceDue] = useState<number | null>(null);
  const [submittedAmountPaid, setSubmittedAmountPaid] = useState<number | null>(null);

  const isAdult = form.grade === 'Adult' || form.grade === 'Individual';
  const contactName = (isAdult ? form.fullName : form.parentName).trim();
  const programme = ownProgramme ? form.courseInterest : programmeForClass(form.grade) || form.courseInterest;

  const { kept, forget } = useKeptForm<Form>(DRAFT, form, {
    restore: (old) => {
      if (old.courseInterest) setOwnProgramme(true);
      setForm((p) => ({ ...p, ...old, enrollmentType: p.enrollmentType || old.enrollmentType || '', termsAgreement: false }));
    },
    typed: (f) => Boolean(f.fullName?.trim() || f.parentPhone?.trim() || f.parentEmail?.trim()),
    leaveOut: ['termsAgreement'],
    off: submitted || paymentVerified,
  });

  // What is open now, the fees and the courses, as the office set them.
  const [offers, setOffers] = useState<(TermOffers & { programmes: Array<{ id: string; name: string; price: number; parts: boolean }> }) | null>(null);
  const [offersFailed, setOffersFailed] = useState(false);
  const loadOffers = useCallback(async () => {
    setOffersFailed(false);
    try {
      const { response, data } = await fetchActionJson<TermOffers & { programmes: Array<{ id: string; name: string; price: number; parts: boolean }> }>('/api/registration/options', { cache: 'no-store' }, 'The classes and fees could not be loaded.');
      if (!response.ok || !data.fees) throw new Error('The classes and fees could not be loaded.');
      setOffers(data as TermOffers & { programmes: Array<{ id: string; name: string; price: number; parts: boolean }> });
    } catch {
      setOffersFailed(true);
    }
  }, []);
  useEffect(() => { void loadOffers(); }, [loadOffers]);

  const programIdParam = searchParams?.get('program_id') || null;
  /** The course whose page they came from, while it is still the one chosen. It has a price of its own. */
  const fromCourse = form.enrollmentType === 'online' ? offers?.programmes.find((p) => p.id === programIdParam && p.name === programme) ?? null : null;

  const getCapturePayload = useCallback(() => {
    const partnerSchool = schools.find(s => s.id === form.partnerSchoolId);
    return {
      fullName: contactName || form.fullName,
      parentName: contactName,
      email: form.parentEmail,
      phone: form.parentPhone,
      studentName: form.fullName,
      childName: form.fullName,
      grade: form.grade,
      schoolName: form.enrollmentType === 'school' ? partnerSchool?.name : form.currentSchool,
      enrollmentType: form.enrollmentType,
      courseInterest: programme,
      preferredSchedule: form.preferredSchedule,
      hearAboutUs: form.hearAboutUs,
    };
  }, [form, schools, contactName, programme]);

  const { scheduleCapture, captureOnBlur, captureSubmitted, capturePaymentStarted } = useContactCapture({
    formType: 'portal_registration',
    getPayload: getCapturePayload,
    enabled: !submitted && !paymentVerified,
  });

  /** Where the learner joins. It can be changed at any time; everything already typed stays. */
  const selectPath = (id: TermEnrollmentType) => {
    const onlySchool = SCHOOL_PROGRAMME_OPTIONS.some((o) => o.value === form.courseInterest);
    if (id === 'school' && !onlySchool) setOwnProgramme(false);
    setForm((p) => ({
      ...p,
      enrollmentType: id,
      grade: id === 'school' && (p.grade === 'Adult' || p.grade === 'Individual') ? '' : p.grade,
      courseInterest: id === 'school' && !onlySchool ? '' : p.courseInterest,
      preferredSchedule: id === 'school' ? 'Termly Programme' : '',
    }));
    setTransferAmount('');
    setErr('');
    const qs = new URLSearchParams(searchParams?.toString() || '');
    qs.set('type', id);
    router.replace(`${STUDENT_REGISTRATION_PATH}?${qs.toString()}`, { scroll: false });
  };

  useEffect(() => {
    let active = true;
    const loadPartnerSchools = async () => {
      setSchoolsLoading(true);
      setSchoolsError('');
      const { response: res, data } = await fetchActionJson<{ schools?: { id: string; name: string }[] }>(
        '/api/schools/public',
      );
      if (!active) return;
      if (!res.ok) {
        setSchools([]);
        setSchoolsError('We could not load the list of schools. Check your internet, then open this page again.');
      } else {
        setSchools(data.schools ?? []);
        setSchoolsError('');
      }
      setSchoolsLoading(false);
    };
    loadPartnerSchools().catch(() => {
      if (!active) return;
      setSchoolsError('We could not load the list of schools. Check your internet, then open this page again.');
      setSchoolsLoading(false);
    });
    return () => { active = false; };
  }, []);

  // Dynamic program resolution from URL query parameters (?program=..., ?course=..., ?track=..., ?program_id=...)
  useEffect(() => {
    const asked = (searchParams?.get('program') || searchParams?.get('course') || searchParams?.get('track') || searchParams?.get('title') || '').trim();
    if (!offers || (!asked && !programIdParam)) return;
    // An id or a name we do not offer here is left for the parent to choose, not shown to them.
    const resolvedValue = offers.programmes.find((p) => p.id === programIdParam)?.name ?? resolveProgramFromInterest(offers.programmes, asked)?.name;
    if (!resolvedValue) return;
    setOwnProgramme(true);

    setForm((prev) => {
      if (prev.courseInterest) return prev; // Keep if user manually modified
      const isSchoolOption = SCHOOL_PROGRAMME_OPTIONS.some(s => s.value === resolvedValue);
      return {
        ...prev,
        courseInterest: resolvedValue,
        enrollmentType: prev.enrollmentType || (isSchoolOption ? '' : 'online'),
      };
    });
  }, [searchParams, offers, programIdParam]);

  const canSplit = !isNativeApp && fromCourse?.parts === true;
  useEffect(() => { if (!canSplit) setPaymentPlan('full'); }, [canSplit]);

  useEffect(() => {
    const prefill = consumeStudentPrefill();
    if (!prefill) return;
    setForm((p) => ({
      ...p,
      parentName: prefill.parentName || p.parentName,
      parentPhone: prefill.parentPhone || p.parentPhone,
      fullName: prefill.fullName || p.fullName,
    }));
  }, []);

  useEffect(() => {
    if (!specialLoaded || !specialCta.registerHref) return;
    // Only hand somebody over to the special programme while it is still taking
    // registrations. Once it closes, they stay here on a form that works.
    if (!specialOpen) return;
    const t = searchParams?.get('type');
    if (!isSpecialTypeParam(t) && !isInPersonTypeParam(t)) return;
    window.location.replace(specialCta.registerHref);
  }, [specialLoaded, specialOpen, specialCta.registerHref, searchParams]);

  // Only a new address decides this. The parent's own choice is never overwritten by the old one.
  useEffect(() => {
    const type = parseTermEnrollmentTypeParam(searchParams?.get('type')) || parseTermEnrollmentTypeParam(defaultEnrollmentType);
    if (!type) return;
    setForm((p) => p.enrollmentType === type ? p : { ...p, enrollmentType: type, preferredSchedule: type === 'school' ? 'Termly Programme' : '' });
  }, [defaultEnrollmentType, searchParams]);

  // An older link may still ask for "online". Each online class has its own page now, so the parent picks one from the list.
  const noPlainOnline = !offers?.online.length;
  useEffect(() => {
    if (noPlainOnline && form.enrollmentType === 'online') setForm((p) => ({ ...p, enrollmentType: '', preferredSchedule: '' }));
  }, [noPlainOnline, form.enrollmentType]);

  const put = <K extends keyof Form>(name: K, value: Form[K]) => setForm((p) => ({ ...p, [name]: value }));

  const set = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === 'parentEmail') setEmailHint(null);
    setForm((p) => ({ ...p, [name]: value }));
    scheduleCapture(name);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (Object.keys(problems).length) { setErr(''); goToFirstProblem(formRef.current); return; }
    setLoading(true); setErr('');
    setExistingLearnerNext('');
    captureSubmitted();

    if (form.enrollmentType === 'school' && form.preferredSchedule === 'Holiday Programme') {
      if (rcVerified !== 'valid') {
        setLoading(true);
        setErr('');
        setRcVerified('verifying');
        try {
          const { response, data } = await fetchActionJson<{
            valid: boolean; result: string; error: string;
            card: { holder_name: string };
          }>(`/api/cards/verify-public?code=${encodeURIComponent(form.rcCode.trim())}`);
          if (response.ok && data.valid && data.result === 'ok') {
            setRcVerified('valid');
          } else {
            setRcVerified('invalid');
            const errorMsg = (typeof data.error === 'string' && data.error)
              ? data.error
              : 'We could not find this number. Check it on the learner’s ID card.';
            setRcError(errorMsg);
            setLoading(false);
            return;
          }
        } catch (err) {
          console.error('RC code verification request failed', err);
          const msg = err instanceof Error && err.message.includes('taking longer')
            ? err.message
            : 'We could not check the number. Check your internet, then try again.';
          setRcVerified('invalid');
          setRcError(msg);
          setLoading(false);
          return;
        }
      }
    }

    const contactEmail = form.parentEmail.trim().toLowerCase();
    const studentEmail =
      form.studentEmail?.trim() ||
      (isAdult && contactEmail ? contactEmail : null);

    try {
      const { response, data } = await fetchActionJson<{
        code: string; next: string; error: string; paymentMethod: string;
        reference: string; paymentEmailSent: boolean; paymentEmailError: string;
        paymentUrl: string; balanceDue: number; amountPaid: number;
      }>('/api/payments/registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enrollment_type: form.enrollmentType,
          full_name: form.fullName,
          date_of_birth: form.dateOfBirth || null,
          gender: form.gender.toLowerCase(),
          grade_level: form.grade,
          school_id: form.enrollmentType === 'school' ? form.partnerSchoolId : null,
          origin_school_name: form.enrollmentType === 'online' ? form.currentSchool || null : null,
          city: form.city,
          state: form.state,
          student_email: studentEmail,
          parent_name: contactName,
          parent_phone: formatWhatsApp(form.parentPhone),
          parent_email: contactEmail,
          parent_relationship: isAdult ? 'Self' : form.parentRelationship || null,
          course_interest: programme,
          preferred_schedule: form.preferredSchedule,
          heard_about_us: form.hearAboutUs,
          rc_code: form.rcCode,
          is_app_enrolment: isNativeApp,
          payment_method: isNativeApp ? 'other' : paymentMethod,
          payment_plan: paymentPlan,
          payment_reference: paymentMethod === 'bank_transfer' ? paymentReference.trim() : undefined,
          transfer_amount: paymentMethod === 'bank_transfer' ? transferAmount : undefined,
          terms_agreement: form.termsAgreement,
          shown_total: isNativeApp ? undefined : tuitionTotal,
          ...(fromCourse ? { program_id: fromCourse.id } : {}),
          return_path: STUDENT_REGISTRATION_PATH,
        }),
        // Generous timeout — registration writes take longer than reads.
      }, 'Registration is taking longer than expected. Your details are saved; please check your connection and try again.', 20_000);
      if (!response.ok && data.code === 'EXISTING_LEARNER' && typeof data.next === 'string') {
        setExistingLearnerNext(data.next);
      }
      if (data.code === 'FEE_CHANGED') void loadOffers();
      if (!response.ok) {
        if (response.status >= 500) console.error('Registration submission failed', { status: response.status, data });
        throw new Error(typeof data.error === 'string' && data.error ? data.error : 'Submission failed. Please try again.');
      }
      if (isNativeApp || data.paymentMethod === 'bank_transfer') {
        setRegistrationReference(String(data.reference || ''));
        setPaymentEmailSent(data.paymentEmailSent === true);
        setBankTransferSubmitted(data.paymentMethod === 'bank_transfer');
        setSubmittedBalanceDue(typeof data.balanceDue === 'number' ? data.balanceDue : null);
        setSubmittedAmountPaid(typeof data.amountPaid === 'number' ? data.amountPaid : null);
        setEmailDeliveryError(
          typeof data.paymentEmailError === 'string'
            ? data.paymentEmailError
            : data.paymentEmailSent === true
              ? ''
              : 'The payment email was not delivered. You can resend it below.',
        );
        forget();
        setSubmitted(true);
        setLoading(false);
        window.scrollTo({ top: 0 });
      } else {
        // What was typed stays on this device until the payment is confirmed, in case they come back.
        capturePaymentStarted();
        window.location.href = data.paymentUrl as string;
      }
    } catch (e: unknown) {
      console.error('Student registration submission request failed', e);
      setErr(
        e instanceof Error && (e.message.includes('taking longer') || e.message.includes('connection'))
          ? e.message
          : e instanceof Error && e.message
            ? e.message
            : 'We could not submit your registration. Please check your connection and try again.',
      );
      setLoading(false);
    }
  };

  const resendPaymentEmail = async () => {
    if (!registrationReference || !form.parentEmail.trim()) return;
    setResendingPaymentEmail(true);
    setEmailDeliveryError('');
    try {
      const { response, data } = await fetchActionJson<{ delivered: boolean; error: string }>(
        '/api/payments/registration/resend-link',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: registrationReference,
            email: form.parentEmail.trim().toLowerCase(),
          }),
        },
        'The resend request is taking longer than expected. Please try again.',
      );
      if (!response.ok || data.delivered !== true) {
        if (response.status >= 500) console.error('Resend payment email failed', { status: response.status, data });
        throw new Error('The payment email could not be resent. Please try again.');
      }
      setPaymentEmailSent(true);
    } catch (error: unknown) {
      console.error('Resend payment email request failed', error);
      setEmailDeliveryError(
        error instanceof Error && error.message
          ? error.message
          : 'The payment email could not be resent.',
      );
    } finally {
      setResendingPaymentEmail(false);
    }
  };

  /** A brother or sister next: the parent's details stay, only the child's are asked again. */
  const nextLearner = () => {
    setForm((p) => ({ ...p, fullName: '', dateOfBirth: '', grade: '', gender: '', studentEmail: '', courseInterest: '', rcCode: '', termsAgreement: false }));
    setOwnProgramme(false); setAttempted(false); setErr(''); setRcVerified('idle');
    setPaymentReference(''); setTransferAmount(''); setSubmitted(false); setPaymentVerified(false);
    router.replace(form.enrollmentType ? `${STUDENT_REGISTRATION_PATH}?type=${form.enrollmentType}` : STUDENT_REGISTRATION_PATH);
    window.scrollTo({ top: 0 });
  };

  const paymentStatus = searchParams?.get('payment');
  const paymentRef = searchParams?.get('reference');
  const et = form.enrollmentType;

  const schedules = et ? offers?.[et] ?? [] : [];
  const partPercent = offers?.partPercent ?? USUAL_OFFERS.partPercent;
  const selectedSchedule = schedules.find(s => s.value === form.preferredSchedule);
  const tuitionTotal = selectedSchedule ? fromCourse?.price || selectedSchedule.fee : 0;
  const firstPart = Math.round((tuitionTotal * partPercent) / 100);
  const suggestedDeposit = paymentPlan === 'instalment' ? firstPart : tuitionTotal;

  const bankTransferSettlement = useMemo(() => {
    if (paymentMethod !== 'bank_transfer' || !tuitionTotal) return null;
    return resolveBankTransferSettlement({
      totalTuition: tuitionTotal,
      declaredAmount: transferAmount,
      selectedPlan: paymentPlan,
      depositPercent: partPercent,
    });
  }, [paymentMethod, transferAmount, paymentPlan, tuitionTotal, partPercent]);

  /** Validation feedback shown beside each incomplete field. */
  const problems = useMemo(() => {
    const p: Partial<Record<keyof Form | 'payment', string>> = {};
    if (!form.enrollmentType) p.enrollmentType = 'Please select an enrolment pathway.';
    if (!form.fullName.trim()) p.fullName = "Please enter the student's full name.";
    if (!form.grade) p.grade = 'Please select a class or grade.';
    if (!form.dateOfBirth) p.dateOfBirth = 'Please enter the date of birth.';
    else if (new Date(form.dateOfBirth).getTime() > Date.now()) p.dateOfBirth = 'Date of birth cannot be in the future.';
    if (!form.gender) p.gender = 'Please select gender.';
    if (et === 'school' && !form.partnerSchoolId) p.partnerSchoolId = 'Please select a partner school.';
    if (!isAdult && !form.parentName.trim()) p.parentName = "Please enter the parent or guardian's full name.";
    if (!form.parentPhone.trim()) p.parentPhone = 'Please enter a WhatsApp phone number.';
    else if (!isValidWhatsApp(formatWhatsApp(form.parentPhone))) p.parentPhone = 'Enter a valid phone number (e.g., 08012345678 for Nigeria or include your country code).';
    if (!form.parentEmail.trim()) p.parentEmail = 'Please enter an email address for receipts and login details.';
    else if (!validateEmail(form.parentEmail)) p.parentEmail = 'Please enter a valid email address.';
    if (!programme) p.courseInterest = 'Please select a learning track.';
    if (!selectedSchedule) p.preferredSchedule = 'Please select a programme schedule.';
    if (form.preferredSchedule === 'Holiday Programme' && !form.rcCode.trim()) p.rcCode = "Please enter the student's Rillcod ID code.";
    if (!isNativeApp && paymentMethod === 'bank_transfer' && (bankTransferSettlement?.ok !== true || !paymentReference.trim() || uploadingReceipt)) p.payment = 'Please complete the bank transfer details and upload your receipt.';
    if (!form.termsAgreement) p.termsAgreement = 'Please agree to the terms to continue.';
    return p;
  }, [form, et, isAdult, programme, selectedSchedule, isNativeApp, paymentMethod, bankTransferSettlement, paymentReference, uploadingReceipt]);

  useEffect(() => {
    if (isNativeApp || bankAccounts) return;
    createClient()
      .from('payment_accounts')
      .select('bank_name, account_number, account_name, label')
      .eq('is_active', true)
      .in('owner_type', ['rillcod', 'global'])
      .then(({ data, error }) => {
        // This read runs as anon on a public page. It returned nothing at all
        // until 20260929000116 added a policy for the visitor role, and the
        // empty result was swallowed here — so the bank transfer panel rendered
        // with no account to pay into and nobody found out. Record that the
        // lookup resolved with nothing so the panel can say so out loud.
        if (error) console.warn('[registration] bank account lookup failed:', error.message);
        setBankAccounts(data ?? []);
      });
  }, [isNativeApp, bankAccounts]);

  useEffect(() => {
    if (paymentMethod !== 'bank_transfer' || !tuitionTotal) return;
    setTransferAmount((prev) => (prev.trim() ? prev : String(suggestedDeposit)));
  }, [paymentMethod, paymentPlan, tuitionTotal, suggestedDeposit]);

  const handleReceiptUpload = async (file: File) => {
    if (!isAllowedReceiptFile(file)) {
      setErr('Please add a photo or a PDF of the receipt.');
      return;
    }
    setUploadingReceipt(true);
    try {
      const body = new FormData();
      body.append('file', file);
      if (paymentReference.startsWith('http') || paymentReference.startsWith('/')) {
        body.append('previousUrl', paymentReference);
      }
      const { response, data } = await fetchActionJson<{ url: string; error: string }>(
        '/api/summer-school/receipt',
        { method: 'POST', body },
        'Receipt upload is taking longer than expected. Please try again.',
        30_000,
      );
      if (!response.ok) {
        if (response.status >= 500) console.error('Receipt upload failed', { status: response.status, data });
        throw new Error('Receipt upload failed. Please try a smaller file or check your connection.');
      }
      setPaymentReference(data.url as string);
    } catch (e: unknown) {
      console.error('Receipt upload request failed', e);
      setErr(
        e instanceof Error && e.message
          ? e.message
          : 'Receipt upload failed. Please try again.',
      );
    } finally {
      setUploadingReceipt(false);
    }
  };

  useEffect(() => {
    if (paymentStatus !== 'success' || !paymentRef) return;
    let cancelled = false;

    setVerifyingPayment(true);
    setPaymentError('');

    void (async () => {
      try {
        const { response, data } = await fetchActionJson<{
          ok: boolean; error: string; autoOnboarded: boolean;
        }>(
          `/api/payments/registration/verify?reference=${encodeURIComponent(paymentRef)}`,
          {},
          'Payment verification is taking longer than expected. Please wait or contact support.',
        );
        if (cancelled) return;
        if (!response.ok || !data.ok) {
          if (response.status >= 500) console.error('Payment verify backend error', { status: response.status, data });
          setPaymentError(
            response.status < 500 && typeof data.error === 'string' && data.error
              ? data.error
              : 'Payment could not be verified. Please contact support if you were charged.',
          );
          return;
        }
        setPaymentVerified(true);
        forget();
        setAutoOnboarded(!!data.autoOnboarded);
      } catch (e: unknown) {
        if (cancelled) return;
        console.error('Payment verify request failed', e);
        setPaymentError(
          e instanceof Error && e.message
            ? e.message
            : 'Payment verification failed. Please contact support.',
        );
      } finally {
        if (!cancelled) setVerifyingPayment(false);
      }
    })();

    return () => { cancelled = true; };
  }, [paymentStatus, paymentRef, forget]);

  const bigButton = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-bold transition-opacity hover:opacity-90 disabled:opacity-60 sm:text-sm';
  const again = <button type="button" onClick={nextLearner} className={`${bigButton} bg-primary text-primary-foreground`}>Enrol Another Student</button>;

  if (submitted) {
    return (
      <div className="mx-auto w-full max-w-lg space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><Check className="h-6 w-6" /></span>
          <div>
            <h2 className="text-xl font-bold text-foreground">Enrolment Saved for {form.fullName}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {bankTransferSubmitted ? 'Once our team verifies your bank transfer, student portal login details will be emailed to you.' : 'Check your email for the next steps. Student portal login details are sent as soon as payment is confirmed.'}
            </p>
          </div>
        </div>
        {registrationReference && !registrationReference.startsWith('http') && (
          <p className="text-sm text-muted-foreground">Reference: <span className="select-all break-all font-semibold text-foreground">{registrationReference}</span></p>
        )}
        {paymentEmailSent ? (
          <p className="rounded-xl bg-muted/40 p-4 text-sm text-foreground">A confirmation email was sent to <strong className="break-all">{form.parentEmail}</strong>. Please check your spam folder if you do not see it.</p>
        ) : (
          <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
            <p className="text-sm text-foreground">We could not deliver the confirmation email to <strong className="break-all">{form.parentEmail}</strong>. {emailDeliveryError && !/email/i.test(emailDeliveryError) ? emailDeliveryError : 'Your enrolment has been saved safely.'}</p>
            <button type="button" onClick={resendPaymentEmail} disabled={resendingPaymentEmail} className={`${bigButton} bg-amber-700 text-white`}>
              {resendingPaymentEmail && <Loader2 className="h-4 w-4 animate-spin" />} Resend Confirmation Email
            </button>
          </div>
        )}
        {submittedBalanceDue != null && submittedBalanceDue > 0 && (
          <p className="text-sm text-muted-foreground">
            {submittedAmountPaid ? <>Amount received: ₦{submittedAmountPaid.toLocaleString()}. </> : null}
            Remaining balance of <strong className="text-foreground">₦{submittedBalanceDue.toLocaleString()}</strong> is due before Week 3.{' '}
            <Link href={`${TERM_BALANCE_PATH}?email=${encodeURIComponent(form.parentEmail.trim().toLowerCase())}`} className="font-semibold text-primary underline underline-offset-2">Pay balance</Link>
          </p>
        )}
        {again}
        <Link href={isNativeApp ? '/login' : '/'} className={`${bigButton} border border-border text-foreground`}>{isNativeApp ? 'Go to Sign In' : 'Return to Home'}</Link>
      </div>
    );
  }

  if (paymentStatus === 'success') {
    return (
      <div className="mx-auto w-full max-w-lg space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-3">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${paymentVerified ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`}>
            {verifyingPayment ? <Loader2 className="h-6 w-6 animate-spin" /> : paymentVerified ? <Check className="h-6 w-6" /> : <Clock className="h-6 w-6" />}
          </span>
          <div>
            <h2 className="text-xl font-bold text-foreground">{verifyingPayment ? 'Verifying Your Payment' : paymentVerified ? 'Payment Confirmed' : 'Payment Verification Pending'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {verifyingPayment
                ? 'Please wait a few seconds while we confirm your transaction.'
                : paymentVerified
                  ? autoOnboarded
                    ? 'Student portal login credentials have been sent to your email. You can sign in right away.'
                    : 'Our admissions team will activate the student account and email the login credentials shortly.'
                  : paymentError || 'If your account was debited, please do not pay again — share the reference below with our support team.'}
            </p>
          </div>
        </div>
        {paymentRef && <p className="text-sm text-muted-foreground">Reference: <span className="select-all break-all font-semibold text-foreground">{paymentRef}</span></p>}
        {!verifyingPayment && !paymentVerified && (
          <button type="button" onClick={() => window.location.reload()} className={`${bigButton} bg-primary text-primary-foreground`}>Retry Verification</button>
        )}
        {paymentVerified && again}
        {!verifyingPayment && <Link href={isNativeApp || autoOnboarded ? '/login' : '/'} className={`${bigButton} border border-border text-foreground`}>{isNativeApp || autoOnboarded ? 'Go to Sign In' : 'Return to Home'}</Link>}
      </div>
    );
  }

  const bad = attempted ? problems : {};
  const programmes: Array<{ value: string; label: string }> = et === 'school' ? [...SCHOOL_PROGRAMME_OPTIONS] : (offers?.programmes ?? []).map((p) => ({ value: p.name, label: SCHOOL_PROGRAMME_OPTIONS.find((o) => o.value === p.name)?.label ?? p.name }));
  /** The lowest fee, told before anything is chosen. The phone app shows no prices. */
  const feeTag = (list?: Array<{ fee: number }>) => {
    if (isNativeApp || !list?.length) return undefined;
    const fees = list.map((s) => s.fee);
    const least = Math.min(...fees);
    return `${least < Math.max(...fees) ? 'From ' : ''}₦${least.toLocaleString('en-NG')} a term`;
  };
  const answered = (...boxes: Array<keyof typeof problems>) => boxes.every((box) => !problems[box]);
  const followsClass = !ownProgramme && Boolean(programmeForClass(form.grade));

  return (
    <div className="mx-auto w-full max-w-2xl py-2 lg:max-w-6xl">
      {!isNativeApp && (
        <Link href="/" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Home
        </Link>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-7">
      <Welcome app={isNativeApp} />
      <div>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="space-y-7 rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-8">
        {kept && <KeptNote onClear={() => { forget(); setForm({ ...defaultForm, enrollmentType: et, preferredSchedule: et === 'school' ? 'Termly Programme' : '' }); setOwnProgramme(false); setAttempted(false); }} />}

        <FormPart step={1} done={answered('enrollmentType')} title="Choose an Enrolment Pathway">
          {/* The school fee is intentionally omitted here so it is not compared beside online classes; it appears at checkout. */}
          <Choices label="Choose an Enrolment Pathway" hideLabel name="where" columns={1} value={et} onChange={(v) => selectPath(v as TermEnrollmentType)} problem={bad.enrollmentType}
            options={[
              { value: 'school', label: 'Partner School Programme', icon: <School className="size-5" />, note: 'For students enrolled at a Rillcod partner school.' },
              ...(noPlainOnline ? [] : [{ value: 'online', label: 'Online Termly Classes', icon: <House className="size-5" />, tag: feeTag(offers?.online), note: 'Live scheduled classes for children, teenagers, and adult learners.' }]),
            ]} />
          {specialLoaded && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {openClasses.length ? 'Or join a Live Online Programme' : 'Seasonal Programmes'}
                </span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <div className="space-y-3">
                {openClasses.length
                  ? openClasses.map((c) => <SpecialChoice key={c.slug ?? c.href} open cta={c} app={isNativeApp} />)
                  : <SpecialChoice open={false} cta={specialCta} app={isNativeApp} />}
              </div>
            </div>
          )}
        </FormPart>

        {et && (
          <>
            <FormPart step={2} done={answered('fullName', 'grade', 'dateOfBirth', 'gender', 'partnerSchoolId')} title="Student Information">
              <Field label="Full Name" problem={bad.fullName}>
                <input name="fullName" value={form.fullName} onChange={set} onBlur={captureOnBlur} autoComplete="off" className={boxLook(!!bad.fullName)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Class / Grade" problem={bad.grade}>
                  <select name="grade" value={form.grade} onChange={set} className={boxLook(!!bad.grade)}>
                    <option value="">Select class</option>
                    <SchoolClassOptions />
                    {et === 'online' && (
                      <optgroup label="Post-Secondary / Adult">
                        <option value="Adult">Adult Learner</option>
                      </optgroup>
                    )}
                  </select>
                </Field>
                <Field label="Date of Birth" problem={bad.dateOfBirth}>
                  <input type="date" name="dateOfBirth" value={form.dateOfBirth} onChange={set} className={boxLook(!!bad.dateOfBirth)} />
                </Field>
              </div>
              <Choices label="Gender" name="gender" value={form.gender} onChange={(v) => put('gender', v)} problem={bad.gender}
                options={[{ value: 'Male', label: 'Male' }, { value: 'Female', label: 'Female' }]} />
              {et === 'school' && (
                <Field label="Partner School" problem={schoolsError || bad.partnerSchoolId}
                  hint={!schoolsLoading ? <>School not listed? {noPlainOnline ? (openClasses.length ? 'Select a live online programme above, or ' : 'You can ') : <>Select <button type="button" onClick={() => selectPath('online')} className="font-semibold text-primary underline underline-offset-2">Online Termly Classes</button>, or </>}<Link href="/school-registration" className="font-semibold text-primary underline underline-offset-2">register your school as a partner</Link>.</> : undefined}>
                  <select name="partnerSchoolId" value={form.partnerSchoolId} onChange={set} disabled={schoolsLoading} className={boxLook(!!bad.partnerSchoolId)}>
                    <option value="">{schoolsLoading ? 'Loading partner schools…' : 'Select partner school'}</option>
                    {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
              )}
            </FormPart>

            <FormPart step={3} done={answered('parentName', 'parentPhone', 'parentEmail')} title={isAdult ? 'Contact Information' : 'Parent / Guardian Contact'}>
              {!isAdult && (
                <>
                  <Field label="Parent / Guardian Full Name" problem={bad.parentName}>
                    <input name="parentName" value={form.parentName} onChange={set} onBlur={captureOnBlur} autoComplete="name" className={boxLook(!!bad.parentName)} />
                  </Field>
                  <Choices label="Relationship to Student" name="relation" columns={3} value={form.parentRelationship} onChange={(v) => put('parentRelationship', v)}
                    options={[{ value: 'Mother', label: 'Mother' }, { value: 'Father', label: 'Father' }, { value: 'Guardian', label: 'Guardian' }]} />
                </>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="WhatsApp Number" problem={bad.parentPhone}>
                  <input type="tel" inputMode="tel" name="parentPhone" value={form.parentPhone} onChange={set} onBlur={captureOnBlur} autoComplete="tel" placeholder="08012345678" className={boxLook(!!bad.parentPhone)} />
                </Field>
                <Field label="Email Address" problem={bad.parentEmail} hint="Receipts and student portal login details will be sent here.">
                  <input type="email" inputMode="email" name="parentEmail" value={form.parentEmail} onChange={set} onBlur={() => { setEmailHint(suggestEmail(form.parentEmail)); captureOnBlur(); }} autoComplete="email" className={boxLook(!!bad.parentEmail)} />
                  {emailHint && (
                    <button type="button" onClick={() => { put('parentEmail', emailHint); setEmailHint(null); }} className="min-h-11 text-left text-sm font-semibold text-primary">Did you mean {emailHint}? Click to apply.</button>
                  )}
                </Field>
              </div>
            </FormPart>

            <FormPart step={4} done={answered('courseInterest', 'preferredSchedule', 'rcCode', 'payment')} title={isNativeApp ? 'Programme Selection' : 'Programme & Payment'}>
              {followsClass ? (
                <p className="rounded-xl border border-border/80 bg-muted/30 px-4 py-3 text-sm text-foreground">
                  Recommended track for {form.grade}: <strong>{programme}</strong>.{' '}
                  <button type="button" onClick={() => { put('courseInterest', programme); setOwnProgramme(true); }} className="font-semibold text-primary underline underline-offset-2">Change track</button>
                </p>
              ) : (
                <Field label="Learning Track" problem={bad.courseInterest}>
                  <select name="courseInterest" value={form.courseInterest} onChange={(e) => { setOwnProgramme(true); set(e); }} className={boxLook(!!bad.courseInterest)}>
                    <option value="">Select learning track</option>
                    {programmes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
              )}
              <Choices label="Programme Schedule" name="time" columns={1} value={form.preferredSchedule} onChange={(v) => { put('preferredSchedule', v); setTransferAmount(''); }} problem={bad.preferredSchedule}
                options={schedules.map((s) => {
                  const price = isNativeApp || et === 'school' ? '' : `₦${(fromCourse?.price || s.fee).toLocaleString('en-NG')}`;
                  const covers = s.value === 'Termly Programme' ? 'Includes in-school practical sessions and full access to the student portal.' : s.value === 'Holiday Programme' ? 'Exclusively for existing students with a Rillcod ID code.' : '';
                  return { value: s.value, label: s.label, note: [price && (covers ? `${price}.` : `${price} per term`), covers].filter(Boolean).join(' ') || undefined };
                })} />
              {offersFailed && !offers && (
                <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
                  Could not load programme schedules. <button type="button" onClick={() => void loadOffers()} className="min-h-11 font-bold underline underline-offset-2">Retry</button>
                </p>
              )}
              {et === 'school' && form.preferredSchedule === 'Holiday Programme' && (
                <Field label="Rillcod Student ID Code" problem={rcError || bad.rcCode} hint={rcVerified === 'verifying' ? 'Verifying…' : rcVerified === 'valid' ? 'ID verified.' : 'Starts with RC- (printed on the student ID card)'}>
                  <input name="rcCode" value={form.rcCode} onChange={(e) => { set(e); setRcVerified('idle'); setRcError(''); setErr(''); }} autoCapitalize="characters" autoComplete="off" placeholder="RC-7K2M9QXA" className={boxLook(!!(rcError || bad.rcCode))} />
                </Field>
              )}
              {!isNativeApp && tuitionTotal > 0 && (
                <PaymentBox total={tuitionTotal} deposit={firstPart} depositPercent={partPercent} canSplit={canSplit}
                  plan={paymentPlan === 'instalment' ? 'part' : 'full'} onPlan={(plan) => { setPaymentPlan(plan === 'part' ? 'instalment' : 'full'); setTransferAmount(''); }}
                  method={paymentMethod} onMethod={setPaymentMethod} accounts={bankAccounts} amount={transferAmount} onAmount={setTransferAmount} settlement={bankTransferSettlement}
                  reference={paymentReference} onReference={setPaymentReference} uploading={uploadingReceipt} onReceipt={(f) => void handleReceiptUpload(f)} attempted={attempted} />
              )}
            </FormPart>

            <MoreQuestions>
              {et === 'online' && (
                <Field label={isAdult ? 'Workplace or Institution' : 'Current School'}>
                  <input name="currentSchool" value={form.currentSchool} onChange={set} className={boxLook()} />
                </Field>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="City / Town">
                  <input name="city" value={form.city} onChange={set} className={boxLook()} />
                </Field>
                <Field label="State">
                  <select name="state" value={form.state} onChange={set} className={boxLook()}>
                    <option value="">Select state</option>
                    {NIGERIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="How did you hear about Rillcod?">
                <select name="hearAboutUs" value={form.hearAboutUs} onChange={set} className={boxLook()}>
                  <option value="">Select an option</option>
                  {REGISTRATION_HEAR_ABOUT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            </MoreQuestions>

            <div className="space-y-4 border-t border-border pt-6">
              <Agree name="termsAgreement" checked={form.termsAgreement} onChange={(on) => put('termsAgreement', on)} problem={bad.termsAgreement}>
                I confirm these details are accurate and agree to the <Link href="/terms-of-service" target="_blank" className="font-semibold text-primary underline underline-offset-2">Terms of Service</Link>.
              </Agree>
              {err && (
                <div role="alert" className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-700 dark:text-rose-300">
                  <p>{err}</p>
                  {existingLearnerNext && <Link href={existingLearnerNext} className={`${bigButton} bg-primary text-primary-foreground`}>Sign in</Link>}
                </div>
              )}
              <button type="submit" disabled={loading || uploadingReceipt} className={`${bigButton} min-h-14 bg-primary text-primary-foreground sm:text-base`}>
                {loading
                  ? <><Loader2 className="h-5 w-5 animate-spin" /> Submitting…</>
                  : <>{isNativeApp || paymentMethod === 'bank_transfer' ? 'Submit Enrolment' : tuitionTotal ? `Proceed to Pay ₦${suggestedDeposit.toLocaleString('en-NG')}` : 'Proceed to Payment'} <ArrowRight className="h-5 w-5" /></>}
              </button>
            </div>
          </>
        )}
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-1 text-sm text-muted-foreground">
      <p>Your progress is saved automatically on this device.</p>
      <a href={manualWhatsAppUrl(brandContact.phone, 'Hello Rillcod. I am enrolling a student and have a question.')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary"><MessageCircle className="size-5" aria-hidden /> Need help? Chat on WhatsApp</a>
      <p>
        Already enrolled? <Link href="/login" className="font-semibold text-primary underline underline-offset-2">Sign in</Link> or <Link href={TERM_BALANCE_PATH} className="font-semibold text-primary underline underline-offset-2">pay a balance</Link>.
      </p>
      </div>
      </div>
      </div>
    </div>
  );
}
