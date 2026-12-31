'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Phone, MessageSquare, HelpCircle, CheckCircle2, Clock } from 'lucide-react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { brandContact } from '@/config/brand';
import { AnswerList } from '@/components/help/HelpFinder';
import { findAnswers } from '@/lib/help/answers';
import { useAuth } from '@/contexts/auth-context';
import { KINDS, STATE_FOR_WRITER, subjectFrom } from '@/lib/feedback/words';
import type { FeedbackType } from '@/lib/feedback/validation';
import { FeedbackThread, type FeedbackRow } from './FeedbackThread';

type Answer = { q: string; a: string };
const bank = brandContact.bankAccount;
const SOON: Answer = { q: 'How soon will you answer?', a: 'We answer in the order the messages came. If it cannot wait, call us or write on WhatsApp.' };
const PAY_US = `${bank.accountName}, ${bank.bankName}, ${bank.accountNumber}`;
/** Only what is true for the person reading. A family whose school collects the money is not told to pay us. */
const ANSWERS: Record<string, Answer[]> = {
  parent: [
    { q: 'Where is my child’s result?', a: 'Choose your child, then open the report card. It shows as soon as the teacher has released it, and you can print or save it.' },
    { q: 'How do I pay?', a: 'Open Finance Center. It says how your child’s school collects the money. If it is paid with the school fees, please pay the school, then send us the receipt number or a photo of it there.' },
    { q: 'I cannot see my child', a: 'Write to us below with your child’s full name, school and class. We will join your child to your account.' },
    SOON,
  ],
  student: [
    { q: 'Where is my result?', a: 'Open My Report Card. It shows as soon as your teacher has released it.' },
    { q: 'I am in the wrong class', a: 'Tell your teacher first. If it is still wrong, write to us below with your full name, school and class.' },
    SOON,
  ],
  school: [
    { q: 'Where are our learners’ results?', a: 'Open Report Cards and choose the class and the term.' },
    { q: 'How do we pay an invoice?', a: `Open the invoice to see the amount. Pay to ${PAY_US}, then send us the receipt.` },
    { q: 'A learner is missing or has left', a: 'Open the class and add the learner, or tell the class teacher who has left.' },
    SOON,
  ],
};

