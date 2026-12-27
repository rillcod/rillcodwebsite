import { brandContact } from '@/config/brand';

/**
 * True for a @rillcod.com login: it carries our name but has no inbox, so its messages are
 * shown in the app instead of emailed. The support address is the one real inbox.
 */
export function isInAppEmail(email: string): boolean {
  const lower = String(email).trim().toLowerCase();
  return lower.endsWith('@rillcod.com') && lower !== brandContact.email;
}
