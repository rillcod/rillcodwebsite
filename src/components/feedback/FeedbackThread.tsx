'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ShowOnWebsite } from '@/components/reviews/ShowOnWebsite';
import { isOpen, KIND_WORDS, STATE_FOR_OFFICE, STATE_FOR_WRITER } from '@/lib/feedback/words';

export type FeedbackRow = {
  id: string; user_name: string; user_email: string | null; user_role: string | null; type: string; rating: number | null; subject: string; message: string;
  status: string; admin_response: string | null; responded_at: string | null; created_at: string; satisfaction_score?: number | null; outcome?: string | null; share_ok?: boolean;
};
const day = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const BOX = 'rounded-2xl border border-border bg-card p-4 text-foreground';

/** One message and its answer. The writer says if it helped; staff write the answer. */
export function FeedbackThread({ id, onBack, onChanged, onOpenCase }: { id: string; onBack: () => void; onChanged?: () => void; onOpenCase?: (caseId: string) => void }) {
  const [row, setRow] = useState<FeedbackRow | null>(null);
  const [staff, setStaff] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [canShow, setCanShow] = useState(false);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [more, setMore] = useState<string | null>(null);

  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/feedback/${id}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'This message did not open. Please try again.');
      setRow(json.data); setStaff(json.canRespond === true); setCanDelete(json.canDelete === true); setCaseId(json.caseId ?? null); setShown(json.shown ?? null); setCanShow(json.canShow === true); setAnswer(json.data.admin_response ?? '');
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'This message did not open. Please try again.'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const save = async (body: Record<string, unknown>, done: (json: any) => string) => {
    setBusy(true); setProblem(''); setNote('');
    try {
      const res = await fetch(`/api/feedback/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not saved. Please try again.');
      setRow(json.data); setNote(done(json)); setMore(null); onChanged?.();
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'It was not saved. Please try again.'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!row || !confirm(`Delete this message from ${row.user_name}? It leaves the list for good, and they will not see it on their page any more.`)) return;
    setBusy(true); setProblem('');
    try {
      const res = await fetch(`/api/feedback/${id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not deleted. Please try again.');
      onChanged?.(); onBack();
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'It was not deleted. Please try again.'); setBusy(false); }
  };
  const send = (status: 'resolved' | 'in_progress') => save({ response: answer.trim(), status }, (json) =>
    json.delivery?.email ? 'Sent. They see it on their page and by email.' : json.delivery?.in_app ? 'Sent. They see it on their page. There was no email address that works.' : 'Saved, but it did not reach them. Please call or message them.');

  const back = <button type="button" onClick={onBack} className="min-h-11 pr-4 text-sm font-semibold text-primary">Back</button>;
  if (!row) return <div className="space-y-2">{back}<p role={problem ? 'alert' : 'status'} className="text-sm text-muted-foreground">{problem || 'Opening…'}</p>{problem && <button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button>}</div>;

  return (
    <div className="space-y-3 text-sm">
      {back}
      <div className={BOX}>
        <p className="text-muted-foreground">{KIND_WORDS[row.type] ?? row.type}. {(staff ? STATE_FOR_OFFICE : STATE_FOR_WRITER)[row.status] ?? row.status}{row.rating ? `. ${row.rating} out of 5` : ''}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-base">{row.message}</p>
        {row.status === 'reopened' && row.outcome && <p className="mt-3 whitespace-pre-wrap break-words border-t border-border pt-3 text-base"><b>Still missing:</b> {row.outcome}</p>}
        <p className="mt-3 break-words text-muted-foreground">{staff ? [row.user_name, row.user_email].filter(Boolean).join(', ') : 'You'}, {day(row.created_at)}</p>
        {staff && caseId && onOpenCase && <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => onOpenCase(caseId)}>See everything with this person</button>}
      </div>
      {!staff && row.admin_response && (
        <div className={`${BOX} border-emerald-500/40 bg-emerald-500/10`}>
          <p className="font-semibold">Rillcod</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-base">{row.admin_response}</p>
          {row.responded_at && <p className="mt-3 text-muted-foreground">{day(row.responded_at)}</p>}
        </div>
      )}
      {staff && (
        <div className={BOX}>
          <label className="block font-semibold">Your answer
            <textarea rows={6} maxLength={5000} value={answer} onChange={(event) => { setAnswer(event.target.value); setNote(''); }} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal text-foreground outline-none focus:border-primary" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy || !answer.trim()} className={MAIN_BUTTON} onClick={() => void send('resolved')}>{busy ? 'Sending…' : 'Send answer'}</button>
            <button type="button" disabled={busy || !answer.trim()} className={PLAIN_BUTTON} onClick={() => void send('in_progress')}>Send, but keep it open</button>
            {isOpen(row.status) && <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void save({ status: 'closed' }, () => 'Finished. It is off the list.')}>Finished, no answer needed</button>}
            {canDelete && <button type="button" disabled={busy} className="min-h-11 px-3 text-sm font-semibold text-destructive" onClick={() => void remove()}>Delete</button>}
          </div>
          {row.satisfaction_score ? <p className="mt-2 text-muted-foreground">They said: {row.satisfaction_score >= 4 ? 'it helped' : 'it did not help'}.</p> : null}
        </div>
      )}
      {!staff && !isOpen(row.status) && row.admin_response && (row.satisfaction_score ? <p className="text-muted-foreground">Thank you for telling us.</p> : (
        <div className={BOX}>
          <p className="font-semibold">Did this help?</p>
          {more === null ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void save({ satisfactionScore: 5 }, () => 'Thank you for telling us.')}>Yes</button>
              <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => setMore('')}>No, I still need help</button>
            </div>
          ) : (
            <>
              <textarea aria-label="What is still missing?" rows={3} maxLength={1000} placeholder="What is still missing?" value={more} onChange={(event) => setMore(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus:border-primary" />
              <button type="button" disabled={busy || !more.trim()} className={`${MAIN_BUTTON} mt-2`} onClick={() => void save({ status: 'reopened', outcome: more.trim() }, () => 'We have it. We will look again.')}>{busy ? 'Sending…' : 'Send'}</button>
            </>
          )}
        </div>
      ))}
      {(canShow || shown) && <ShowOnWebsite key={shown ?? ''} id={id} learner={row.user_role === 'student'} original={row.message} agreed={row.share_ok === true} shown={shown} office={canShow} onDone={(words) => { setShown(words); if (!words && !canShow) setRow({ ...row, share_ok: false }); }} />}
      {note && <p role="status" className="font-semibold">{note}</p>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </div>
  );
}
