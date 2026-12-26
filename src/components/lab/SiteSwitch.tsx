'use client';

import { useEffect, useState } from 'react';
import { siteKey, sitePath } from '@/lib/lab/site';
import { createClient } from '@/lib/supabase/client';

const LINK = 'inline-flex min-h-11 items-center text-xs font-semibold text-primary disabled:opacity-50';

/** Where a learner's web page is online. The class teacher can also put it there or take it down. */
export function SiteSwitch({ projectId, staff = false }: { projectId: string; staff?: boolean }) {
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let here = true;
    void (createClient() as any).from('showcase_items').select('id').eq('file_url', siteKey(projectId)).eq('is_published', true).limit(1)
      .then(({ data, error }: { data: { id: string }[] | null; error: unknown }) => { if (here) { setPath(data?.[0] ? sitePath(data[0].id) : null); if (error) setNote('Could not check if this is online.'); } });
    return () => { here = false; };
  }, [projectId]);

  const save = async (online: boolean) => {
    setBusy(true); setNote('');
    try {
      const res = await fetch(`/api/lab/projects/${projectId}/site`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ online, agreed }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPath(json.data.path); setAsking(false); setAgreed(false); setNote(online ? 'It is online now.' : 'It is no longer online.');
    } catch (error) {
      setNote(error instanceof Error && error.message ? error.message : 'Check your internet and try again.');
    } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${path}`); setNote('Link copied.'); } catch { setNote('Open the page and copy its address.'); }
  };

  if (path === undefined) return null;
  return (
    <div className="text-xs">
      <div className="flex flex-wrap gap-x-4">
        {path && <><a href={path} target="_blank" rel="noopener" className={LINK}>Open website</a><button type="button" onClick={() => void copy()} className={LINK}>Copy link</button></>}
        {staff && !asking && <button type="button" disabled={busy} onClick={() => setAsking(true)} className={LINK}>{path ? 'Put changes online' : 'Put online'}</button>}
        {staff && path && <button type="button" disabled={busy} onClick={() => void save(false)} className={LINK}>Take down</button>}
      </div>
      {!path && !staff && <p className="text-muted-foreground">Your teacher can put this online.</p>}
      {asking && (
        <div className="space-y-1 rounded-lg border border-border p-3">
          <label className="flex items-start gap-2"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" /><span>I checked this page. Parents agreed to every child’s face, voice or name on it.</span></label>
          <div className="flex gap-4"><button type="button" disabled={busy || !agreed} onClick={() => void save(true)} className={LINK}>{busy ? 'Saving…' : 'Put online'}</button><button type="button" onClick={() => setAsking(false)} className={LINK}>Cancel</button></div>
        </div>
      )}
      {note && <p role="status" className="text-muted-foreground">{note}</p>}
    </div>
  );
}
