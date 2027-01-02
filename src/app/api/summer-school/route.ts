import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { env } from '@/config/env';
import { validateSummerSchoolPayload } from '@/lib/form-helpers';
import { sendNativeEnrolmentAcknowledgement } from '@/lib/registration/native-enrolment-email';
import { getSummerSchoolAdminClient } from '@/lib/summer-school/admin';
import {
  getSpecialProgramById,
  getSpecialProgramBySlug,
  getFeaturedSpecialProgram,
} from '@/lib/special-programs/queries';
import {
  getSpecialTotalTuition,
  getSpecialTuitionAmount,
  isPromotable,
  specialProgramPublicPath,
  type SpecialProgramPage,
} from '@/lib/special-programs/types';
import { abroadRule, type Place, classTimes, atPrice, groupOf, groupPrice, PRICE_REASON, restDueOn, sayDue } from '@/lib/special-programs/small-group';
import { isFamily, leftIn, WAITING_TAG, PAYING_MINUTES, wantsMark } from '@/lib/special-programs/places';
import { bookingsOf, ofChild, teachersBusy, type BookedLearner } from '@/lib/special-programs/private-bookings';
import { tellAboutFreeLesson } from '@/lib/special-programs/free-lesson';
import { sayTime } from '@/lib/timetable/class-times';
import { allPlans, atPlan, bookingMarks, bookingRows, isFree, isPaid, perWeek, readBooking, lessonDates, privateOf, readTimes, RENEW_DAYS, teacherFor, withoutOurMarks, type Booking } from '@/lib/special-programs/private-lessons';
import { lagosToday } from '@/lib/special-programs/small-group';
import { captureIntakeLead } from '@/lib/crm/intake-capture';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';
import { createPendingPayment, removePendingPayment } from '@/lib/payments/pending-transaction';

