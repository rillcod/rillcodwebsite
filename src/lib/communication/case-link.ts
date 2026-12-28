/**
 * Where an alert about a request takes the person. Only the office can open the request itself, so everybody
 * else goes to their messages, where the same chat is.
 */
export function requestLink(role: string | null | undefined, caseId: string): string {
  return role === 'admin' ? `/dashboard/office?workspace=cases&id=${caseId}` : '/dashboard/inbox';
}

/**
 * A teacher can answer a learner or a parent in the app. A stranger, a school or a colleague writes to the
 * office, and no teacher can open that, so only an administrator is asked to answer.
 */
export function teacherMayAnswer(requesterRole: string | null | undefined): boolean {
  return requesterRole === 'student' || requesterRole === 'parent';
}
