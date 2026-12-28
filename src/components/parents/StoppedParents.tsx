'use client';

import { useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import type { StoppedClaim } from '@/lib/parent-claim/stopped';
import { whatsappShare } from '@/lib/people/login-share';

const first = (name: string) => name.trim().split(/\s+/)[0] || '';
const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const greeting = (c: StoppedClaim) => `Hello ${c.name === 'A parent' ? '' : c.name}`.trim();

const ask = (c: StoppedClaim) => [
  `${greeting(c)}. This is Rillcod Technologies.`,
  `You scanned ${c.learnerName}'s card to open your parent page, but it did not finish.`,
  c.needsEmail ? 'Please send us your own email address and we will finish it for you.' : `Is ${c.email} the right email for you? Reply YES and we will finish it for you.`,
].join('\n\n');
const joined = (c: StoppedClaim, email: string) => [
  `${greeting(c)}. This is Rillcod Technologies.`,
  `Your parent page for ${c.learnerName} is ready. We sent the login to ${email}. Please look in the spam folder too.`,
  `Log in at ${window.location.origin}/login`,
].join('\n\n');

export type ClaimWork = (body: { action: 'finish_claim' | 'set_aside_claim'; key: string; email?: string }) => Promise<string | null>;

/** One window from start to end: check who it is, put the email right, join, then tell them. */
function FinishClaim({ claim, work, onClose }: { claim: StoppedClaim; work: ClaimWork; onClose: () => void }) {
  const [email, setEmail] = useState(claim.parentEmail ?? (claim.needsEmail ? '' : claim.email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const finish = async () => {
    setBusy(true); setError('');
    const problem = await work({ action: 'finish_claim', key: claim.key, email: email.trim() });
    setBusy(false);
    if (problem) setError(problem); else setDone(true);
  };
  if (done) return (
    <Sheet title="All done" note={`${claim.name} is joined to ${claim.learnerName}.`} onClose={onClose} foot={<button type="button" className={`${PLAIN_BUTTON} w-full`} onClick={onClose}>Close</button>}>
      <p className="text-base text-foreground">The login was sent to <b className="break-all">{email}</b>.</p>
      {claim.phone && <a className={`${MAIN_BUTTON} w-full`} target="_blank" rel="noopener noreferrer" href={whatsappShare(joined(claim, email), claim.phone)}>Tell them on WhatsApp</a>}
    </Sheet>
  );
  return (
    <Sheet title={`Join ${claim.name}`} note={`${claim.relationship || 'Parent'} of ${claim.learnerName}${claim.school ? `, ${claim.school}` : ''}`} onClose={onClose}
      foot={<button type="button" className={`${MAIN_BUTTON} w-full`} disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={() => void finish()}>{busy ? 'Joining…' : 'Join and send the login'}</button>}>
      {claim.needsEmail && <p className="text-base text-foreground">They typed a school login, so our code never reached them. Ask for their own email first.</p>}
      <label className="block text-sm font-semibold text-foreground">Their own email
        <input type="email" inputMode="email" autoComplete="off" value={email} disabled={!!claim.parentId} onChange={(event) => setEmail(event.target.value)} placeholder="name@gmail.com"
          className="mt-1.5 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground disabled:opacity-70" />
      </label>
      {claim.parentId && <p className="text-sm text-muted-foreground">They already have a parent account, so the child is added to it.</p>}
      <p className="text-sm text-muted-foreground">Join them only when you are sure this is the child’s parent. They will see the child’s results.</p>
      {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
    </Sheet>
  );
}

/** Parents who scanned a child's card and stopped before the end. Each one needs one answer. */
export function StoppedParents({ claims, work, busy }: { claims: StoppedClaim[]; work: ClaimWork; busy: string }) {
  const [open, setOpen] = useState<StoppedClaim | null>(null);
  return (
    <>
      <ul className="space-y-3">
        {claims.map((c) => (
          <li key={c.key} className="space-y-3 rounded-2xl border border-border bg-background p-4">
            <div>
              <p className="break-words text-base font-bold text-foreground">{c.name}{c.relationship && <span className="font-normal text-muted-foreground">, {c.relationship.toLowerCase()}</span>}</p>
              <p className="break-words text-sm text-foreground">Child: <b>{c.learnerName}</b>{c.school && `, ${c.school}`}</p>
              <p className="break-words text-sm text-muted-foreground">Tried on {day(c.at)}{c.phone && ` · ${c.phone}`}</p>
              <p className="break-all text-sm text-muted-foreground">{c.needsEmail ? 'We need their own email' : c.parentEmail ?? c.email}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(busy)} className={`${MAIN_BUTTON} w-full sm:w-auto`} onClick={() => setOpen(c)}>{c.needsEmail ? 'Add email and join' : 'Join them'}</button>
              {c.phone && <a className={`${PLAIN_BUTTON} flex-1 sm:flex-none`} target="_blank" rel="noopener noreferrer" href={whatsappShare(ask(c), c.phone)}>WhatsApp</a>}
              {c.phone && <a className={`${PLAIN_BUTTON} flex-1 sm:flex-none`} href={`tel:${c.phone}`}>Call</a>}
              <button type="button" disabled={Boolean(busy)} aria-label={`${first(c.name)} is not the parent, take off the list`} className={`${PLAIN_BUTTON} basis-full sm:basis-auto`} onClick={() => void work({ action: 'set_aside_claim', key: c.key })}>Not the parent</button>
            </div>
          </li>
        ))}
      </ul>
      {open && <FinishClaim claim={open} work={work} onClose={() => setOpen(null)} />}
    </>
  );
}
