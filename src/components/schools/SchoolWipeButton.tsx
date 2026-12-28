'use client';

import { useCallback, useState } from 'react';
import { ExclamationTriangleIcon, TrashIcon, XMarkIcon } from '@/lib/icons';

type Counts = Record<string, number>;
type Money = { owed: number; unpaid: number; paid: number; currency: string; published: number };

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

/** The records people know by name. Everything else is counted together, so nothing is hidden. */
export function whatGoes(counts: Counts): { known: string[]; others: number } {
  const known: Array<[string, string, string?]> = [
    ['students', 'learner'], ['portal_users', 'account'], ['classes', 'class', 'classes'], ['student_progress_reports', 'result'],
    ['invoices', 'invoice'], ['receipts', 'receipt'], ['lessons', 'lesson'], ['assignments', 'assignment'], ['attendance', 'attendance mark'],
    ['identity_cards', 'ID card'], ['consent_forms', 'consent form'],
  ];
  const named = new Set(known.map(([key]) => key));
  return {
    known: known.filter(([key]) => counts[key] > 0).map(([key, one, more]) => many(counts[key], one, more)),
    others: Object.entries(counts).reduce((sum, [key, n]) => (named.has(key) || key === 'schools' ? sum : sum + n), 0),
  };
}

/** On a closed school only: look at what would go, keep a copy, type the name, wipe. */
export default function SchoolWipeButton({ school, onWiped }: { school: { id: string; name: string }; onWiped?: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<{ counts: Counts; money: Money } | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'copy' | 'wipe' | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const address = `/api/schools/${school.id}/wipe`;

  const look = useCallback(async () => {
    setOpen(true); setError(''); setFound(null); setTyped(''); setCopied(false); setLooking(true);
    try {
      const res = await fetch(address, { cache: 'no-store' });
      const said = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(said.error);
      setFound({ counts: said.counts ?? {}, money: said.money });
    } catch (e: any) { setError(e?.message || 'This school could not be checked. Please try again.'); }
    finally { setLooking(false); }
  }, [address]);

  const keepCopy = async () => {
    setBusy('copy'); setError('');
    try {
      const res = await fetch(`${address}?copy=1`, { cache: 'no-store' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'school-copy.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setCopied(true);
    } catch (e: any) { setError(e?.message || 'The copy could not be saved. Please try again.'); }
    finally { setBusy(null); }
  };

  const wipe = async () => {
    setBusy('wipe'); setError('');
    try {
      const res = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmName: typed }) });
      const said = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(said.error);
      setOpen(false);
      onWiped?.(said.filesLeft ? `${school.name} was wiped. ${many(said.filesLeft, 'stored file')} could not be deleted.` : `${school.name} was wiped. Nothing of it is left.`);
    } catch (e: any) { setError(e?.message || 'The school could not be wiped. Please check whether it is still in this list.'); }
    finally { setBusy(null); }
  };

  const same = typed.trim().toLowerCase() === school.name.trim().toLowerCase();
  const close = () => { if (!busy) setOpen(false); };
  const goes = found ? whatGoes(found.counts) : null;

  return (
    <>
      <button type="button" onClick={look}
        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-600/10 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-400 hover:bg-rose-600/20 transition-colors whitespace-nowrap">
        <TrashIcon className="h-3.5 w-3.5" /> Wipe
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={close} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <div role="dialog" aria-modal="true" aria-label={`Wipe ${school.name}`} onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-card p-5 sm:max-w-lg sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15"><ExclamationTriangleIcon className="h-5 w-5 text-rose-700 dark:text-rose-400" /></span>
                <div className="min-w-0">
                  <h2 className="text-base font-black text-foreground">Wipe this school</h2>
                  <p className="break-words text-xs text-muted-foreground">{school.name}</p>
                </div>
              </div>
              <button type="button" aria-label="Close" onClick={close} className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"><XMarkIcon className="h-5 w-5" /></button>
            </div>

            {looking && (
              <p role="status" className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" /> Checking everything this school has…
              </p>
            )}

            {found && goes && (<>
              {(found.money.unpaid > 0 || found.money.published > 0) && (
                <div className="space-y-1 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-foreground">
                  {found.money.unpaid > 0 && <p><strong>This school still owes {found.money.currency === 'NGN' ? '₦' : `${found.money.currency} `}{Number(found.money.owed).toLocaleString()}</strong> on {many(found.money.unpaid, 'invoice')}. After wiping you will have no record of it here.</p>}
                  {found.money.published > 0 && <p><strong>{many(found.money.published, 'published result')}</strong> will stop opening for the families.</p>}
                </div>
              )}
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-sm font-bold text-foreground">This will be deleted for good</p>
                {goes.known.length > 0 && (
                  <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-foreground">
                    {goes.known.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  {goes.others > 0 ? `${goes.known.length ? 'Also ' : ''}${many(goes.others, 'smaller record')}: registers, messages, history and links. ` : ''}
                  People who also belong to another school keep their accounts.
                </p>
              </div>
              <button type="button" onClick={keepCopy} disabled={!!busy} className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50">
                {busy === 'copy' ? 'Saving the copy…' : copied ? 'Copy saved. Save it again' : 'Save a copy to this device first'}
              </button>
              <label className="block text-sm text-foreground">
                To wipe it, type <strong>{school.name}</strong>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false}
                  className="mt-1.5 w-full rounded-xl border border-border bg-background px-3 py-3 text-base text-foreground focus:border-rose-500 focus:outline-none sm:text-sm" />
              </label>
            </>)}

            {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}

            <div className="flex gap-2">
              <button type="button" onClick={close} disabled={!!busy} className="min-h-11 flex-1 rounded-xl border border-border bg-background px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50">Cancel</button>
              {error && !found && !looking
                ? <button type="button" onClick={look} className="min-h-11 flex-1 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground">Try again</button>
                : <button type="button" onClick={wipe} disabled={!found || !same || !!busy} className="min-h-11 flex-1 rounded-xl bg-rose-700 px-4 text-sm font-black text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40">{busy === 'wipe' ? 'Wiping…' : 'Wipe for good'}</button>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
