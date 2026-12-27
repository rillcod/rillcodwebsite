import { isInAppEmail } from '@/lib/email/in-app-email';

export type LoginLine = { email: string; password: string | null; label: string };

/** Says whose address it is: a learner's Rillcod login is not an inbox. */
export function loginWord(email: string): string {
  return isInAppEmail(email) ? 'Rillcod login' : 'Login email';
}

/** The login details as a WhatsApp message, whether the system or a person sends it. */
export function buildWaMessage(
  parentName: string,
  schoolName: string | null,
  parent: LoginLine | null,
  students: LoginLine[],
  appUrl: string,
): string {
  const lines = [
    `Hello ${parentName}! 👋`,
    `Your Rillcod portal access${schoolName ? ` for ${schoolName}` : ''} is ready.`,
    '',
  ];
  if (parent) {
    const portalLabel = parent.label.toLowerCase().includes('school') ? 'SCHOOL PORTAL' : 'PARENT PORTAL';
    lines.push(portalLabel, `${loginWord(parent.email)}: ${parent.email}`);
    if (parent.password) lines.push(`Password: ${parent.password}`);
    lines.push('');
  }
  for (const student of students) {
    lines.push('STUDENT PORTAL', `${loginWord(student.email)}: ${student.email}`);
    if (student.password) lines.push(`Password: ${student.password}`);
    lines.push('');
  }
  lines.push(`Sign in: ${appUrl}/login`, '', 'Please change passwords after first login.');
  return lines.join('\n');
}
