import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { studentApprovalPaymentState } from '@/lib/registration/payment-state';
import { onboardPaidRegistrationStudent } from '@/lib/registration/onboard-paid-student';
import { createPendingPayment } from '@/lib/payments/pending-transaction';
import { processSuccessfulPayment } from '@/lib/payments/process-successful-payment';
import { getLockedTuitionFromStudentPayments } from '@/lib/registration/term-balance';
import { buildTermRegistrationGatewayMeta, normalizeTermPaymentPlan, resolveTermRegistrationCharge } from '@/lib/registration/term-registration-intake';
import { termOffers } from '@/lib/registration/schedules';
import { loadRules } from '@/lib/config/platform-rules';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

const PAID_ANOTHER_WAY = ['cash', 'bank_transfer', 'pos', 'cheque', 'other'] as const;
type PaidAnotherWay = { amount?: unknown; method?: unknown; reference?: unknown; evidenceUrl?: unknown };

/**
 * Settles the fee of a registration that is still waiting for money: either the bank transfer the family
 * already told us about, or a payment the office took itself. Returns what is wrong, or null when settled.
 */
async function settleRegistrationFee(
  admin: ReturnType<typeof adminClient>,
  caller: StaffCaller,
  student: Record<string, any>,
  paid: PaidAnotherWay | null,
): Promise<{ error: string; status: number } | null> {
  const { data: waiting, error } = await admin
    .from('payment_transactions')
    .select('id, transaction_reference, payment_method')
    .contains('payment_gateway_response', { student_id: student.id, payment_type: 'registration' })
    .in('payment_method', ['bank_transfer', 'cash', 'pos', 'cheque', 'other', 'manual'])
    .in('payment_status', ['pending', 'processing', 'submitted'])
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) return { error: `Could not read this family's payment: ${error.message}`, status: 500 };

  let reference = waiting?.[0]?.transaction_reference as string | undefined;
  let method = (waiting?.[0]?.payment_method as string | undefined) || 'bank_transfer';
  const told = method === 'bank_transfer' && Boolean(reference);

  if (paid) {
    method = PAID_ANOTHER_WAY.find((m) => m === paid.method) || 'cash';
    const amount = Number(paid.amount);
    const evidenceUrl = String(paid.evidenceUrl || '').trim();
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Type the amount that was paid.', status: 400 };
    if (!evidenceUrl) return { error: 'Add a photo of the receipt first.', status: 400 };
    const offers = termOffers(await loadRules(admin as any, 'lms.ops.registration'));
    const locked = await getLockedTuitionFromStudentPayments(student.id);
    const total = locked.totalTuition ?? offers.fees[student.preferred_schedule] ?? 0;
    const charge = resolveTermRegistrationCharge({
      paymentMethod: 'bank_transfer',
      paymentPlan: normalizeTermPaymentPlan(amount < total ? 'instalment' : 'full'),
      totalTuition: total,
      transferAmount: amount,
      partPercent: offers.partPercent,
    });
    if (!charge.ok) return { error: charge.error, status: 400 };
    reference = String(paid.reference || '').trim() || `MANUAL-REG-${Date.now()}-${String(student.id).slice(0, 6)}`;
    const pending = await createPendingPayment(admin as any, {
      schoolId: student.school_id ?? null,
      amount: charge.charge.chargeAmount,
      currency: 'NGN',
      method: method as any,
      reference,
      subject: { type: 'registration', id: student.id },
      actorId: caller.id,
      metadata: {
        ...buildTermRegistrationGatewayMeta({
          studentId: student.id,
          studentName: student.full_name || student.name || '',
          parentName: student.parent_name,
          parentEmail: student.parent_email || '',
          enrollmentType: student.enrollment_type || 'online',
          programName: locked.programName ?? student.course_interest ?? null,
          schoolName: student.school_name,
          charge: charge.charge,
          partnerProgramTrack: student.partner_program_track,
          rcCode: student.rc_code,
        }),
        manual: true,
        evidence_url: evidenceUrl,
        recorded_by: caller.id,
      },
    });
    if (!pending.ok) return { error: pending.error.code === 'conflict' ? 'A payment with this reference is already saved.' : pending.error.message, status: pending.error.code === 'conflict' ? 409 : 500 };
  } else if (!told) {
    return { error: 'This family has not paid yet. If they paid another way, record the payment first.', status: 400 };
  }

  try {
    await processSuccessfulPayment(reference!, method, {
      approved_by: caller.id,
      approved_at: new Date().toISOString(),
      source: paid ? 'registration_manual_payment' : 'registration_approval',
    });
    return null;
  } catch (cause) {
    return { error: `The payment could not be saved: ${cause instanceof Error ? cause.message : 'unknown error'}`, status: 500 };
  }
}

