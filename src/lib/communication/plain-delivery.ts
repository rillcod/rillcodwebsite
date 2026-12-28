/** What happened to a message, in words anybody understands, and what a person can do about it. */

export type DeliveryRow = {
  id: string; channel: string | null; recipient: string | null; subject: string | null; status: string | null;
  error: string | null; internal: boolean; created_at: string; settled_at?: string | null;
};
export type Outcome = 'arrived' | 'opened' | 'waiting' | 'unsure' | 'failed' | 'held';
export type Fix = 'address' | 'again' | null;

const DAY = 86_400_000;

export function outcomeOf(row: Pick<DeliveryRow, 'status' | 'created_at'>, now = Date.now()): Outcome {
  const status = String(row.status ?? '').toLowerCase();
  if (status === 'read') return 'opened';
  if (status === 'delivered') return 'arrived';
  if (status === 'failed') return 'failed';
  if (status === 'suppressed') return 'held';
  return now - Date.parse(row.created_at) < DAY ? 'waiting' : 'unsure';
}

export const OUTCOME_WORDS: Record<Outcome, string> = {
  arrived: 'Arrived', opened: 'Opened', waiting: 'On its way', unsure: 'Sent, no answer back', failed: 'Did not arrive', held: 'Not sent',
};

/** Why it did not arrive, and what would help: another address, or only sending it again. */
export function reasonFor(row: Pick<DeliveryRow, 'status' | 'error' | 'internal' | 'channel'>): { why: string; fix: Fix } {
  const raw = String(row.error ?? '').trim(), text = raw.toLowerCase();
  if (row.internal) return { why: 'This is a login name, not a real email. Add the person’s own email.', fix: 'address' };
  if (/meta review|reviewer\/test|approval_pending/.test(text)) return { why: 'WhatsApp has not approved us to send by itself yet.', fix: null };
  if (/^held:|^not sent:|turned off/.test(text)) return { why: raw, fix: /cannot receive/.test(text) ? 'address' : null };
  if (/complain|unsubscrib|spam report|marked/.test(text)) return { why: 'They asked not to get our emails.', fix: null };
  if (/mailbox (is )?full|over quota|quota exceeded|5\.2\.2|4\.2\.2/.test(text)) return { why: 'Their mailbox is full.', fix: 'again' };
  if (/does not exist|doesn't exist|no such user|user unknown|unknown user|invalid recipient|recipient address rejected|address not found|5\.1\.\d|domain not found|nxdomain/.test(text)) return { why: 'There is no such email address.', fix: 'address' };
  if (/timeout|timed out|temporar|rate limit|too many|429|50[0-4]|network|fetch failed|try again/.test(text)) return { why: 'The sending service was busy.', fix: 'again' };
  if (/blocked|policy|refused|5\.7\.\d|reputation/.test(text)) return { why: 'Their mail company refused it.', fix: 'again' };
  if (String(row.status).toLowerCase() === 'suppressed') return { why: raw || 'It was held back, and no reason was written down.', fix: null };
  return { why: 'It came back without a reason. Most often one letter in the address is wrong.', fix: 'address' };
}

/** What a person should look at: did not arrive, nobody settled it, and nothing has reached that address since. One line for each address. */
export function needsALook<T extends DeliveryRow>(rows: T[]): Array<T & { earlier: number }> {
  const key = (row: DeliveryRow) => String(row.recipient ?? '').trim().toLowerCase();
  const reached = new Map<string, number>();
  for (const row of rows) if (['delivered', 'read'].includes(String(row.status).toLowerCase())) reached.set(key(row), Math.max(reached.get(key(row)) ?? 0, Date.parse(row.created_at)));
  const out = new Map<string, T & { earlier: number }>();
  for (const row of [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (row.channel !== 'email' || String(row.status).toLowerCase() !== 'failed' || row.settled_at) continue;
    if ((reached.get(key(row)) ?? 0) > Date.parse(row.created_at)) continue;
    const seen = out.get(key(row));
    if (seen) seen.earlier += 1; else out.set(key(row), { ...row, earlier: 0 });
  }
  return [...out.values()];
}

/** Passwords, codes and private links are never written down. A letter with a file is not complete without it. */
export function mayKeepWords(email: { subject?: string; html: string; attachments?: unknown[] }): boolean {
  if (email.attachments?.length || email.html.length > 400_000) return false;
  return !/pass\s?word|passcode|one[- ]time|\bOTP\b|verification code|[?&#](token|code|access_token|key)=|\/(verify|reset|invite|auth)\//i.test(`${email.subject ?? ''} ${email.html}`);
}
