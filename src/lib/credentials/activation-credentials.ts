import type { SupabaseClient } from '@supabase/supabase-js';
import { deliverPortalCredentials } from '@/lib/credentials/deliver-portal-credentials';
import { buildReceiptEmailExtras, buildSummerWhatsAppBlock } from '@/lib/credentials/receipt-email-blocks';

type AnySupabase = SupabaseClient<any>;

/** Unified credential delivery for student activate / force-resend. */
export async function deliverActivationCredentials(
  admin: AnySupabase,
  input: {
    destinationEmail: string;
    studentUserId: string;
    studentEmail: string;
    studentName: string;
    studentPassword: string;
    /** A learner who already uses this login: it is never changed here. */
    keepStudentPassword?: boolean;
    parentUserId: string;
    parentLogin?: { email: string; password: string } | null;
    parentName: string;
    parentPhone?: string | null;
    schoolId: string | null;
    schoolName: string | null;
    registrationResultId?: string | null;
    isSummerSchool?: boolean;
    activation?: boolean;
    /** False when a member of staff is waiting for it, so the daily limits do not hold it back. */
    automated?: boolean;
    /** Says which way it went, for a screen that tells staff. */
    onSent?: (sent: { email: boolean; whatsapp: boolean }) => void;
    force?: boolean;
    emailSubject?: string;
    title?: string;
    bodyIntro?: string;
  },
): Promise<boolean> {
  const activation = input.activation === true;
  const hasParentLogin = !!(input.parentLogin?.email && input.parentLogin.password);
  const receiptExtras = await buildReceiptEmailExtras(admin, input.studentUserId, input.studentName);
  const summerBlock = input.isSummerSchool ? await buildSummerWhatsAppBlock() : '';

  const delivery = await deliverPortalCredentials(admin, {
    parent: {
      userId: input.parentUserId,
      email: input.destinationEmail.trim().toLowerCase(),
      displayName: hasParentLogin || activation ? input.parentName : input.studentName,
      role: 'parent',
      storedPassword: activation ? null : (hasParentLogin ? input.parentLogin!.password : null),
    },
    students: [{
      userId: input.studentUserId,
      email: input.studentEmail,
      displayName: input.studentName,
      role: 'student',
      storedPassword: activation ? null : input.studentPassword,
      keepPassword: input.keepStudentPassword,
    }],
    parentPhone: input.parentPhone ?? null,
    parentName: input.parentName,
    schoolName: input.schoolName,
    schoolId: input.schoolId,
    resetPolicy: activation ? 'if-never-signed-in' : 'never',
    showParentCredentials: activation ? true : hasParentLogin,
    showParentEmailAlways: activation,
    emailChannel: 'external',
    emailSubject: input.emailSubject ?? (
      hasParentLogin || activation
        ? 'Your Rillcod Technologies Parent & Student Login Details'
        : 'Your Rillcod Technologies Login Credentials'
    ),
    title: input.title ?? (
      hasParentLogin || activation
        ? 'Your Rillcod Technologies Login Details'
        : `Welcome to Rillcod${input.schoolName ? ` — ${input.schoolName}` : ''}`
    ),
    bodyIntro: input.bodyIntro ?? (
      hasParentLogin || activation
        ? `Below are the login details for ${input.studentName}. The Parent Portal lets you track progress, reports and payments; the Student Portal is for your child's lessons and activities.`
        : undefined
    ),
    appendBodyHtml: `${receiptExtras.appendHtml}${summerBlock}`,
    emailAttachments: receiptExtras.attachments,
    registrationResultId: input.registrationResultId ?? null,
    automated: input.automated,
  });

  input.onSent?.({ email: delivery.email, whatsapp: delivery.whatsapp });
  return delivery.email || delivery.whatsapp;
}
