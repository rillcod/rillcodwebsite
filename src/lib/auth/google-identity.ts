/** The name Google gives for this person, if any. Never makes one up. */
export function googleDisplayName(user: { user_metadata?: Record<string, unknown> | null }): string | null {
  const meta = user.user_metadata ?? {};
  for (const key of ['full_name', 'name', 'fullName'] as const) {
    const value = meta[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}
