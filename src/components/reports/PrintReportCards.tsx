'use client';

import { memo, useEffect, useRef, useState, type ComponentProps } from 'react';
import { ReportCardByFormat } from '@/components/reports/ReportCardByFormat';
import { createClient } from '@/lib/supabase/client';
import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { printElements } from '@/lib/print/print-element';

type Look = Omit<ComponentProps<typeof ReportCardByFormat>, 'report'>;
const Sheet = memo(function Sheet({ report, look }: { report: any; look: Look }) { return <div data-sheet><ReportCardByFormat report={report} {...look} /></div>; });

/** A phone cannot hold a hundred drawn pages, so it gets them in smaller parts. */
const partSize = () => (window.matchMedia('(pointer: coarse)').matches ? 25 : 100);
const cards = (n: number) => `${n} report ${n === 1 ? 'card' : 'cards'}`;

/**
 * Gets many report cards ready a few at a time, so the page never stops answering, and prints
 * only when every card and its pictures are in place. Printing starts from the person's own tap.
 */
export function PrintReportCards({ reportIds, term, look, onClose }: { reportIds: string[]; /** Shown to the person, such as "First Term 2026/2027". */ term: string; look: Look; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [size] = useState(partSize);
  const [part, setPart] = useState(0);
  const [again, setAgain] = useState(0);
  const [reports, setReports] = useState<any[]>([]);
  const [drawn, setDrawn] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [printed, setPrinted] = useState(false);
  // What was asked for when the box opened. The list behind it may be read again meanwhile.
  const [ids] = useState(reportIds);
  const parts = Math.ceil(ids.length / size);
  const from = part * size;

  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);

  useEffect(() => {
    let gone = false;
    const wanted = ids.slice(from, from + size);
    void fetchRowsByIds<any>(wanted, (some) => createClient().from('student_progress_reports').select('*').in('id', some), 50).then(({ data, error: problem }) => {
      if (gone) return;
      const found = new Map(data.map((row) => [row.id, row]));
      const rows = wanted.flatMap((id) => found.get(id) ?? []);
      if (problem || !rows.length) { setError('The report cards could not be opened. Check your network and try again.'); return; }
      setReports(rows); setDrawn(Math.min(3, rows.length));
    });
    return () => { gone = true; };
  }, [ids, from, size, again]);

  useEffect(() => {
    if (!reports.length) return;
    let gone = false;
    if (drawn < reports.length) {
      const next = setTimeout(() => setDrawn((n) => Math.min(n + 3, reports.length)), 30);
      return () => clearTimeout(next);
    }
    const pictures = [...(paper.current?.querySelectorAll('img') ?? [])].map((img) => { img.loading = 'eager'; return img.decode().catch(() => undefined); });
    void Promise.race([Promise.all(pictures), new Promise((done) => { setTimeout(done, 10_000); })]).then(() => { if (!gone) setReady(true); });
    return () => { gone = true; };
  }, [reports, drawn]);

  const start = (to: number) => { setReports([]); setDrawn(0); setReady(false); setPrinted(false); setError(''); setPart(to); setAgain((n) => n + 1); };
  const print = () => {
    printElements([...(paper.current?.querySelectorAll<HTMLElement>('[data-sheet]') ?? [])], { title: `Report cards ${term}`.trim(), card: true });
    setPrinted(true);
  };
  const waiting = reports.filter((row) => !row.is_published).length;
  const missing = ready ? Math.min(size, ids.length - from) - reports.length : 0;

  return (
    <dialog ref={box} aria-labelledby="print-cards-title" onClose={onClose} className="m-auto w-[min(30rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 id="print-cards-title" className="text-lg font-bold">Print report cards</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-base">{cards(ids.length)}{term && `, ${term}`}{parts > 1 && `. This phone or tablet prints them ${size} at a time. Now ${from + 1} to ${Math.min(from + size, ids.length)}`}.</p>
        {error ? (
          <><p role="alert" className="text-sm font-semibold text-destructive">{error}</p><button type="button" onClick={() => start(part)} className="min-h-12 w-full rounded-lg border border-border px-5 text-sm font-semibold">Try again</button></>
        ) : (
          <>
            {!ready && (
              <div role="status">
                <p className="text-sm text-muted-foreground">{reports.length ? `Getting them ready, ${drawn} of ${reports.length}` : 'Opening the report cards…'}</p>
                <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${reports.length ? (drawn / reports.length) * 100 : 4}%` }} /></div>
              </div>
            )}
            {ready && waiting > 0 && <p className="text-sm">{waiting === 1 ? '1 of these is' : `${waiting} of these are`} not published yet, so the family cannot see {waiting === 1 ? 'it' : 'them'}.</p>}
            {missing > 0 && <p role="alert" className="text-sm font-semibold">{cards(missing)} could not be found and {missing === 1 ? 'is' : 'are'} left out.</p>}
            <button type="button" disabled={!ready} onClick={print} className="min-h-12 w-full rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{printed ? 'Print again' : `Print or save ${cards(ready ? reports.length : Math.min(size, ids.length - from))}`}</button>
            {printed && part + 1 < parts && <button type="button" onClick={() => start(part + 1)} className="min-h-12 w-full rounded-lg border border-border px-5 text-sm font-semibold">Go on to {from + size + 1} to {Math.min(from + 2 * size, ids.length)}</button>}
          </>
        )}
      </div>
      <div aria-hidden inert className="pointer-events-none fixed left-[-10000px] top-0 w-[794px]">
        <div ref={paper} data-theme="light" style={{ background: '#fff', color: '#111827', colorScheme: 'light' }}>
          {reports.slice(0, drawn).map((report) => <Sheet key={report.id} report={report} look={look} />)}
        </div>
      </div>
    </dialog>
  );
}
