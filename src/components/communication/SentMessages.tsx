'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { countOutcomes, groupPeople, groupSendings, kindOf, OUTCOME_WORDS, outcomeOf, reasonFor, type Outcome, type OutcomeCount } from '@/lib/communication/plain-delivery';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ChevronDownIcon } from '@/lib/icons';

export type SentRow = {
  id: string; channel: string | null; recipient: string | null; provider: string | null; status: string | null; automated: boolean | null; kind: string | null;
  subject: string | null; error: string | null; settled_at: string | null; name: string | null; role: string | null; school: string | null;
  internal: boolean; can_send_again: boolean; has_words?: boolean; sent_at?: string | null; delivered_at?: string | null; read_at?: string | null; failed_at?: string | null; created_at: string;
};
export const FIELD = 'min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground outline-none focus:border-primary sm:text-sm';
export const moment = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
export const channelName = (channel: string | null) => (channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : channel === 'email' ? 'Email' : 'On their page');

const CHIP: Record<Outcome, string> = {
  arrived: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300', opened: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  waiting: 'bg-sky-500/10 text-sky-800 dark:text-sky-300', unsure: 'bg-sky-500/10 text-sky-800 dark:text-sky-300',
  failed: 'bg-rose-500/10 text-rose-700 dark:text-rose-300', held: 'bg-amber-500/10 text-amber-900 dark:text-amber-200',
};
const Chip = ({ out, children }: { out: Outcome; children: ReactNode }) => <span className={`inline-block shrink-0 rounded-lg px-2 py-1 text-xs font-semibold ${CHIP[out]}`}>{children}</span>;

/** How a group of messages fared, drawn to size and written beside it. */
function OutcomeBar({ count }: { count: OutcomeCount }) {
  const parts = [
    { key: 'ok', n: count.arrived + count.opened, says: 'arrived', fill: 'bg-emerald-600' },
    { key: 'wait', n: count.waiting + count.unsure, says: 'no answer back', fill: 'bg-sky-600' },
    { key: 'bad', n: count.failed, says: 'did not arrive', fill: 'bg-rose-500' },
    { key: 'held', n: count.held, says: 'not sent', fill: 'bg-amber-500' },
  ].filter((part) => part.n > 0);
  return (
    <span className="block">
      <span aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded bg-muted">{parts.map((part) => <span key={part.key} className={part.fill} style={{ flexGrow: part.n }} />)}</span>
      <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {parts.map((part) => <span key={part.key} className="inline-flex items-center gap-1.5"><span aria-hidden className={`h-2 w-2 rounded-sm ${part.fill}`} />{part.n} {part.says}</span>)}
      </span>
    </span>
  );
}

/** One message to one person: what happened, when, why not, and the words if they were kept. */
function MessageLine({ row, about }: { row: SentRow; about: 'person' | 'subject' }) {
  const [words, setWords] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const out = outcomeOf(row);
  const steps = [['Sent', row.sent_at], ['arrived', row.delivered_at], ['opened', row.read_at], ['came back', row.failed_at]].filter(([, at]) => at) as Array<[string, string]>;
  const read = async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/admin/email-log?words=${row.id}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setWords(json.html);
    } catch (cause) { setProblem(cause instanceof Error && cause.message ? cause.message : 'The words did not load. Please try again.'); }
  };
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words font-semibold text-foreground">{about === 'person' ? row.name || row.recipient || 'Nobody named' : row.subject || (kindOf(row) === 'Other message' ? `${channelName(row.channel)} message` : kindOf(row))}</p>
        <Chip out={out}>{OUTCOME_WORDS[out]}</Chip>
      </div>
      {about === 'person' && row.name && row.recipient && <p className="break-all text-muted-foreground">{row.recipient}{row.school ? `, ${row.school}` : ''}</p>}
      <p className="text-muted-foreground">{about === 'subject' ? `${channelName(row.channel)} to ${row.recipient ?? 'nobody named'}. ` : ''}{steps.length ? steps.map(([word, at]) => `${word} ${moment(at)}`).join(', ') : `Written ${moment(row.created_at)}`}</p>
      {(out === 'failed' || out === 'held') && <p className="mt-1 text-foreground">{reasonFor(row).why}{row.settled_at ? ' Put right.' : ''}</p>}
      {row.has_words && <button type="button" className="min-h-11 text-sm font-semibold text-primary hover:underline" onClick={() => (words === null ? void read() : setWords(null))}>{words === null ? 'Read the message' : 'Close the message'}</button>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {/* The letter is shown in a locked frame: no scripts, and it cannot reach this page. */}
      {words !== null && <iframe title={`Message to ${row.name ?? row.recipient ?? 'this person'}`} sandbox="" srcDoc={words} className="h-96 w-full rounded-xl border border-border bg-white" />}
    </li>
  );
}

