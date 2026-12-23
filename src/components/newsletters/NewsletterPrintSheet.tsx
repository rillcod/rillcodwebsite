'use client';

import { useMemo, useState } from 'react';
import { ScaledIframePreview } from '@/components/finance/ops/ScaledIframePreview';
import { newsletterHtml, PAGE_WIDTH, type NewsletterPage, type NewsletterTextSize } from '@/lib/newsletters/document';
import { newsletterPdf, saveFile } from '@/lib/newsletters/pdf';
import { printHtml } from '@/lib/print/print-document';
import { NewsletterSheet } from './NewsletterSheet';
import { FIELD, PLAIN, PRIMARY } from './types';

export function NewsletterPrintSheet({ page, onClose }: { page: Pick<NewsletterPage, 'title' | 'content' | 'schoolName' | 'date'>; onClose: () => void }) {
  const [textSize, setTextSize] = useState<NewsletterTextSize>('normal');
  const [twoColumns, setTwoColumns] = useState(false);
  const [issue, setIssue] = useState('');
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function';

  const full = useMemo<NewsletterPage>(() => ({
    ...page, textSize, twoColumns, issue, assetBase: typeof window === 'undefined' ? '' : window.location.origin,
  }), [page, textSize, twoColumns, issue]);
  const html = useMemo(() => newsletterHtml(full), [full]);

  const makePdf = async (share: boolean) => {
    setWorking(true);
    setProblem(null);
    try {
      const file = await newsletterPdf(full);
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: page.title });
      else saveFile(file);
    } catch (error) {
      // Closing the share box is a choice, not a fault.
      if ((error as Error)?.name !== 'AbortError') setProblem('The PDF could not be made on this device. Use Print, then choose “Save as PDF”.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <NewsletterSheet wide title="Print or share" onClose={onClose} footer={(
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <button type="button" onClick={() => printHtml(html)} className={PLAIN}>Print</button>
        <button type="button" disabled={working} onClick={() => void makePdf(false)} className={canShare ? PLAIN : PRIMARY}>{working ? 'Making PDF…' : 'Save PDF'}</button>
        {canShare && <button type="button" disabled={working} onClick={() => void makePdf(true)} className={`${PRIMARY} col-span-2`}>Share</button>}
      </div>
    )}>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">Text size
          <select value={textSize} onChange={(e) => setTextSize(e.target.value as NewsletterTextSize)} className={FIELD}>
            <option value="small">Small</option><option value="normal">Normal</option><option value="large">Large</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Issue number
          <input value={issue} maxLength={20} onChange={(e) => setIssue(e.target.value)} placeholder="Optional" className={FIELD} />
        </label>
        <label className="col-span-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium sm:col-span-1 sm:self-end">
          <input type="checkbox" checked={twoColumns} onChange={(e) => setTwoColumns(e.target.checked)} className="h-5 w-5 accent-primary" />
          Two columns (print only)
        </label>
      </div>
      {problem && <p role="alert" className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-900 dark:text-rose-100">{problem}</p>}
      <ScaledIframePreview html={html} label="Newsletter preview" baseWidth={PAGE_WIDTH} minHeight={400} />
    </NewsletterSheet>
  );
}