type StaffCaller = { role: string; id: string; school_id: string | null };

async function callerCanAccessSchool(admin: ReturnType<typeof adminClient>, caller: StaffCaller, schoolId: string | null): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (!schoolId) return false;
  if (caller.school_id === schoolId) return true;
  if (caller.role !== 'teacher') return false;

  const { data } = await admin
    .from('teacher_schools')
    .select('school_id')
    .eq('teacher_id', caller.id)
    .eq('school_id', schoolId)
    .maybeSingle();
  return !!data;
}

async function requireStaff() {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: caller } = await adminClient()
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  if (!caller || !['admin', 'teacher'].includes(caller.role)) return null;
  return caller as StaffCaller;
}

// POST /api/approvals/students
// Body: { id, action: 'approved' | 'rejected', payment?: { amount, method, reference, evidenceUrl } }
export async function POST(request: Request) {
  const caller = await requireStaff();
  if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });

  const { id, action, payment } = await request.json();
  if (!id || !['approved', 'rejected'].includes(action)) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const admin = adminClient();

  const { data: student, error: fetchErr } = await admin
    .from('students')
    .select('id, name, full_name, status, school_id, school_name, registration_payment_at, registration_paystack_reference, enrollment_type, created_by, parent_name, parent_email, preferred_schedule, course_interest, partner_program_track, rc_code')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr || !student) {
    return NextResponse.json({ error: 'Student not found' }, { status: 404 });
  }

  if (!(await callerCanAccessSchool(admin, caller, student.school_id ?? null))) {
    return NextResponse.json(
      { error: 'Access denied: this student belongs to a different school' },
      { status: 403 },
    );
  }

  if (action === 'rejected') {
    const { logAudit } = await import('@/lib/audit/log');
    const { error: rejectionError } = await admin.from('students').update({
      status: 'rejected',
      approved_by: caller.id,
      approved_at: null,
    }).eq('id', id);
    if (rejectionError) {
      return NextResponse.json({ error: `Could not reject registration: ${rejectionError.message}` }, { status: 500 });
    }
    await logAudit(admin as any, {
      action: 'student.registration_rejected',
      actorId: caller.id,
      resourceType: 'students',
      resourceId: id,
      newValue: `Rejected registration for ${student.full_name || student.name || 'student'}${student.school_name ? ` at ${student.school_name}` : ''}`,
      oldValues: { status: student.status },
      newValues: {
        summary: `Rejected registration for ${student.full_name || student.name || 'student'}${student.school_name ? ` at ${student.school_name}` : ''}`,
        student_name: student.full_name || student.name || null,
        school_name: student.school_name || null,
        status: 'rejected',
      },
    });
    return NextResponse.json({ success: true });
  }

  if (studentApprovalPaymentState(student) === 'awaiting_payment') {
    // Saying that money came in is for the office.
    if (caller.role !== 'admin') {
      return NextResponse.json({ error: 'The office must confirm this payment first.' }, { status: 403 });
    }
    const problem = await settleRegistrationFee(admin, caller, student, payment && typeof payment === 'object' ? payment : null);
    if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });
  }

  try {
    const result = await onboardPaidRegistrationStudent(admin as any, {
      studentId: id,
      actorId: caller.id,
      source: 'staff_approve',
    });
    return NextResponse.json({
      success: true,
      message: 'Student approved. Activation email sent to the parent when delivery succeeded.',
      credentials: result.password
        ? { email: result.loginEmail, password: result.password }
        : { email: result.loginEmail },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Approval failed' }, { status: 500 });
  }
}