function Fold({ head, bar, open, onToggle, children }: { head: ReactNode; bar: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-4 text-left hover:bg-muted/40 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
        <span className="min-w-0">{head}</span>
        <span className="order-3 col-span-2 md:order-none md:col-span-1">{bar}</span>
        <ChevronDownIcon aria-hidden className={`h-5 w-5 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && children}
    </li>
  );
}

/** Who it went to, by name, so nobody has to open the line to find out. */
export function toWhom(rows: ReadonlyArray<Pick<SentRow, 'name' | 'recipient'>>): string {
  const names = [...new Set(rows.map((row) => row.name || row.recipient || 'nobody named'))];
  return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ');
}

const STEP = 30;
type SendOrder = 'new' | 'old' | 'trouble' | 'many';
type PersonOrder = 'trouble' | 'new' | 'quiet' | 'many' | 'name';
const trouble = (count: OutcomeCount) => count.failed + count.held;
const SEND_ORDERS: Record<SendOrder, string> = { new: 'Newest first', old: 'Oldest first', trouble: 'Most that did not get there', many: 'Sent to the most people' };
const PERSON_ORDERS: Record<PersonOrder, string> = { trouble: 'Nothing got through first', new: 'Newest first', quiet: 'Longest since we wrote', many: 'Most messages first', name: 'By name' };

export function SentMessages({ rows, view }: { rows: SentRow[]; view: 'sent' | 'people' }) {
  const [sendOrder, setSendOrder] = useState<SendOrder>('new');
  const [personOrder, setPersonOrder] = useState<PersonOrder>('trouble');
  const [open, setOpen] = useState('');
  const [most, setMost] = useState(STEP);

  const sendings = useMemo(() => groupSendings(rows).map((one) => ({ ...one, count: countOutcomes(one.rows) })).sort((a, b) =>
    (sendOrder === 'old' ? a.at.localeCompare(b.at) : sendOrder === 'trouble' ? trouble(b.count) - trouble(a.count) : sendOrder === 'many' ? b.rows.length - a.rows.length : 0) || b.at.localeCompare(a.at)), [rows, sendOrder]);
  const people = useMemo(() => groupPeople(rows).sort((a, b) =>
    (personOrder === 'trouble' ? Number(b.never) - Number(a.never) || trouble(b.count) - trouble(a.count) : personOrder === 'quiet' ? a.at.localeCompare(b.at) : personOrder === 'many' ? b.rows.length - a.rows.length : personOrder === 'name' ? a.name.localeCompare(b.name) : 0) || b.at.localeCompare(a.at)), [rows, personOrder]);
  const total = view === 'sent' ? sendings.length : people.length;
  const orders = view === 'sent' ? SEND_ORDERS : PERSON_ORDERS;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3 sm:px-4">
        <h2 className="text-sm font-bold">{view === 'sent' ? `${total} sending${total === 1 ? '' : 's'}, ${rows.length.toLocaleString('en-NG')} message${rows.length === 1 ? '' : 's'}` : `${total} ${total === 1 ? 'person' : 'people'}`}</h2>
        <select aria-label="Order" className={`${FIELD} sm:max-w-64`} value={view === 'sent' ? sendOrder : personOrder} onChange={(event) => { setMost(STEP); if (view === 'sent') setSendOrder(event.target.value as SendOrder); else setPersonOrder(event.target.value as PersonOrder); }}>
          {Object.entries(orders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {total === 0 && <p className="p-4 text-sm text-muted-foreground">No message here. Try a longer time or fewer choices above.</p>}
      <ul className="divide-y divide-border">
        {view === 'sent' ? sendings.slice(0, most).map((one) => (
          <Fold key={one.key} open={open === one.key} onToggle={() => setOpen(open === one.key ? '' : one.key)} bar={<OutcomeBar count={one.count} />}
            head={<><span className="block break-words font-semibold text-foreground">{one.kind === 'Other message' ? one.title || `${channelName(one.channel)} message` : one.kind}</span>
              {one.title && one.kind !== 'Other message' && <span className="block break-words text-sm text-muted-foreground">{one.title}</span>}
              <span className="block break-words text-sm text-foreground">To {toWhom(one.rows)}</span>
              <span className="block text-xs text-muted-foreground">{channelName(one.channel)}, {dayOf(one.at)}, {one.rows.length} message{one.rows.length === 1 ? '' : 's'}</span></>}>
            <ul className="divide-y divide-border border-t border-border bg-muted/20">{one.rows.map((row) => <MessageLine key={row.id} row={row} about="person" />)}</ul>
          </Fold>
        )) : people.slice(0, most).map((one) => (
          <Fold key={one.key} open={open === one.key} onToggle={() => setOpen(open === one.key ? '' : one.key)} bar={<OutcomeBar count={one.count} />}
            head={<><span className="flex flex-wrap items-center gap-2"><span className="break-words font-semibold text-foreground">{one.name}</span>{one.never && <Chip out="failed">Nothing got through</Chip>}</span>
              <span className="block text-xs text-muted-foreground">{[one.rows.find((row) => row.school)?.school, `last message ${dayOf(one.at)}`].filter(Boolean).join(', ')}</span></>}>
            <ul className="divide-y divide-border border-t border-border bg-muted/20">{one.rows.map((row) => <MessageLine key={row.id} row={row} about="subject" />)}</ul>
          </Fold>
        ))}
      </ul>
      {total > most && <div className="border-t border-border p-3"><button type="button" className={`${PLAIN_BUTTON} w-full`} onClick={() => setMost(most + 60)}>Show more ({(total - most).toLocaleString('en-NG')} left)</button></div>}
    </section>
  );
}
