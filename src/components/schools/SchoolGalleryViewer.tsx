'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { FilmPlayer, type Clip } from '@/components/showcase/Films';
import { qrDataUrl } from '@/lib/cards/qr';
import type { SchoolGalleryItem } from '@/lib/schools/gallery-types';

const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';
const clipOf = (item: SchoolGalleryItem): Clip => ({ kind: item.media_type, src: item.url });

/** The code printed on the school report. It opens the lasting page of the video, not a link that runs out. */
function ReportCode({ token }: { token: string }) {
  const [code, setCode] = useState('');
  useEffect(() => { let here = true; void qrDataUrl(`${window.location.origin}/c/${token}`).then((made) => { if (here) setCode(made); }).catch(() => {}); return () => { here = false; }; }, [token]);
  // eslint-disable-next-line @next/next/no-img-element -- made in the browser
  return code ? <img src={code} alt="Code that opens this video" className="mt-2 h-24 w-24 rounded-lg bg-white p-1" /> : null;
}

/** Every photo and video of one school. They are added in the Showcase, where the class is chosen. */
export function SchoolGalleryViewer({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const [items, setItems] = useState<SchoolGalleryItem[] | null>(null);
  const [showing, setShowing] = useState<Clip | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/schools/${schoolId}/gallery`, { cache: 'no-store' }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setItems((old) => (res?.ok ? json?.items ?? [] : old ?? []));
    setProblem(res?.ok ? '' : 'The photos could not be opened. Check your internet and try again.');
  }, [schoolId]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  const remove = async (item: SchoolGalleryItem) => {
    if (!window.confirm(`Delete “${item.title}” for good? It goes from the showcase and the school report too.`)) return;
    setBusy(true);
    const res = await fetch(`/api/schools/${schoolId}/gallery?itemId=${encodeURIComponent(item.id)}`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) await load(); else setProblem('It could not be deleted. Please try again.');
    setBusy(false);
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-5">
        <h3 className="text-lg font-bold text-foreground">Photos and videos of {schoolName}</h3>
        <Link href="/dashboard/showcase?add=class" className={LINK}>Add a photo or video</Link>
      </div>
      {problem && <p role="alert" className="text-[15px] font-medium text-foreground">{problem} <button type="button" onClick={() => void load()} className={LINK}>Try again</button></p>}
      {!items ? <p role="status" className="text-[15px] text-muted-foreground">Opening the photos…</p> : !items.length ? !problem && <p className="text-[15px] text-foreground">Nothing yet. A teacher can add one after class, from the register or the Showcase.</p> : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.id} className="overflow-hidden rounded-2xl border border-border bg-card">
              <button type="button" onClick={() => setShowing(clipOf(item))} aria-label={`${item.media_type === 'video' ? 'Watch' : 'See'} ${item.title}`} className="relative block aspect-video w-full bg-black">
                {item.media_type === 'video'
                  ? <video src={`${item.url}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />
                  // eslint-disable-next-line @next/next/no-img-element -- the address changes each time it is asked for
                  : <img src={item.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
              </button>
              <div className="px-4 py-3">
                <p className="break-words text-[15px] font-semibold text-foreground">{item.title}</p>
                <p className="text-sm text-muted-foreground">{new Date(item.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}{item.is_capstone_demo && ' · In the school report'}</p>
                {item.is_capstone_demo && item.media_type === 'video' && item.share_token && <ReportCode token={item.share_token} />}
                <button type="button" disabled={busy} onClick={() => void remove(item)} className={LINK}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <FilmPlayer clip={showing} onClose={() => setShowing(null)} />
    </section>
  );
}