import { sendRegistrationPaymentEmail } from '@/lib/registration/payment-link-email';
import { parseBankTransferReference } from '@/lib/summer-school/receipt-upload';
import {
  buildProspectNotesString,
  buildSpecialProgramGatewayMeta,
  bankTransferProofMatches,
  classifyRegistrationDuplicate,
  filterSameProgramRegistrations,
  mergeProspectRegistrationRows,
  parentPhoneTail,
  resolveProgramTuitionContext,
  resolveRegistrationCharge,
} from '@/lib/summer-school/registration-intake';
import { notifySpecialProgramAdminOps } from '@/lib/summer-school/admin-ops-notify';
import { supersedePendingAttempts } from '@/lib/finance/supersede-pending';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    let { student_name, parent_name, parent_phone, parent_email, age, gender, current_class, payment_plan = 'full' } = body;
    const {
      student_phone,
      school,
      preferred_mode,
      hear_about_us,
      payment_method = 'paystack',
      payment_reference,
      transfer_amount,
      parent_consent,
      whatsapp_consent,
      special_program_id,
      special_program_slug,
      is_app_enrolment,
      lives,
      waiting_list,
      again,
    } = body;
    const additional_info = withoutOurMarks(body.additional_info);
    const waiting = waiting_list === true;

    let specialPage: SpecialProgramPage | null = null;
    if (special_program_id) {
      specialPage = await getSpecialProgramById(String(special_program_id));
    } else if (special_program_slug) {
      specialPage = await getSpecialProgramBySlug(String(special_program_slug), { requirePublished: true });
    } else {
      specialPage = await getFeaturedSpecialProgram();
    }
    if ((special_program_id || special_program_slug) && (!specialPage || !specialPage.is_published)) {
      return NextResponse.json(
        { error: 'This special programme is not available for public registration.' },
        { status: 404 },
      );
    }


    // Nothing is open, so there is no programme, price or class to take money for.
    if (!specialPage) {
      return NextResponse.json({ error: 'Nothing is open for registration now.' }, { status: 404 });
    }
    if (!isPromotable(specialPage)) {
      return NextResponse.json(
        { error: `Registration for ${specialPage.title} is closed.` },
        { status: 403 },
      );
    }

    // Private lessons: a family carrying on is already known, so their details come from our own record.
    const offered = privateOf(specialPage);
    /** No time suited them, so they only leave their name: no plan, no times and no money. */
    const waitsForTime = Boolean(offered && waiting);
    const lessons = waitsForTime ? null : offered;
    const plan = (lessons && allPlans(lessons).find((p) => p.months === Number(body.months) && (body.per_week == null || perWeek(lessons, p) === Number(body.per_week)))) || null;
    const need = lessons ? perWeek(lessons, plan) : 0;
    /** The free first lesson: one time, one day, nothing to pay. */
    const free = Boolean(plan && isFree(plan));
    const wanted = lessons ? readTimes(body.times, need) : null;
    let booked: BookedLearner[] = [];
    let before: BookedLearner | null = null;
    if (lessons) {
      if (!plan) return NextResponse.json({ error: 'Choose how many months.' }, { status: 400 });
      if (!wanted) return NextResponse.json({ error: need === 1 ? 'Choose a lesson time.' : `Choose ${need} lesson times, on different days.` }, { status: 400 });
      const db = getSummerSchoolAdminClient();
      booked = await bookingsOf(db, specialPage);
      specialPage = atPlan(specialPage, plan);
      payment_plan = 'full';
      if (again) {
        before = booked.find((b) => b.id === String(again) && isPaid(b)) ?? null;
        if (!before) return NextResponse.json({ error: 'We could not find these lessons. Please register again from the start.' }, { status: 404 });
        const { data: known, error: knownError } = await db.from('prospective_students')
          .select('full_name, parent_name, parent_phone, parent_email, age, gender, grade').eq('id', before.id).maybeSingle();
        if (knownError || !known) return NextResponse.json({ error: 'We could not read your details. Please try again.' }, { status: 500 });
        ({ full_name: student_name, parent_name, parent_phone, parent_email, gender, grade: current_class } = known);
        age = Math.max(Number(known.age) || 0, specialPage.content.age_min ?? 0);
      }
    }

    const programTitle = specialPage.title;
    const programLabel = specialPage.title;

    if (!student_name || !parent_name || !parent_phone) {
      return NextResponse.json(
        { error: 'Learner name, contact name, and WhatsApp phone are required' },
        { status: 400 }
      );
    }

    // Consent: parent/guardian for minors, or the adult/individual learner themselves.
    if (parent_consent !== true) {
      return NextResponse.json(
        { error: 'Consent is required. Adults/individuals may consent for themselves; parents/guardians consent for minors.' },
        { status: 400 }
      );
    }

    const group = groupOf(specialPage);
    if (group.online_only && preferred_mode !== 'Online') {
      return NextResponse.json({ error: `${programTitle} is taught online only.` }, { status: 400 });
    }
    const place: Place = before ? before.place : lives === 'uk' || lives === 'abroad' ? lives : 'nigeria';
    const abroad = Boolean(abroadRule(group, place));
    if (abroad && payment_method === 'bank_transfer' && !waiting) {
      return NextResponse.json({ error: 'Families outside Nigeria pay online by card.' }, { status: 400 });
    }

    const validationError = validateSummerSchoolPayload({
      is_app_enrolment: waiting || free || undefined,
      student_name,
      parent_name,
      parent_phone,
      parent_email,
      student_phone,
      age,
      preferred_mode,
      payment_method,
      payment_plan,
      payment_reference,
    });
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    let parsedBankTransfer: ReturnType<typeof parseBankTransferReference> | null = null;
    if (payment_method === 'bank_transfer' && !waiting) {
      parsedBankTransfer = parseBankTransferReference(payment_reference);
      if (!parsedBankTransfer.ok) {
        return NextResponse.json({ error: parsedBankTransfer.error }, { status: 400 });
      }
    }

    const ageNum = typeof age === 'number' ? age : parseInt(String(age ?? ''), 10);
    const pageAgeMin = specialPage?.content?.age_min ?? 8;
    const pageAgeMax = specialPage?.content?.age_max ?? 99;
    if (Number.isFinite(ageNum) && (ageNum < pageAgeMin || ageNum > pageAgeMax)) {
      return NextResponse.json(
        { error: `Age must be between ${pageAgeMin} and ${pageAgeMax} for this programme (kids, teens, adults & individuals welcome where allowed).` },
        { status: 400 }
      );
    }

    const emailNorm = parent_email!.trim().toLowerCase();

    try {
      await checkCustomRateLimit({ key: emailNorm, max: 10, window: 300 });
    } catch (err) {
      if (err instanceof RateLimitError) {
        return NextResponse.json(
          { error: 'That was many tries in a short time. Please wait five minutes, then try again.' },
          { status: 429 }
        );
      }
      throw err;
    }

    const ip = getClientIp(req);
    if (ip !== '127.0.0.1') {
      try {
        await checkCustomRateLimit({ key: `ss-reg:${ip}`, max: 10, window: 600 });
      } catch (err) {
        if (err instanceof RateLimitError) {
          return NextResponse.json({ error: 'Too many requests from this network.' }, { status: 429 });
        }
      }
    }

    const supabase = getSummerSchoolAdminClient();
    const studentNameTrimmed = student_name.trim();

    // Duplicate guard — scoped to THIS child so a parent can still register siblings.
    // Matched by parent EMAIL *or* parent PHONE + child name, so a typo'd/changed email
    // (e.g. "ausiat1@gmail.coom" vs the real address) can't create a twin row.
    // Already paid/active → blocked; partially paid → "pay balance"; unpaid → reuse row + new Paystack link.
    const phoneTail = parentPhoneTail(parent_phone);

    const { data: byEmail } = await supabase
      .from('prospective_students')
      .select('id, status, created_at, course_interest, notes')
      .eq('parent_email', emailNorm)
      .ilike('full_name', studentNameTrimmed)
      .in('status', ['enquiry', 'unpaid', 'pending_verification', 'partially_paid', 'paid', 'active'])
      .order('created_at', { ascending: false });

    let byPhone: any[] = [];
    if (phoneTail) {
      const { data } = await supabase
        .from('prospective_students')
        .select('id, status, created_at, parent_phone, course_interest, notes')
        .ilike('full_name', studentNameTrimmed)
        .ilike('parent_phone', `%${phoneTail}%`)
        .in('status', ['enquiry', 'unpaid', 'pending_verification', 'partially_paid', 'paid', 'active']);
      byPhone = data ?? [];
    }

    const childRegs = filterSameProgramRegistrations(
      mergeProspectRegistrationRows(byEmail ?? [], byPhone),
      specialPage,
    );

    const { data: studentMatch } = await supabase
      .from('students')
      .select('id, user_id')
      .ilike('parent_email', emailNorm)
      .ilike('full_name', studentNameTrimmed)
      .eq('enrollment_type', 'special')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    let enrolledChild: { id: string } | null = null;
    if (!specialPage) {
      enrolledChild = studentMatch ? { id: studentMatch.id } : null;
    } else if (studentMatch?.user_id && specialPage.program_id) {
      const { data: exactEnrollment } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', studentMatch.user_id)
        .eq('program_id', specialPage.program_id)
        .eq('role', 'student')
        .in('status', ['active', 'completed'])
        .limit(1)
        .maybeSingle();
      enrolledChild = exactEnrollment;
    }

    // A private booking can be made again once the last one is nearly over. Only an unfinished try is used again.
    const mine = lessons ? ofChild(booked, { child: studentNameTrimmed, email: emailNorm }).filter(isPaid) : [];
    if (free && childRegs.some((r) => r.status !== 'unpaid' && readBooking(r.notes))) {
      return NextResponse.json({ error: `${studentNameTrimmed} has already booked a free lesson or paid for lessons. Choose a monthly plan to go on.` }, { status: 409 });
    }
    const lastDay = mine.map((b) => b.booking.until).sort().at(-1) ?? null;
    if (lastDay && Date.parse(lastDay) - Date.parse(lagosToday()) > RENEW_DAYS * 86_400_000) {
      return NextResponse.json({ error: `${studentNameTrimmed} already has lessons until ${lastDay}. You can pay for the next ones in the last two weeks.` }, { status: 409 });
    }
    const regs = offered ? childRegs.filter((r) => !free && ['unpaid', 'enquiry'].includes(r.status) && !isFree(readBooking(r.notes))) : childRegs;
    const duplicate = classifyRegistrationDuplicate(regs, offered || groupOf(specialPage).online_only ? null : enrolledChild?.id ?? null, studentNameTrimmed);
    if (duplicate.kind === 'block_settled') {
      return NextResponse.json(
        { error: `${duplicate.studentName} is already registered for ${programTitle}. Please log in. There is no need to register again.` },
        { status: 409 }
      );
    }
    if (duplicate.kind === 'block_balance') {
      return NextResponse.json(
        { error: `${duplicate.studentName} is already registered with an outstanding balance. Please use the “Pay Balance” option or contact support — no need to register again.` },
        { status: 409 }
      );
    }

    const reusable = duplicate.kind === 'reuse' ? duplicate.row : null;

    let booking: Booking | null = null;
    if (lessons && plan && wanted) {
      // Checked again here: somebody else may have taken a time while this family was typing.
      const own = ofChild(booked, { child: studentNameTrimmed, email: emailNorm });
      const latest = mine.find((b) => b.booking.until === lastDay);
      const teacher = teacherFor(lessons, wanted, await teachersBusy(supabase, specialPage, booked, own), latest?.booking.teacher);
      if (!teacher) return NextResponse.json({ error: 'One of those times has just been taken. Please choose again.', times_gone: true }, { status: 409 });
      booking = { times: wanted, teacher, months: plan.months, ...lessonDates(wanted, plan.months, { after: lastDay }) };
    }

    // A place is checked again here, because the last one can go while a family is typing.
    const left = await leftIn(supabase, specialPage, reusable?.id);
    if (left === 0 && !waiting) {
      return NextResponse.json({ error: 'The last place has just gone. Join the waiting list and we will tell you when one opens.', full: true }, { status: 409 });
    }
    // A place opened while they were asking to wait: offer it instead.
    if (waiting && !waitsForTime && left !== 0) {
      return NextResponse.json({ error: 'Good news: there is a place now. You can register and pay.', places_left: left }, { status: 409 });
    }

    const price = groupPrice(specialPage, {
      mode: preferred_mode,
      place,
      family: await isFamily(supabase, specialPage, { email: emailNorm, phoneTail, studentName: studentNameTrimmed }),
      monthly: payment_plan === 'installment',
    });
    const tuition = resolveProgramTuitionContext(atPrice(specialPage, price, preferred_mode), preferred_mode, payment_plan);
    const chargeResult = resolveRegistrationCharge({
      paymentMethod: waiting || free ? 'paystack' : payment_method,
      paymentPlan: payment_plan,
      tuition,
      transferAmount: transfer_amount,
    });
    if (!chargeResult.ok) {
      return NextResponse.json({ error: chargeResult.error }, { status: 400 });
    }
    const { chargeAmount, balanceDue, effectivePaymentPlan, totalTuition } = chargeResult.charge;
    // The early and family prices are for paying at once, whichever way the money is sent.
    if (group.pay_monthly && payment_plan !== 'installment' && balanceDue > 0) {
      return NextResponse.json({ error: `Paying for the term is ₦${totalTuition.toLocaleString('en-NG')} at once. To pay in two parts, choose Monthly.` }, { status: 400 });
    }
    const restDue = balanceDue > 0 ? restDueOn(specialPage) : null;

    const courseInterest = `${current_class ? current_class + ' ' : ''}${programLabel}`;
    const initialStatus = waiting || free ? 'enquiry' : payment_method === 'paystack' ? 'unpaid' : 'pending_verification';

    const notesStr = buildProspectNotesString({
      studentPhone: student_phone,
      additionalInfo: additional_info,
      whatsappConsent: whatsapp_consent,
      isAppEnrolment: is_app_enrolment,
      specialPageId: specialPage?.id,
      programTitle,
      marks: [...(booking ? bookingMarks(booking) : []), waiting ? WAITING_TAG : '', waitsForTime ? wantsMark(body.wants) : '', price.reason === 'usual' ? '' : `[${PRICE_REASON[price.reason]}]`].filter(Boolean),
    });

    const prospectPayload = {
      full_name: student_name,
      email: emailNorm,
      parent_name,
      parent_phone,
      parent_email: emailNorm,
      grade: current_class || null,
      school_id: null,
      school_name: school || 'Direct / Summer School',
      age: age || null,
      gender: gender || null,
      course_interest: courseInterest,
      preferred_schedule: preferred_mode || null,
      hear_about_us: hear_about_us || null,
      notes: notesStr || null,
      status: initialStatus,
      is_active: false,
      is_deleted: false,
      updated_at: new Date().toISOString(),
    };

    const { data: prospect, error: prospectErr } = reusable
      ? await supabase
          .from('prospective_students')
          .update(prospectPayload)
          .eq('id', reusable.id)
          .select('id')
          .single()
      : await supabase
          .from('prospective_students')
          .insert({ ...prospectPayload, created_at: new Date().toISOString() })
          .select('id')
          .single();

    if (prospectErr || !prospect) {
      console.error('Summer school registration db error:', prospectErr);
      return NextResponse.json(
        { error: prospectErr?.message || 'Failed to save registration details' },
        { status: 500 }
      );
    }

    if (waiting || (free && booking)) {
      // Nothing was charged, so this family must never be treated as somebody who left without paying.
      try {
        await captureIntakeLead(supabase as any, {
          channel: 'special_program', fullName: parent_name, email: emailNorm, phone: parent_phone, childName: student_name,
          className: current_class || null, captureStage: 'partial', programSlug: specialPage.slug, programTitle: `${programTitle} (${waiting ? 'waiting list' : 'free lesson'})`,
        });
      } catch (crmErr) {
        console.error('Nothing to pay, contact book (non-fatal):', crmErr);
      }
      if (free && booking) {
        const when = `${new Date(`${booking.from}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}, ${sayTime(booking.times[0].start)}`;
        await tellAboutFreeLesson(supabase, { id: prospect.id, child: studentNameTrimmed, parent: parent_name, email: emailNorm, phone: parent_phone, teacherId: booking.teacher, when, title: programTitle });
        return NextResponse.json({ success: true, free_lesson: when });
      }
      return NextResponse.json({ success: true, waiting: true });
    }

    try {
      const { captureDroppedFromProspect } = await import('@/lib/crm/intake-capture');
      await captureDroppedFromProspect(supabase as any, { id: prospect.id, ...prospectPayload });
    } catch (crmSyncErr) {
      console.error('Contact book sync (non-fatal):', crmSyncErr);
    }

    // The same facts in every email about this registration: when, from what day, with whom, and what to have ready.
    const emailFacts = {
      cardOnly: abroad,
      balanceDueOn: restDue ? sayDue(restDue) : null,
      schedule: booking ? null : classTimes(group) || null,
      details: [
        ...(booking && lessons ? bookingRows(lessons, booking) : []),
        ...(!booking && group.online_only && specialPage.starts_on ? [{ label: 'First class', value: new Date(`${specialPage.starts_on}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }) }] : []),
        ...(group.needs ? [{ label: 'What you need', value: group.needs }] : []),
      ],
      heldFor: booking ? `We keep these lesson times for you for ${PAYING_MINUTES} minutes while you pay. You are told at once when the payment is in, so there is no receipt to send.` : null,
    };

    const gatewayMeta = buildSpecialProgramGatewayMeta({
      prospectId: prospect.id,
      studentName: student_name,
      parentName: parent_name,
      parentEmail: emailNorm,
      preferredMode: preferred_mode,
      programTitle,
      specialPage,
      charge: { chargeAmount, balanceDue, effectivePaymentPlan, totalTuition },
    });

    // Stamped as superseded rather than plain 'failed', so reporting can tell a
    // replaced attempt from a genuine gateway failure.
    const superseded = await supersedePendingAttempts(supabase, {
      match: { prospect_id: prospect.id },
    });
    if (superseded.error) {
      console.error('Failed to retire earlier special-programme payment links:', superseded.error);
    }

    if (payment_method === 'bank_transfer') {
      if (!parsedBankTransfer?.ok) {
        return NextResponse.json({ error: 'Bank transfer reference is required' }, { status: 400 });
      }
      const parsedRef = parsedBankTransfer;

      const { data: recentPending } = await supabase
        .from('payment_transactions')
        .select('id, transaction_reference, payment_gateway_response, created_at, payment_status')
        .contains('payment_gateway_response', { prospect_id: prospect.id })
        .eq('payment_status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const recentMeta = (recentPending?.payment_gateway_response || {}) as Record<string, unknown>;
      const recentAgeMs = recentPending?.created_at
        ? Date.now() - new Date(recentPending.created_at).getTime()
        : Number.POSITIVE_INFINITY;
      const sameProof = bankTransferProofMatches(recentMeta, {
        receiptUrl: parsedRef.receiptUrl,
        transferReference: parsedRef.transferReference,
        chargeAmount,
      });
      if (recentPending && recentAgeMs < 5 * 60 * 1000 && sameProof) {
        const emailDelivery = await sendRegistrationPaymentEmail({
          supabase,
          ...emailFacts,
          subjectId: prospect.id,
          reference: recentPending.transaction_reference || `RCPT-${prospect.id.slice(0, 6)}`,
          parentEmail: emailNorm,
          parentName: parent_name,
          studentName: student_name,
          programmeTitle: programTitle,
          amount: chargeAmount,
          totalTuition,
          balanceDue,
          paymentMethod: 'bank_transfer',
          receiptUrl: parsedRef.receiptUrl,
          transferReference: parsedRef.transferReference,
          balancePageKind: 'special',
        });
        return NextResponse.json({
          success: true,
          reference: recentPending.transaction_reference,
          paymentMethod: 'bank_transfer',
          receiptUploaded: Boolean(parsedRef.receiptUrl),
          paymentEmailSent: emailDelivery.delivered,
          paymentEmailError: emailDelivery.error ?? null,
          amountPaid: chargeAmount,
          totalTuition,
          balanceDue,
          balanceDueOn: restDue,
          effectivePlan: effectivePaymentPlan,
          message: 'Registration already submitted. Our team is verifying your payment.',
          idempotent: true,
        });
      }

      const txReference = parsedRef.receiptUrl
        ? `RCPT-${Date.now()}-${prospect.id.substring(0, 6)}`
        : parsedRef.transferReference!;

      const pending = await createPendingPayment(supabase as any, {
        amount: chargeAmount,
        currency: 'NGN',
        method: 'bank_transfer',
        reference: txReference,
        subject: { type: 'prospect', id: prospect.id },
        metadata: {
          ...gatewayMeta,
          receipt_url: parsedRef.receiptUrl,
          transfer_reference: parsedRef.transferReference,
          notes: additional_info || null,
        },
      });
      if (!pending.ok) {
        if (!reusable) {
          await supabase.from('prospective_students').delete().eq('id', prospect.id);
        } else {
          await supabase
            .from('prospective_students')
            .update({ status: 'unpaid', updated_at: new Date().toISOString() })
            .eq('id', prospect.id);
        }
        return NextResponse.json({ error: pending.error.message }, { status: pending.error.code === 'conflict' ? 409 : 500 });
      }

      await notifySpecialProgramAdminOps({
        studentName: student_name,
        parentEmail: emailNorm,
        amount: chargeAmount,
        method: 'Bank transfer (pending verification)',
        reference: txReference,
        programmeTitle: programTitle,
        receiptUrl: parsedRef.receiptUrl,
        transferReference: parsedRef.transferReference,
        totalTuition,
        balanceDue,
      });

      const emailDelivery = await sendRegistrationPaymentEmail({
        supabase,
        ...emailFacts,
        subjectId: prospect.id,
        reference: txReference,
        parentEmail: emailNorm,
        parentName: parent_name,
        studentName: student_name,
        programmeTitle: programTitle,
        amount: chargeAmount,
        totalTuition,
        balanceDue,
        paymentMethod: 'bank_transfer',
        receiptUrl: parsedRef.receiptUrl,
        transferReference: parsedRef.transferReference,
        balancePageKind: 'special',
      });

      return NextResponse.json({
        success: true,
        reference: txReference,
        paymentMethod: 'bank_transfer',
        receiptUploaded: Boolean(parsedRef.receiptUrl),
        paymentEmailSent: emailDelivery.delivered,
        paymentEmailError: emailDelivery.error ?? null,
        amountPaid: chargeAmount,
        totalTuition,
        balanceDue,
        balanceDueOn: restDue,
        effectivePlan: effectivePaymentPlan,
        message: parsedRef.receiptUrl
          ? 'Registration submitted with receipt. Our team will verify your payment shortly.'
          : 'Registration submitted. Our team will verify your bank transfer reference shortly.',
      });
    }

    if (!env.PAYSTACK_SECRET_KEY) {
      return NextResponse.json(
        { error: 'Payment gateway is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    const reference = `SUM-REG-${Date.now()}-${prospect.id.substring(0, 6)}`;
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com';

    if (is_app_enrolment) {
      const pending = await createPendingPayment(supabase as any, {
        amount: chargeAmount,
        currency: 'NGN',
        method: 'other',
        reference,
        subject: { type: 'prospect', id: prospect.id },
        metadata: {
          ...gatewayMeta,
          is_app_enrolment: true,
        },
      });

      if (!pending.ok) {
        return NextResponse.json({ error: pending.error.message }, { status: pending.error.code === 'conflict' ? 409 : 500 });
      }

      const emailDelivery = await sendNativeEnrolmentAcknowledgement({
        supabase,
        subjectId: prospect.id,
        reference,
        parentEmail: emailNorm,
        parentName: parent_name,
        studentName: student_name,
        programmeTitle: programTitle,
      });

      return NextResponse.json({
        success: true,
        reference,
        paymentMethod: 'other',
        paymentEmailSent: emailDelivery.delivered,
        paymentEmailError: emailDelivery.error ?? null,
      });
    }

    const pending = await createPendingPayment(supabase as any, {
      amount: chargeAmount,
      currency: 'NGN',
      method: 'paystack',
      reference,
      subject: { type: 'prospect', id: prospect.id },
      metadata: gatewayMeta,
    });
    if (!pending.ok) {
      return NextResponse.json({ error: pending.error.message }, { status: pending.error.code === 'conflict' ? 409 : 500 });
    }
    const tx = pending.data as { id: string };

    const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: emailNorm,
        amount: chargeAmount * 100,
        reference,
        callback_url: `${baseUrl}${specialPage ? specialProgramPublicPath(specialPage.slug) : '/summer-school'}?payment=success&reference=${encodeURIComponent(reference)}&name=${encodeURIComponent(student_name)}&plan=${payment_plan}&method=paystack`,
        metadata: {
          ...gatewayMeta,
          transaction_id: tx?.id,
        },
      }),
    });

    const paystackData = await paystackRes.json();

    if (!paystackData.status) {
      console.error('Paystack initialization failed:', paystackData);
      // Keep prospect for retry (summer blueprint: never lose the registration row).
      if (tx?.id) {
        await removePendingPayment(supabase as any, tx.id);
      }
      return NextResponse.json(
        { error: paystackData.message || 'Payment gateway failed to initialize. Your details were saved — try again shortly.' },
        { status: 500 }
      );
    }

    const authorizationUrl = String(paystackData.data.authorization_url || '');
    await supabase
      .from('payment_transactions')
      .update({
        payment_gateway_response: {
          ...gatewayMeta,
          authorization_url: authorizationUrl,
          access_code: paystackData.data.access_code || null,
        },
      })
      .eq('id', tx.id);

    // Email is the payment handoff for Android and a safe backup for web users.
    // The app never renders this URL; the parent opens it from their inbox/browser.
    const emailDelivery = await sendRegistrationPaymentEmail({
      supabase,
      ...emailFacts,
      subjectId: prospect.id,
      reference,
      parentEmail: emailNorm,
      parentName: parent_name,
      studentName: student_name,
      programmeTitle: programTitle,
      amount: chargeAmount,
      paymentUrl: authorizationUrl,
      paymentMethod: 'paystack',
      totalTuition,
      balanceDue,
      balancePageKind: 'special',
    });
    return NextResponse.json({
      success: true,
      paymentUrl: authorizationUrl,
      reference,
      paymentMethod: 'paystack',
      paymentEmailSent: emailDelivery.delivered,
      paymentEmailError: emailDelivery.error ?? null,
    });

  } catch (err: unknown) {
    console.error('Summer school API error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Something went wrong' },
      { status: 500 }
    );
  }
}
