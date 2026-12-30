'use client';

import { useEffect, useMemo, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { fillGaps, gapsIn, READY_MESSAGES, sayGap, workMessage, type ShareableWork } from '@/lib/messages/ready';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import { askFor, GapFields } from './GapFields';

export type WriteGroup = { id: string; name: string; link: string; class_name?: string | null; school_id: string | null; can_change?: boolean };
type Sent = { id: string; sent_by_name: string | null; message: string; sent_at: string };
type Mine = { id: string; title: string; body: string; for_all: boolean; can_change: boolean };
/** Messages used to be kept on one phone. They move to the person's account the first time this opens. */
const OLD_KEY = 'rillcod_wa_tpl_v2';
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal text-foreground outline-none focus:border-primary';

async function call(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json;
}

/** Choose a message, fill what is missing, send it. Used inside a class and on the groups page. */
export function WriteToGroups({ groups, onClose, onSent }: { groups: WriteGroup[]; onClose: () => void; onSent?: (id: string) => void }) {
  const one = groups.length === 1 ? groups[0] : null;
  const schoolId = groups.every((g) => g.school_id === groups[0].school_id) ? groups[0].school_id : null;
  const [facts, setFacts] = useState<Record<string, string> | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [canShare, setCanShare] = useState(false);
  const [forAll, setForAll] = useState(false);
  const [work, setWork] = useState<ShareableWork[] | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [asked, setAsked] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState<string[]>([]);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [sureClear, setSureClear] = useState(false);

  useEffect(() => {
    let here = true;
    void (async () => {
      try {
        let old: Array<{ body?: string }> = [];
        try { old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]'); } catch { /* none kept */ }
        for (const row of old) if (row.body) await call('/api/ready-messages', 'POST', { body: row.body });
        if (old.length) localStorage.removeItem(OLD_KEY);
        const json = await call(`/api/ready-messages${schoolId ? `?school_id=${schoolId}` : ''}`);
        if (!here) return;
        setFacts(json.facts ?? {}); setMine(json.mine ?? []); setCanShare(!!json.can_share);
      } catch (error) { if (here) { setFacts({}); setProblem((error as Error).message); } }
    })();
    return () => { here = false; };
  }, [schoolId]);

  const said = useMemo(() => Object.fromEntries(Object.entries(values).map(([gap, typed]) => [gap, sayGap(gap, typed)])), [values]);
  const text = source === null ? '' : fillGaps(source, said);
  const left = gapsIn(text);
  const start = (body: string) => {
    const next = fillGaps(body, facts ?? {});
    setSource(next); setAsked(gapsIn(next)); setValues({}); setNote(''); setProblem('');
  };
  const showWork = async () => {
    try { setWork((await call('/api/assignments?limit=40&is_active=true')).data ?? []); } catch (error) { setProblem((error as Error).message); }
  };
  const openSent = async () => {
    if (!one || sent) return;
    try { setSent((await call(`/api/whatsapp-groups/broadcasts?group_id=${one.id}&limit=40`)).data ?? []); } catch (error) { setProblem((error as Error).message); }
  };
  const record = (group: WriteGroup) => {
    setOpened((now) => [...new Set([...now, group.id])]);
    void call('/api/whatsapp-groups/broadcasts', 'POST', { group_id: group.id, message: text.trim() })
      .then((json) => { onSent?.(group.id); setSent((now) => now && json.data ? [json.data, ...now] : now); })
      .catch(() => setProblem(`WhatsApp opened, but we could not keep a record for ${group.name}.`));
  };
  /** Runs on the tap itself, so phones let WhatsApp open. */
  const copyFor = (group: WriteGroup) => {
    void navigator.clipboard?.writeText(text.trim()).then(() => setNote('Copied. Paste it in the group and send.')).catch(() => setProblem('The phone did not copy the message. Please copy it by hand.'));
    record(group);
  };
  const ready = !!text.trim() && left.length === 0;
  const nextPendingGroup = !one ? groups.find((g) => !opened.includes(g.id) && Boolean(groupLinkFrom(g.link))) ?? null : null;
  const keep = () => void call('/api/ready-messages', 'POST', { body: source, for_all: forAll }).then((json) => { setMine((now) => [json.data, ...now]); setNote(forAll ? 'Saved for all teachers.' : 'Saved. It is under Your messages.'); }).catch((error) => setProblem(error.message));

  const Open = ({ group, label }: { group: WriteGroup; label: string }) => {
    const link = groupLinkFrom(group.link);
    if (!link) return <span className="text-destructive">The link is not right. Please change it.</span>;
    return ready ? <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`${label} ${group.name}`} onClick={() => copyFor(group)} className={`${PLAIN_BUTTON} inline-flex items-center justify-center`}>{opened.includes(group.id) ? 'Opened ✓' : label}</a>
      : <button type="button" disabled className={PLAIN_BUTTON}>{label}</button>;
  };
  const shown = READY_MESSAGES.filter((m) => !m.needs || facts?.[m.needs]);
  const Row = ({ label, body }: { label: string; body: string }) => <button type="button" onClick={() => start(body)} className="min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-left font-semibold hover:bg-muted">{label}</button>;

  return (
    <Sheet title={source === null ? 'Write to the group' : 'Your message'} note={one ? one.class_name || one.name : `${groups.length} groups`} onClose={onClose}
      foot={source === null ? undefined : ready
        ? <a href={`https://wa.me/?text=${encodeURIComponent(text.trim())}`} target="_blank" rel="noopener noreferrer" className={`${MAIN_BUTTON} inline-flex items-center justify-center`} onClick={() => { setNote('In WhatsApp, choose the group and tap send.'); groups.forEach(record); }}>Send on WhatsApp</a>
        : <button type="button" disabled className={MAIN_BUTTON}>{left.length ? `Fill in: ${left[0]}` : 'Write a message'}</button>}>
      {source === null ? (
        !facts ? <p className="text-muted-foreground">Getting your messages ready…</p> : (
          <>
            <button type="button" className={`${MAIN_BUTTON} w-full`} onClick={() => start('')}>Write my own</button>
            {mine.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-bold">Your messages</h3>
                {mine.map((row) => (
                  <div key={row.id} className="flex items-center gap-2"><Row label={row.title} body={row.body} />
                    {row.can_change && <button type="button" aria-label={`Remove ${row.title}`} className="min-h-11 shrink-0 px-2 font-semibold text-destructive" onClick={() => void call(`/api/ready-messages?id=${row.id}`, 'DELETE').then(() => setMine((now) => now.filter((m) => m.id !== row.id))).catch((error) => setProblem(error.message))}>Remove</button>}
                  </div>
                ))}
              </section>
            )}
            {[...new Set(shown.map((m) => m.kind))].map((kind) => (
              <section key={kind} className="space-y-2">
                <h3 className="font-bold">{kind}</h3>
                <div className="grid gap-2 sm:grid-cols-2">{shown.filter((m) => m.kind === kind).map((m) => <Row key={m.id} label={m.label} body={m.text} />)}
                  {kind === 'Lessons' && work === null && <button type="button" onClick={() => void showWork()} className="min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-left font-semibold hover:bg-muted">Share a home practice</button>}
                </div>
                {kind === 'Lessons' && work && (work.length ? (
                  <label className="block font-medium">Which home practice?
                    <select className={FIELD} defaultValue="" onChange={(event) => { const found = work.find((row) => row.id === event.target.value); if (found) start(workMessage(found)); }}>
                      <option value="">Choose</option>{work.map((row) => <option key={row.id} value={row.id}>{[row.title, row.metadata?.target_class_name].filter(Boolean).join(', ')}</option>)}
                    </select>
                  </label>
                ) : <p className="text-muted-foreground">No home practice is open now.</p>)}
              </section>
            ))}
          </>
        )
      ) : (
        <>
          <button type="button" className="min-h-11 pr-4 font-semibold text-primary" onClick={() => setSource(null)}>Choose another message</button>
          <GapFields gaps={asked} values={values} onChange={(gap, typed) => setValues((now) => ({ ...now, [gap]: typed }))} />
          <label className="block font-semibold">Message
            <textarea aria-label="Message" rows={9} className={FIELD} value={text} onChange={(event) => { setSource(event.target.value); setAsked(gapsIn(event.target.value)); setValues({}); setNote(''); }} />
          </label>
          {left.length > 0 && <p className="text-muted-foreground">Still to fill: {left.map(askFor).join(', ')}.</p>}
          {ready && one && <Open group={one} label="Copy it and open the group" />}
          {source.trim() && !mine.some((row) => row.body === source.trim()) && (
            <div className="flex flex-wrap items-center gap-x-4">
              <button type="button" className="min-h-11 font-semibold text-primary" onClick={keep}>Keep this message to use again</button>
              {canShare && <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-primary" checked={forAll} onChange={(event) => setForAll(event.target.checked)} />For all teachers</label>}
            </div>
          )}
        </>
      )}
      {note && <p role="status" className="font-semibold">{note}</p>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {!one && source !== null && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs font-semibold">
            <span>Progress: <strong>{opened.length} of {groups.length}</strong> groups opened</span>
            {ready && nextPendingGroup && (
              <a
                href={groupLinkFrom(nextPendingGroup.link)!}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => copyFor(nextPendingGroup)}
                className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
              >
                Copy &amp; Open Next ({nextPendingGroup.class_name || nextPendingGroup.name}) →
              </a>
            )}
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {groups.map((group) => (
              <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="min-w-0 flex-1 break-words font-medium">{group.class_name || group.name}</span>
                <Open group={group} label="Copy and open" />
              </li>
            ))}
          </ul>
        </div>
      )}
      {one && (
        <details onToggle={(event) => { if ((event.target as HTMLDetailsElement).open) void openSent(); }}>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">Sent before</summary>
          {sent === null ? <p className="text-muted-foreground">Loading…</p> : sent.length === 0 ? <p className="text-muted-foreground">None yet.</p> : (
            <>
              <ul className="space-y-2">
                {sent.map((row) => (
                  <li key={row.id} className="rounded-xl border border-border p-3">
                    <p className="whitespace-pre-wrap break-words">{row.message}</p>
                    <p className="mt-1 text-muted-foreground">{row.sent_by_name || 'Staff'}, {new Date(row.sent_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    <button type="button" className="min-h-11 pr-4 font-semibold text-primary" onClick={() => start(row.message)}>Use again</button>
                    <button type="button" className="min-h-11 font-semibold text-destructive" onClick={() => void call(`/api/whatsapp-groups/broadcasts?id=${row.id}`, 'DELETE').then(() => setSent((now) => now?.filter((item) => item.id !== row.id) ?? now)).catch((error) => setProblem(error.message))}>Remove</button>
                  </li>
                ))}
              </ul>
              {(canShare || one.can_change) && <button type="button" className="min-h-11 font-semibold text-destructive" onClick={() => sureClear ? void call(`/api/whatsapp-groups/broadcasts?group_id=${one.id}`, 'DELETE').then(() => { setSent([]); setSureClear(false); }).catch((error) => setProblem(error.message)) : setSureClear(true)}>{sureClear ? 'Yes, remove all of them' : 'Remove all'}</button>}
            </>
          )}
        </details>
      )}
    </Sheet>
  );
}
