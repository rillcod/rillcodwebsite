'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { paperWidthPx } from '@/lib/billing/join-documents';

/**
 * ScaledIframePreview
 * Renders arbitrary HTML inside an iframe that is auto-scaled to fit the
 * container width. Used by the builders to show a pixel-accurate live preview
 * of the printable document while the user edits the form.
 *
 * - Mobile-friendly: scales to any container width.
 * - Follows the document's real size (never its own frame), so there is no empty
 *   gap underneath and wide tables are scaled to fit instead of being cut off.
 * - Document background stays white so the preview looks like real paper even
 *   on a dark theme.
 */
export function ScaledIframePreview({
  html,
  srcUrl,
  label,
  baseWidth: givenWidth,
  minHeight = 1100,
}: {
  html?: string;
  srcUrl?: string;
  label: string;
  /** Leave out to use the paper size the document itself asks for. */
  baseWidth?: number;
  minHeight?: number;
}) {
  const baseWidth = givenWidth ?? paperWidthPx(html ?? '') ?? 900;
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeElRef = useRef<HTMLIFrameElement>(null);
  const [fitScale, setFitScale] = useState(0.42);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [customScale, setCustomScale] = useState(0.85);
  const [height, setHeight] = useState(minHeight);
  const [docWidth, setDocWidth] = useState(baseWidth);
  const observerRef = useRef<ResizeObserver | null>(null);

  const measureDocument = useCallback(() => {
    try {
      const doc = iframeElRef.current?.contentDocument;
      const body = doc?.body;
      if (!doc || !body) return;
      // Width first, always from the paper's own width. Measuring from the width the frame
      // already has could only ever grow, so the page stretched a little on each change.
      const frame = iframeElRef.current!;
      const shown = frame.style.width;
      frame.style.width = `${baseWidth}px`;
      const w = Math.max(baseWidth, doc.documentElement.scrollWidth);
      frame.style.width = `${w}px`;
      // documentElement.scrollHeight is never smaller than the frame itself, so measuring
      // it makes the preview grow on every pass. Measure where the content really ends.
      const style = doc.defaultView?.getComputedStyle(body);
      let bottom = 0;
      for (const child of Array.from(body.children)) {
        const rect = child.getBoundingClientRect();
        if (rect.height > 0) {
          const margin = parseFloat(doc.defaultView?.getComputedStyle(child).marginBottom || '0') || 0;
          bottom = Math.max(bottom, rect.bottom + margin);
        }
      }
      const h = Math.ceil(bottom + (parseFloat(style?.paddingBottom || '0') || 0));
      if (h > 100) setHeight((prev) => (Math.abs(prev - h) < 2 ? prev : h));
      if (shown !== `${w}px`) setDocWidth(w);
    } catch {
      /* cross-origin — keep current size */
    }
  }, [baseWidth]);

  /** Re-measure whenever the document changes size: late images, fonts, live edits. */
  const watchDocument = () => {
    observerRef.current?.disconnect();
    measureDocument();
    try {
      const doc = iframeElRef.current?.contentDocument;
      if (!doc?.body) return;
      const ro = new ResizeObserver(() => requestAnimationFrame(measureDocument));
      ro.observe(doc.body);
      Array.from(doc.body.children).forEach((c) => ro.observe(c));
      observerRef.current = ro;
      void doc.fonts?.ready.then(measureDocument);
    } catch {
      /* cross-origin */
    }
  };
  useEffect(() => () => observerRef.current?.disconnect(), []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      // offsetWidth is unaffected by the inner scrollbar appearing/disappearing, so the scale can't oscillate (44% glitch)
      const w = el.offsetWidth;
      if (w <= 0) return;
      const next = Math.round(Math.min(1, Math.max(0.2, (w - 8) / docWidth)) * 100) / 100;
      setFitScale((prev) => (Math.abs(prev - next) < 0.015 ? prev : next));
    };
    update();
    const ro = new ResizeObserver(() => requestAnimationFrame(update));
    ro.observe(el);
    return () => ro.disconnect();
  }, [docWidth]);

  const activeScale = zoomMode === 'fit' ? fitScale : customScale;
  const scaledW = Math.round(docWidth * activeScale);
  const scaledH = Math.max(240, Math.round(height * activeScale));

  const stepZoom = (delta: number) => {
    setZoomMode('custom');
    setCustomScale((prev) => {
      const base = zoomMode === 'fit' ? fitScale : prev;
      return Math.min(1.5, Math.max(0.35, Math.round((base + delta) * 100) / 100));
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider truncate max-w-[55%]">
          {label}
        </p>
        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5">
          <button
            type="button"
            onClick={() => stepZoom(-0.15)}
            aria-label="Zoom out document"
            className="min-h-8 min-w-8 px-2 rounded-md text-xs font-black text-foreground hover:bg-muted transition-colors"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('fit')}
            className={`min-h-8 px-2 rounded-md text-[11px] font-black transition-colors ${zoomMode === 'fit' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Fit ({Math.round(activeScale * 100)}%)
          </button>
          <button
            type="button"
            onClick={() => { setZoomMode('custom'); setCustomScale(1); }}
            className={`min-h-8 px-2 rounded-md text-[11px] font-black transition-colors ${zoomMode === 'custom' && Math.abs(customScale - 1) < 0.02 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            100%
          </button>
          <button
            type="button"
            onClick={() => stepZoom(0.15)}
            aria-label="Zoom in document"
            className="min-h-8 min-w-8 px-2 rounded-md text-xs font-black text-foreground hover:bg-muted transition-colors"
          >
            +
          </button>
        </div>
      </div>
      <div
        ref={containerRef}
        className="w-full overflow-auto rounded-lg bg-white shadow-inner ring-1 ring-black/10"
        style={{ maxHeight: '78dvh', WebkitOverflowScrolling: 'touch' }}
      >
        <div style={{ width: scaledW, height: scaledH, position: 'relative', margin: zoomMode === 'fit' ? '0 auto' : undefined }}>
          <div
            style={{
              width: docWidth,
              height,
              transformOrigin: 'top left',
              transform: `scale(${activeScale})`,
            }}
          >
            <iframe
              ref={iframeElRef}
              {...(srcUrl ? { src: srcUrl } : { srcDoc: html || '' })}
              title={label}
              style={{ width: docWidth, height, border: 'none', display: 'block', background: '#ffffff' }}
              // Same-origin documents are shown at full size, so an inner scrollbar would only squeeze them.
              scrolling={srcUrl ? undefined : 'no'}
              onLoad={watchDocument}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default ScaledIframePreview;
