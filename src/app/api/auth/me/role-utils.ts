/**
 * What a login with no record may become by itself. The role in a sign-up is typed by the
 * visitor, so it can only ever ask for a learner or parent account. Teachers, schools and
 * administrators are made by the office, and Google never makes a person at all.
 */
export function selfMadeRole(user: {
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
}): 'student' | 'parent' | null {
  if ((user.app_metadata?.provider ?? 'email') !== 'email') return null;
  const role = user.user_metadata?.role ?? 'student';
  return role === 'student' || role === 'parent' ? role : null;
}
