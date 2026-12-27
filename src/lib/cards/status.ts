/** Older cards were saved as "issued". They are real, working cards, so everything treats them as ready. */
export const WORKING_CARD = ['active', 'issued'] as const;

/** What a saved card is today: ready, cancelled or past its end date. */
export function cardStatusNow(card: { status: string | null; expires_at?: string | null }, now = Date.now()): 'active' | 'revoked' | 'expired' {
  if (card.status === 'revoked') return 'revoked';
  if (card.status === 'expired' || (card.expires_at && Date.parse(card.expires_at) < now)) return 'expired';
  return 'active';
}