/** The one place a family, a learner or a school tells us something, and reads our answer. */
export function HelpAndFeedback({ openId = null }: { openId?: string | null }) {
  const { profile } = useAuth();
  const [open, setOpen] = useState<string | null>(openId);
  const [kind, setKind] = useState<FeedbackType>('question');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<FeedbackRow[]>([]);

  const load = useCallback(async () => {
    const res = await fetch('/api/feedback?mine=1', { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setMine((await res.json()).data ?? []);
  }, []);
  useEffect(() => { if (profile?.id) void load(); }, [load, profile?.id]);

  const send = async () => {
    setBusy(true); setProblem('');
    try {
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: kind, subject: subjectFrom(message), message: message.trim() }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not sent. Your words are still here. Please try again.');
      setMessage(''); setSent(true); void load();
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'It was not sent. Your words are still here. Please try again.'); } finally { setBusy(false); }
  };

  // The answer may already be there while they are still writing. Their school's own staff have their own list below.
  const ready = useMemo(() => (['parent', 'student'].includes(profile?.role ?? '') && kind !== 'praise' && message.trim().length > 7 ? findAnswers(message, 2) : []), [kind, message, profile?.role]);

  if (open) return <div className="mx-auto max-w-2xl p-4"><FeedbackThread id={open} onBack={() => { setOpen(null); void load(); }} onChanged={() => void load()} /></div>;
  const answers = ANSWERS[profile?.role ?? ''] ?? [SOON];
  const now = KINDS.find((k) => k.key === kind)!;

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-3 sm:p-5 text-foreground">
      {/* Header + Direct Contact Cards */}
      <div className="space-y-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">Help</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Write to the Rillcod office and read our answers here.</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={`tel:${brandContact.phoneShort}`}
            className="flex min-h-14 items-center gap-2.5 rounded-2xl border border-border bg-card px-3.5 py-2.5 hover:border-primary/50 hover:bg-muted/40 transition-colors"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Phone className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-black text-foreground">Call us</span>
              <span className="block text-xs text-muted-foreground">{brandContact.phoneShort}</span>
            </span>
          </a>
          <a
            href={brandContact.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-14 items-center gap-2.5 rounded-2xl border border-emerald-600/30 bg-emerald-500/10 px-3.5 py-2.5 hover:bg-emerald-500/15 transition-colors"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-700 text-white">
              <MessageSquare className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-black text-emerald-950 dark:text-emerald-200">WhatsApp</span>
              <span className="block truncate text-xs text-emerald-800 dark:text-emerald-300">Write to us</span>
            </span>
          </a>
        </div>
      </div>

      {/* Send a Message Form */}
      {sent ? (
        <div role="status" className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-black text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>Message received</span>
          </div>
          <p className="text-sm text-foreground">Our reply will appear under <strong>Your requests</strong> below, and we will notify you as soon as we answer.</p>
          <button type="button" className="mt-1 min-h-11 pr-4 text-sm font-bold text-primary hover:underline" onClick={() => setSent(false)}>Send another message</button>
        </div>
      ) : (
        <form className="space-y-3.5 rounded-2xl border border-border bg-card p-4 shadow-sm" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <div>
            <p className="mb-2 text-sm font-bold">What is it about?</p>
            <div role="group" aria-label="What is it about?" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {KINDS.map((k) => (
                <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}
                  className={`min-h-11 rounded-xl border px-3 text-xs sm:text-sm font-bold transition-colors ${kind === k.key ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-background text-foreground hover:bg-muted'}`}>{k.label}</button>
              ))}
            </div>
          </div>
          <label className="block text-sm font-bold">
            <span>{now.ask}</span>
            <textarea
              rows={4}
              maxLength={5000}
              value={message}
              placeholder="Say the child’s name and school if it is about one child"
              onChange={(event) => setMessage(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-base font-normal text-foreground outline-none focus:border-primary"
            />
          </label>
          {ready.length > 0 && <div className="space-y-1.5"><p className="text-sm font-bold">Maybe this answers it</p><AnswerList answers={ready} /></div>}
          {problem && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-semibold text-destructive">{problem}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {message.length > 4500 && <span className="text-sm text-muted-foreground">{5000 - message.length} letters left</span>}
            <button type="submit" disabled={busy || !message.trim()} className={`${MAIN_BUTTON} w-full sm:w-auto`}>{busy ? 'Sending…' : 'Send message'}</button>
          </div>
        </form>
      )}

      {/* Your Previous Requests */}
      {mine.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-black">Your requests ({mine.length})</h2>
          </div>
          <ul className="divide-y divide-border">
            {mine.map((row) => {
              const answered = Boolean(row.admin_response);
              return (
                <li key={row.id}>
                  <button type="button" onClick={() => setOpen(row.id)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted/60 transition-colors">
                    <span className="min-w-0">
                      <span className="block truncate font-bold text-foreground">{row.subject}</span>
                      <span className="block text-xs text-muted-foreground">{new Date(row.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    </span>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${answered ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' : 'border-border bg-muted text-muted-foreground'}`}>
                      {answered ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                      {answered && !row.satisfaction_score ? 'Read reply' : STATE_FOR_WRITER[row.status] ?? row.status}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Quick Self-Help Answers */}
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <HelpCircle className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-black">Quick answers</h2>
        </div>
        <div className="divide-y divide-border">
          {answers.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground hover:bg-muted/40">
                <span>{item.q}</span>
                <span className="shrink-0 text-xs font-bold text-primary group-open:hidden">View</span>
                <span className="hidden shrink-0 text-xs font-bold text-muted-foreground group-open:inline">Hide</span>
              </summary>
              <p className="border-t border-border/60 bg-muted/20 px-4 py-3 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
