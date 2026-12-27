import { isInAppEmail } from '@/lib/email/in-app-email';

/**
 * A learner record nobody ever placed: switched off, no school, no class, and an outside
 * email. Google sign-ins used to leave these behind. They must never stop the real person,
 * nearly always a parent, from joining with the same email.
 */
export function isEmptySignUp(record: {
  role?: string | null;
  is_active?: boolean | null;
  school_id?: string | null;
  class_id?: string | null;
  email?: string | null;
} | null | undefined): boolean {
  return !!record
    && record.role === 'student'
    && record.is_active !== true
    && !record.school_id
    && !record.class_id
    && !isInAppEmail(record.email ?? '');
}
